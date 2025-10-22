// src/App.jsx
import React, { useState, useEffect, useCallback } from "react";
/*import { WeeklyPlanner } from "./components/WeeklyPlanner";*/
import AccommodationPlanner from "./components/AccommodationPlanner";
import MainLayout from "./layouts/MainLayout";
import { Button } from "@mui/material";
/*import SchoolGroupPlanner from "./components/SchoolGroupPlanner";*/
import DeputyStylePlanner from "@/components/ui/DeputyStylePlanner";
import dayjs from "dayjs";

import AddEmployeeModal from "./components/AddEmployeeModal";
import { shiftTemplates } from "@/constants/shiftTemplates"; // ✅ make sure you import this if not already

// --- Employment periods helpers (pro-style) ---
const dayOrder = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const weekEndFor = (weekStartISO) => dayjs(weekStartISO).add(6, "day").format("YYYY-MM-DD");

const getWeeklyHours = (emp) =>
  Number(emp?.contractWeeklyHours ?? emp?.contractHours ?? 35);


// If employee has at least one period covering weekStart, they're active for the week
const isActiveOnWeek = (emp, weekStartISO) => {
  const ws = dayjs(weekStartISO);
  return (emp.periods || []).some(p => {
    const s = dayjs(p.start);
    const e = p.end ? dayjs(p.end) : null;
    return (ws.isSame(s, "day") || ws.isAfter(s, "day")) &&
           (!e || ws.isSame(e, "day") || ws.isBefore(e, "day"));
  });
};

// Ensure roster entries have periods (migration)
const ensurePeriods = (emp, fallbackStartISO) => {
  if (Array.isArray(emp.periods) && emp.periods.length) return emp;
  // Default: active from fallbackStartISO onward (no end date)
  return { ...emp, periods: [{ start: fallbackStartISO, end: null }] };
};



// --- Roster helpers (persist employees across weeks) ---
const emptyShifts = () => ({
  Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: []
});

const stripToRoster = (emp) => {
  const {
    id,
    name,
    avatar = "",
    skills = [],
    preferences,
    availability,
    periods = [],
  } = emp;

  const weekly = getWeeklyHours(emp);

  return {
    id,
    name,
    avatar,
    // keep both fields so old/new code paths work
    contractWeeklyHours: weekly,
    contractHours: weekly,
    skills,
    preferences,
    availability,
    periods,
  };
};


const mergeRosterWithWeek = (roster, weekEmps = [], weekStartISO) => {
  const byId = Object.fromEntries(weekEmps.map(e => [e.id || e.name, e]));
  return roster
    .filter(r => isActiveOnWeek(r, weekStartISO))           // 👈 only active for this week
    .map(r => {
      const key = r.id || r.name;
      const weekEmp = byId[key];
      return {
        ...r,
        week: weekEmp?.week || [],
        shifts: weekEmp?.shifts || emptyShifts(),
        periods: r.periods || weekEmp?.periods || [{ start: weekStartISO, end: null }],
      };
    });
};




const convertWeekToShifts = (employee) => {
  const dayMap = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const shiftsByDay = {};

  dayMap.forEach((day, i) => {
    const dayData = employee.week?.[i] || {};
    shiftsByDay[day] = [];

    if (dayData.morning?.start) shiftsByDay[day].push({ ...dayData.morning });
    if (dayData.afternoon1?.start) shiftsByDay[day].push({ ...dayData.afternoon1 });
    if (dayData.afternoon2?.start) shiftsByDay[day].push({ ...dayData.afternoon2 });
    if (dayData.evening?.start) shiftsByDay[day].push({ ...dayData.evening });
  });

  return {
  id: employee.id || employee.name,
  name: employee.name,
  avatar: employee.avatar || "",
  // expose both for downstream components/exports
  contractWeeklyHours: getWeeklyHours(employee),
  contractHours: getWeeklyHours(employee),

  week: employee.week || [],
  shifts: shiftsByDay,

  skills: employee.skills || [],
  preferences: employee.preferences || {
    prefersMorning: true,
    maxHoursPerWeek: getWeeklyHours(employee),
  },
  availability:
    employee.availability || {
      Mon: true, Tue: true, Wed: true, Thu: true, Fri: true, Sat: true, Sun: true,
    },
 };

};


// Utility generators
const defaultShift = () => ({ start: "", end: "", task: "", color: "#FFFFFF" });
const defaultDay = () => ({
  morning: defaultShift(),
  afternoon1: defaultShift(),
  afternoon2: defaultShift(),
  evening: defaultShift(),
});
const defaultEmployee = (name = "", color = "#FFD6E8") => ({
  name,
  color,
  week: Array.from({ length: 7 }, defaultDay),
  isCollapsed: false,
});

export default function App() {

  // SOFT DELETE = deactivate after this week (end current employment period on Sunday)
const handleSoftDeleteEmployee = (empIdOrName) => {
  const endISO = weekEndFor(startDate);

  // 1) Update roster periods
  const updatedRoster = (roster || []).map(emp => {
    const key = emp.id || emp.name;
    if (key !== empIdOrName) return emp;

    const periods = [...(emp.periods || [])];
    if (periods.length === 0) {
      periods.push({ start: startDate, end: endISO });
    } else {
      const last = { ...periods[periods.length - 1] };
      if (!last.end || dayjs(last.end).isAfter(endISO)) {
        last.end = endISO; // closes the active period at the end of this week
      }
      periods[periods.length - 1] = last;
    }
    return { ...emp, periods };
  });
  setRoster(updatedRoster);
  localStorage.setItem("employeeRoster", JSON.stringify(updatedRoster));

  // 2) Keep them visible this week; nothing else to do.
  //    From next week forward they won't appear (because periods ended).
};

// HARD DELETE = remove from roster and from ALL saved weeks
const handleHardDeleteEmployee = (empIdOrName) => {
  // 1) Remove from roster
  const newRoster = (roster || []).filter(e => (e.id || e.name) !== empIdOrName);
  setRoster(newRoster);
  localStorage.setItem("employeeRoster", JSON.stringify(newRoster));

  // 2) Remove from all weeks' saved data
  const all = JSON.parse(localStorage.getItem("plannerDataByWeek") || "{}");
  let changed = false;
  for (const wk of Object.keys(all)) {
    const before = all[wk] || [];
    const after = before.filter(e => (e.id || e.name) !== empIdOrName);
    if (after.length !== before.length) {
      all[wk] = after;
      changed = true;
    }
  }
  if (changed) localStorage.setItem("plannerDataByWeek", JSON.stringify(all));

  // 3) Update current view immediately
  setEmployees(prev => prev.filter(e => (e.id || e.name) !== empIdOrName));
};

 
  /*const [schoolGroups, setSchoolGroups] = useState([]);*/
  const buildingList = ["Manoir", "Auberge", "Gareyne", "Caserne A", "Caserne B"];
// Example in App.jsx or Page.jsx
const [startDate, setStartDate] = useState(dayjs().format("YYYY-MM-DD"));

// Default from localStorage, fallback to "Deputy View"
const [activeSection, setActiveSection] = useState(() => {
  return localStorage.getItem("activeSection") || "Deputy View";
});

// Global roster (persists across weeks)
const [roster, setRoster] = useState(() => {
  const saved = localStorage.getItem("employeeRoster");
  return saved ? JSON.parse(saved) : [];
});


const getWeekKey = (date) => dayjs(date).format("YYYY-MM-DD");

    const [employees, setEmployees] = useState(() => {
      const allData = JSON.parse(localStorage.getItem("plannerDataByWeek")) || {};
      const weekKey = getWeekKey(startDate);
      return allData[weekKey] || [];
  });


// If roster empty but there are employees in current week, seed roster from them
useEffect(() => {
  if (roster.length === 0 && employees.length > 0) {
   const seeded = employees
     .map(stripToRoster)
     .map(e => ensurePeriods(e, startDate)); // 👈 just in case
    setRoster(seeded);
    localStorage.setItem("employeeRoster", JSON.stringify(seeded));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, []);

useEffect(() => {
  // Fix existing roster
  try {
    const savedRoster = JSON.parse(localStorage.getItem("employeeRoster") || "[]");
    let rosterChanged = false;
     const fixedRoster = savedRoster.map((e) => {
      const av = e.availability || {};
      const weekly = getWeeklyHours(e);
      const next = {
        ...e,
        contractWeeklyHours: weekly,
        contractHours: weekly,
        // make sure preferences max matches weekly
        preferences: { ...(e.preferences || {}), maxHoursPerWeek: weekly },
        availability: {
          Mon: av.Mon ?? true,
          Tue: av.Tue ?? true,
          Wed: av.Wed ?? true,
          Thu: av.Thu ?? true,
          Fri: av.Fri ?? true,
          Sat: true,  // force weekend true
          Sun: true,  // force weekend true
        }
      };
      if (JSON.stringify(next) !== JSON.stringify(e)) rosterChanged = true;
      return next;
    });
    if (rosterChanged) {
      localStorage.setItem("employeeRoster", JSON.stringify(fixedRoster));
      setRoster(fixedRoster);
    }
  } catch {}

  // Fix all saved weeks
  try {
    const all = JSON.parse(localStorage.getItem("plannerDataByWeek") || "{}");
    let changed = false;
    for (const wk of Object.keys(all)) {
      const emps = all[wk] || [];
      const fixed = emps.map((e) => {
       const av = e.availability || {};
       const weekly = getWeeklyHours(e);
       return {
         ...e,
         contractWeeklyHours: weekly,
         contractHours: weekly,
         preferences: { ...(e.preferences || {}), maxHoursPerWeek: weekly },
         availability: {
           Mon: av.Mon ?? true,
           Tue: av.Tue ?? true,
           Wed: av.Wed ?? true,
           Thu: av.Thu ?? true,
           Fri: av.Fri ?? true,
           Sat: true,
           Sun: true,
         },
       };
     });
      all[wk] = fixed;
      changed = true;
    }
    if (changed) localStorage.setItem("plannerDataByWeek", JSON.stringify(all));
  } catch {}
}, []);


  // MIGRATION: guarantee periods[] exists everywhere
  useEffect(() => {
    const fallbackStart = dayjs(startDate).format("YYYY-MM-DD");

    // Roster
    try {
      const savedRoster = JSON.parse(localStorage.getItem("employeeRoster") || "[]");
      const fixedRoster = savedRoster.map(e => ensurePeriods(e, fallbackStart));
      localStorage.setItem("employeeRoster", JSON.stringify(fixedRoster));
      setRoster(fixedRoster);
    } catch {}

    // All weeks
    try {
      const all = JSON.parse(localStorage.getItem("plannerDataByWeek") || "{}");
      let changed = false;
      for (const wk of Object.keys(all)) {
        const emps = all[wk] || [];
        const fixed = emps.map(e => ensurePeriods(e, wk)); // start on that week by default
        all[wk] = fixed;
        changed = true;
      }
      if (changed) localStorage.setItem("plannerDataByWeek", JSON.stringify(all));
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);



// Save choice whenever it changes
useEffect(() => {
  localStorage.setItem("activeSection", activeSection);
}, [activeSection]);

  const [accommodationData, setAccommodationData] = useState(() => {
    const saved = localStorage.getItem("accommodationData");
    return saved ? JSON.parse(saved) : buildingList.map((b) => ({ building: b, bookings: [] }));
  });

  /*const [employees, setEmployees] = useState(() => {
    const saved = localStorage.getItem("plannerData");
    return saved
      ? JSON.parse(saved)
      : Array.from({ length: 5 }, (_, i) => defaultEmployee(`Employee ${i + 1}`));
  });*/

  

  useEffect(() => {
  const allData = JSON.parse(localStorage.getItem("plannerDataByWeek")) || {};
  const weekKey = getWeekKey(startDate);
  const weekEmps = allData[weekKey] || [];
  const merged = mergeRosterWithWeek(roster, weekEmps,startDate);
  setEmployees(merged);
 }, [startDate, roster]);


  

  const [history, setHistory] = useState([]);
  const [future, setFuture] = useState([]);
  const [lastAction, setLastAction] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);

    // EDIT MODAL STATE (NEW)
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState(null);

  // Open edit modal for a given employee (NEW)
  const openEditEmployee = (emp) => {
    setEditingEmp(emp);
    setShowEditModal(true);
  };



  const clone = (data) => JSON.parse(JSON.stringify(data));

  const updateEmployees = (newEmployees, reason = "Update") => {
    setHistory((prev) => [...prev, clone(employees)]);
    setEmployees(clone(newEmployees));
    setFuture([]);
    setLastAction(reason);
  };

  const resetCurrentWeek = () => {
    if (!window.confirm("Reset only this week's shifts? Employees will stay.")) return;

    const weekKey = getWeekKey(startDate);

    // Use the global roster if you added it; otherwise fall back to current employees list.
    // This ensures the week keeps the staff list, just with empty shifts.
    const baseList = (typeof roster !== "undefined" && roster.length > 0 ? roster : employees);

    // Build this week's employees with cleared shifts
    const clearedWeekEmps = baseList.map(e => ({
      ...e,
      week: Array.from({ length: 7 }, () => ({
        morning: {}, afternoon1: {}, afternoon2: {}, evening: {}
      })),
      shifts: emptyShifts(),
    }));

    // 1) Save back to plannerDataByWeek for THIS week only
    const allData = JSON.parse(localStorage.getItem("plannerDataByWeek")) || {};
    allData[weekKey] = clearedWeekEmps;
    localStorage.setItem("plannerDataByWeek", JSON.stringify(allData));
    setEmployees(clearedWeekEmps);

    // 2) (Optional) Accommodation reset
    // NOTE: Your old code removed bookings that overlap this week.
    // If you want to KEEP bookings (recommended for AI scheduling), comment this section out.
    const updatedAccommodation = accommodationData.map((building) => {
      const filteredBookings = building.bookings.filter((booking) => {
        const bookingStart = dayjs(booking.startDate);
        const bookingEnd = dayjs(booking.endDate);
        const weekStart = dayjs(startDate);
        const weekEnd = weekStart.add(6, "day");
        return bookingEnd.isBefore(weekStart) || bookingStart.isAfter(weekEnd);
      });
      return { ...building, bookings: filteredBookings };
    });
    setAccommodationData(updatedAccommodation);
    localStorage.setItem("accommodationData", JSON.stringify(updatedAccommodation));

    setHistory([]);
    setFuture([]);
    setLastAction("Reset Current Week (kept employees)");
 };



  const undo = useCallback(() => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setFuture((f) => [clone(employees), ...f]);
    setEmployees(previous);
    setLastAction("Undo");
  }, [employees, history]);

  const redo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture(future.slice(1));
    setHistory((h) => [...h, clone(employees)]);
    setEmployees(next);
    setLastAction("Redo");
  }, [employees, future]);

  useEffect(() => {
    const allData = JSON.parse(localStorage.getItem("plannerDataByWeek")) || {};
    const weekKey = getWeekKey(startDate);
    allData[weekKey] = employees;
    localStorage.setItem("plannerDataByWeek", JSON.stringify(allData));
  }, [employees, startDate]);


  useEffect(() => {
    localStorage.setItem("accommodationData", JSON.stringify(accommodationData));
  }, [accommodationData]);

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, redo]);


  return (
    <MainLayout activeSection={activeSection} setActiveSection={setActiveSection}>
      


      {activeSection === "Accommodation" && (
        <AccommodationPlanner
          accommodationData={accommodationData}
          setAccommodationData={setAccommodationData}
          startDate={startDate}
          setStartDate={setStartDate}
        />
      )}

    {activeSection === "Deputy View" && 
    <DeputyStylePlanner
    employees={employees.map(convertWeekToShifts)}
    setEmployees={updateEmployees}
    accommodationData={accommodationData}
    setAccommodationData={setAccommodationData} 
    startDate={startDate}
    setStartDate={setStartDate} 
    onUndo={undo}                     // ✅ pass undo
    onRedo={redo}                     // ✅ pass redo
    onReset={resetCurrentWeek}        // ✅ pass reset
    onAddEmployee={() => setShowAddModal(true)}
     onDeleteEmployeeGlobal={(idOrName, mode = "soft") => {
    if (mode === "hard") handleHardDeleteEmployee(idOrName);
    else handleSoftDeleteEmployee(idOrName);
    }}
    onEditEmployee={openEditEmployee}
  />}



      {activeSection === "Settings" && <div className="p-2">⚙️ Settings (coming soon)</div>}
      {activeSection === "Add Employee" && <div className="p-2">➕ Add employee section (coming soon)</div>}

      <AddEmployeeModal
  open={showAddModal}
  onClose={() => setShowAddModal(false)}
  onSave={(newEmp) => {
    // 1) Build skills from your templates (lowercased)
    const allTasks = Object.values(shiftTemplates).flat().map((t) => t.task);
    const uniqueSkills = [...new Set(allTasks.map((task) => (task || "").toLowerCase()))];
    console.log("✅ Assigned Skills:", uniqueSkills);
    const weekly = getWeeklyHours(newEmp);

    // 2) Build the full employee (with empty shifts for this week)
    const fullEmp = {
      ...newEmp,
      id: `${newEmp.name}-${Date.now()}`,          // unique id
      avatar: newEmp.avatar||"",
      contractWeeklyHours: weekly,
      contractHours: weekly,
      skills: uniqueSkills,
      preferences: { prefersMorning: true, maxHoursPerWeek: weekly },
      availability: { Mon: true, Tue: true, Wed: true, Thu: true, Fri: true, Sat: true, Sun: true },
      week: Array.from({ length: 7 }, () => ({
        morning: {}, afternoon1: {}, afternoon2: {}, evening: {},
      })),
      shifts: { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] },
      periods: [{ start: startDate, end: null }],
    };

    // 3) ---- PERSIST TO GLOBAL ROSTER ----
    // requires: const [roster, setRoster] = useState(...),
    // and helper stripToRoster() defined in App.jsx (as I sent)
    const rosterEntry = stripToRoster(fullEmp);
    const newRoster = [...roster, rosterEntry];
    setRoster(newRoster);
    localStorage.setItem("employeeRoster", JSON.stringify(newRoster));

    // 4) ---- UPDATE THIS WEEK'S EMPLOYEES ----
    updateEmployees([...employees, fullEmp], "Add Employee");

    setShowAddModal(false);
  }}
/>

{/* EDIT EMPLOYEE MODAL (NEW) */}
<AddEmployeeModal
  mode="edit"
  open={showEditModal}
  initialEmployee={editingEmp}
  onClose={() => {
    setShowEditModal(false);
    setEditingEmp(null);
  }}
  onSave={(changes) => {
    if (!editingEmp) return;
    const weekly = Number(changes.contractWeeklyHours ?? changes.contractHours ?? 35);

    // 1) Update current week’s employees
    const updatedEmployees = employees.map((e) =>
      (e.id || e.name) === (editingEmp.id || editingEmp.name)
        ? {
            ...e,
            name: changes.name,
            role: changes.role ?? e.role,
            avatar: changes.avatar ?? e.avatar,
            contractWeeklyHours: weekly,
            contractHours: weekly,
            preferences: { ...(e.preferences || {}), maxHoursPerWeek: weekly },
          }
        : e
    );
    updateEmployees(updatedEmployees, "Edit Employee");

    // 2) Update global roster (future weeks inherit)
    const updatedRoster = (roster || []).map((r) =>
      (r.id || r.name) === (editingEmp.id || editingEmp.name)
        ? {
            ...r,
            name: changes.name,
            role: changes.role ?? r.role,
            avatar: changes.avatar ?? r.avatar,
            contractWeeklyHours: weekly,
            contractHours: weekly,
            preferences: { ...(r.preferences || {}), maxHoursPerWeek: weekly },
          }
        : r
    );
    setRoster(updatedRoster);
    localStorage.setItem("employeeRoster", JSON.stringify(updatedRoster));

    setShowEditModal(false);
    setEditingEmp(null);
  }}
/>



    </MainLayout>
  );
}

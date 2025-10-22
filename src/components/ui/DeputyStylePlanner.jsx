import React, { useState, useEffect } from "react";
import dayjs from "dayjs";
import classNames from "classnames";
import { Trash2 } from "lucide-react";
import { DndContext, closestCenter } from "@dnd-kit/core";
import { trainFairnessFromWeek, updateShadowPeriods } from "@/ai/aiFairness";
import EditIcon from "@mui/icons-material/Edit";

import {
  Tooltip,
  IconButton,
  Box,
  Typography,
  TextField,
  InputAdornment,
  Button,
  Menu,
  MenuItem,
  Select,
  Snackbar,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  DialogContentText
} from "@mui/material";

import MuiAlert from "@mui/material/Alert";
import {
  Undo,
  Redo,
  RestartAlt,
  PersonAdd,
  ArrowBack,
  ArrowForward,
  Search
} from "@mui/icons-material";

import DraggableShiftCard from "./DraggableShiftCard";
import ShiftDropZone from "./ShiftDropZone";
import ShiftEditModal from "./ShiftEditModal";
import {
  calculateSameDayGaps,
  calculateNextDayGap,
  calculateGapAcrossOffDays,
  formatTime
} from "../../utils/timeGapUtils";
import { enrichEmployeeContractInfo } from "../../utils/employeeUtils";
import { shiftTemplates } from "../../constants/shiftTemplates";
import { exportMasterPlanner } from "@/lib/exportMasterPlanner";
import ShiftTemplateDialog from "./ShiftTemplateDialog";
import AccommodationPlanner from "../AccommodationPlanner";
import { Download } from "@mui/icons-material";
import { generateAutoSchedule } from "@/utils/generateAutoSchedule";
import { scheduleFromAccommodation } from "@/utils/autoFromAccommodation";
import { trainFromWeek } from "@/ai/aiMemory";






const Alert = React.forwardRef(function Alert(props, ref) {
  return <MuiAlert elevation={6} ref={ref} variant="filled" {...props} />;
});



const WARNING_LIMIT_MINUTES = 35 * 60; // 35 hours
const DANGER_LIMIT_MINUTES = 39 * 60;  // 39 hours


const ShiftCard = ({ shift, onDelete, onEdit }) => (
  <div
  className={classNames(
    "rounded-md px-1 py-0.5 text-xs text-foreground border border-border flex justify-between items-center",
    shift.color || "bg-muted"
  )}
>

    <div className="flex flex-col w-full cursor-pointer" onClick={onEdit}>
      <div className="font-semibold">{shift.start} – {shift.end}</div>
      <div className="text-xs text-muted-foreground">{shift.task}</div>

    </div>
    <button onClick={onDelete} className="ml-2 text-red-500 hover:text-red-700">
      <Trash2 size={14} />
    </button>
  </div>
);

const calculateTotalMinutes = (shifts) => {
  return (shifts || []).reduce((sum, shift) => {
    if (!shift.start || !shift.end) return sum;
    const [sh, sm] = shift.start.split(":"), [eh, em] = shift.end.split(":");
    const start = parseInt(sh) * 60 + parseInt(sm);
    const end = parseInt(eh) * 60 + parseInt(em);
    return end > start ? sum + (end - start) : sum;
  }, 0);
};

const formatHM = (mins) => `${Math.floor(mins / 60)}h ${mins % 60}m`;

export default function DeputyStylePlanner({ employees = [], setEmployees: updateEmployees, viewType, accommodationData,setAccommodationData,startDate, setStartDate,onUndo,
  onRedo,
  onReset,
  onAddEmployee,onDeleteEmployeeGlobal, onEditEmployee }) {

   const weekDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];



  const days = [...Array(7)].map((_, i) =>
  dayjs(startDate).add(i, "day").format("ddd")
);


  /*const { startDate, setStartDate } = useStartDate();*/
  const weekDates = [...Array(7)].map((_, i) =>
    dayjs(startDate).add(i, "day").format("DD/MM/YYYY")
  );
  
  const enrichedEmployees = employees.map(enrichEmployeeContractInfo);

enrichedEmployees.forEach(emp => {
  
});
  const [deleteAnchorEl, setDeleteAnchorEl] = useState(null);
  const [deleteEmpIndex, setDeleteEmpIndex] = useState(null);
  const [taskFilter, setTaskFilter] = useState("all");
  const [confirmDeleteInfo, setConfirmDeleteInfo] = useState(null);
  const [overlapMessage, setOverlapMessage] = useState("");
  const [dialogContext, setDialogContext] = useState({ empIndex: null, day: null });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [showGaps, setShowGaps] = useState(() => {
    const saved = localStorage.getItem("showGaps");
    return saved ? JSON.parse(saved) : false; // default = hidden
    });

    useEffect(() => {
      localStorage.setItem("showGaps", JSON.stringify(showGaps));
  }, [showGaps]);

  const [editingShift, setEditingShift] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showModal, setShowModal] = useState(false);
  /*const [selectedDate, setSelectedDate] = useState(() => {
    const stored = localStorage.getItem("selectedWeekDate");
    return stored ? dayjs(stored) : dayjs();
  });*/
  
{/*useEffect(() => {
  const localData = localStorage.getItem("employees");
  if (localData) {
    updateEmployees(JSON.parse(localData));
  }
}, []);


  useEffect(() => {
    const extended = employees.map(emp => ({
      ...emp,
      skills: emp.skills || ["breakfast", "tour", "dinner", "co"],
      preferences: emp.preferences || { prefersMorning: true, maxHoursPerWeek: 35 },
      availability: emp.availability || {
        Mon: true, Tue: true, Wed: true, Thu: true, Fri: true, Sat: false, Sun: false,
      },
      shifts: emp.shifts || { Mon: [], Tue: [], Wed: [], Thu: [], Fri: [], Sat: [], Sun: [] }
    }));

    updateEmployees(extended);
    localStorage.setItem("employees", JSON.stringify(extended));
  }, []);*/}




  const getWeeklyTotal = (emp) => {
    return days.reduce((sum, d) => sum + calculateTotalMinutes(emp.shifts?.[d] || []), 0);
  };

  const showOverlapMessage = (msg) => {
    setOverlapMessage(msg);
    setTimeout(() => setOverlapMessage(""), 3000); // auto-clear in 3 sec
  };
  

      // Build a minimal final-plan history for training (ignores shadows for demand)
    const buildPlannerHistory = () => {
      const out = [];
      const dayKeys = days; // already Mon..Sun as "ddd"
      employees.forEach(emp => {
        const empId = emp.id || emp.name;
        dayKeys.forEach(day => {
          (emp.shifts?.[day] || []).forEach(s => {
            // compute simple hours for fairness stats
            let minutes = 0;
            if (s.start && s.end) {
              const [sh, sm] = s.start.split(":").map(Number);
              const [eh, em] = s.end.split(":").map(Number);
              minutes = Math.max(0, (eh*60+em) - (sh*60+sm));
            }
            out.push({
              weekStartISO: dayjs(startDate).format("YYYY-MM-DD"),
              day,
              building: s.building || "",
              task: s.task || "",
              empId,
              shadow: !!s.shadow,
              paxBucket: null,     // optional – fill later if you compute per-day buckets
              hours: minutes / 60,
            });
          });
        });
      });
      // Persist if you want to inspect later
      try { localStorage.setItem("plannerHistory", JSON.stringify(out)); } catch {}
      return out;
    };

  const weekLabel = `${dayjs(startDate).format("D MMM")} – ${dayjs(startDate).add(6, "day").format("D MMM YYYY")}`;


  const sampleWeek = days.map((d, i) => ({
    label: d,
    date: dayjs(startDate).add(i, "day").format("DD MMM")
  }));
  


  const handleWeekChange = (direction) => {
    const newDate = dayjs(startDate).add(direction === "next" ? 7 : -7, "day").format("YYYY-MM-DD");
    setStartDate(newDate); // update context
  };



  /*const sampleWeek = days.map((d, i) => ({
    label: d,
    date: selectedDate.startOf("week").add(i + 1, "day").format("DD MMM")
  }));*/

  const convertBackToWeek = (emp) => {
    const week = Array(7).fill().map(() => ({
      morning: {}, afternoon1: {}, afternoon2: {}, evening: {}
    }));

    const getWeeklyTotal = (emp) => {
      return days.reduce((sum, d) => sum + calculateTotalMinutes(emp.shifts?.[d] || []), 0);
    };
    

    const dayIndex = days.reduce((acc, d, i) => {
      acc[d] = i;
      return acc;
    }, {});

    Object.entries(emp.shifts).forEach(([day, shifts]) => {
      shifts.forEach((s, i) => {
        const index = dayIndex[day];
        if (index !== undefined && i < 4) {
          const slot = ["morning", "afternoon1", "afternoon2", "evening"][i];
          week[index][slot] = { ...s };
        }
      });
    });

    return { ...emp, week };
  };

    const handleDeleteEmployee = (empIndex) => {
     // Kept only as a minimal fallback if onDeleteEmployeeGlobal is missing.
     const updated = employees.filter((_, i) => i !== empIndex);
     updateEmployees(updated);
    };


  

  const handleAddShift = (empIndex, day) => {
    const newShift = {
      start: "09:00",
      end: "17:00",
      task: "New Shift",
      color: "bg-yellow-100"
    };
  
    const targetDayShifts = employees[empIndex].shifts[day] || [];
  
    const overlap = targetDayShifts.some(s =>
      s.start < newShift.end && newShift.start < s.end
    );
  
    const newShiftIndex = targetDayShifts.length;
  
    if (overlap) {
      // 👇 Instead of alert, open edit modal so user can fix the time
      showOverlapMessage("⛔ Shift overlaps with an existing shift. Please adjust.");
      setEditingShift({ empIndex, day, shiftIndex: newShiftIndex, ...newShift });
      setShowModal(true);
      return;
    }
  
    // ✅ If no overlap, add normally
    const updated = employees.map((e, i) => {
      if (i !== empIndex) return e;
      const updatedShifts = {
        ...e.shifts,
        [day]: [...(e.shifts[day] || []), newShift],
      };
      return { ...e, shifts: updatedShifts };
    });
  
    const convertedBack = updated.map(convertBackToWeek);
    updateEmployees(convertedBack);
  };
  

  const handleDeleteShift = (empIndex, day, shiftIndex) => {
    setConfirmDeleteInfo({ empIndex, day, shiftIndex });
  };
  
  const confirmDeleteShift = () => {
    const { empIndex, day, shiftIndex } = confirmDeleteInfo;
    const updated = employees.map((e, i) => {
      if (i !== empIndex) return e;
      const updatedShifts = {
        ...e.shifts,
        [day]: e.shifts[day].filter((_, idx) => idx !== shiftIndex),
      };
      return { ...e, shifts: updatedShifts };
    });
  
    const convertedBack = updated.map(convertBackToWeek);
    updateEmployees(convertedBack);
    setConfirmDeleteInfo(null);
  };
  

  const handleEditShift = (empIndex, day, shiftIndex) => {
    const shift = employees[empIndex].shifts[day][shiftIndex];
    
    setEditingShift({ empIndex, day, shiftIndex, ...shift });
    setShowModal(true); // ✅ this must be set to show modal
  };
  

  const handleModalSave = (updatedData) => {
    const { empIndex, day, shiftIndex } = editingShift;
    const { start, end, task, color } = updatedData;
  
    if (start >= end) {
      alert("Start time must be before end time");
      return;
    }
  
    // Prevent overlap with other shifts
    const targetDayShifts = employees[empIndex].shifts[day].filter((_, i) => i !== shiftIndex);
    const overlap = targetDayShifts.some(s => start < s.end && end > s.start);
    if (overlap) {
      showOverlapMessage("⛔ Updated shift overlaps with another shift.");

      return;
    }
  
    const updated = employees.map((e, i) => {
      if (i !== empIndex) return e;
      const updatedShifts = [...(e.shifts[day] || [])];
  
      // ✅ Add or update shift based on whether it exists
      if (updatedShifts[shiftIndex]) {
        updatedShifts[shiftIndex] = { start, end, task, color:color || "bg-yellow-100", };
      } else {
        updatedShifts.push({ start, end, task, color });
      }
  
      return {
        ...e,
        shifts: {
          ...e.shifts,
          [day]: updatedShifts,
        },
      };
    });
  
    const convertedBack = updated.map(convertBackToWeek);
    updateEmployees(convertedBack);
    setEditingShift(null);
    setShowModal(false);
  };
  


  const handleDragEnd = (event) => {
    
  
    const { active, over } = event;
  
    if (!over) {
      console.warn("❌ No drop target found");
      return;
    }
  
   
  
    const [fromEmpIdx, fromDay, fromShiftIdx] = active.id.split("-");
    const [toEmpIdx, toDay] = over.id.split("-");
  
    
  
    if (
      !fromEmpIdx || !toEmpIdx ||
      !employees[fromEmpIdx] || !employees[toEmpIdx] ||
      !employees[fromEmpIdx].shifts?.[fromDay] ||
      !employees[toEmpIdx].shifts?.[toDay]
    ) {
      console.warn("❌ Invalid indices or missing shift data");
      return;
    }
  
    const sourceShifts = [...employees[fromEmpIdx].shifts[fromDay]];
    const isCopy = event.activatorEvent?.altKey || event.activatorEvent?.ctrlKey;
  
    const movedShift = isCopy
      ? { ...employees[fromEmpIdx].shifts[fromDay][fromShiftIdx] }
      : employees[fromEmpIdx].shifts[fromDay][fromShiftIdx];
  
    
  
    if (!isCopy) {
      sourceShifts.splice(fromShiftIdx, 1);
    }
  
    const updatedEmployees = [...employees];
    updatedEmployees[fromEmpIdx].shifts[fromDay] = sourceShifts;
  
    updatedEmployees[toEmpIdx].shifts[toDay] = [
      ...(updatedEmployees[toEmpIdx].shifts[toDay] || []),
      movedShift,
    ];
  
    const convertedBack = updatedEmployees.map(convertBackToWeek);
    updateEmployees(convertedBack);
  };

  const handleAddShiftFromTemplate = (empIndex, day, template) => {
    const newShift = {
      start: template.start,
      end: template.end,
      task: template.task,
      color: template.color || "bg-yellow-100",
    };
  
    const targetDayShifts = employees[empIndex].shifts[day] || [];
    const overlap = targetDayShifts.some(s => s.start < newShift.end && newShift.start < s.end);
  
    if (overlap) {
      showOverlapMessage("⛔ Shift overlaps with an existing shift. Please adjust.");

      setEditingShift({ empIndex, day, shiftIndex: targetDayShifts.length, ...newShift });
      setShowModal(true);
      /*setActiveShiftMenu({ emp: null, day: null });*/
      return;
    }
  
    const updated = employees.map((e, i) => {
      if (i !== empIndex) return e;
      const updatedShifts = {
        ...e.shifts,
        [day]: [...(e.shifts[day] || []), newShift],
      };
      return { ...e, shifts: updatedShifts };
    });
  
    const convertedBack = updated.map(convertBackToWeek);
    updateEmployees(convertedBack);
    /*setActiveShiftMenu({ emp: null, day: null });*/
  };

  const handleAddCustomShift = (empIndex, day) => {
    setEditingShift({ empIndex, day });
    setShowModal(true);
    /*setActiveShiftMenu({ emp: null, day: null });*/
  };
  
  
  const handleAutoSchedule = () => {
    const weekDates = [...Array(7)].map((_, i) =>
      dayjs(startDate).add(i, "day").toDate()
    );

   const updated = generateAutoSchedule(employees, shiftTemplates, weekDates);
    const converted = updated.map(convertBackToWeek); // to make weekly view work
    updateEmployees(converted);
  };

  const handleAIScheduleFromAccommodation = () => {
    const weekDates = [...Array(7)].map((_, i) => dayjs(startDate).add(i, "day").toDate());
    const updated = scheduleFromAccommodation(
      employees,           // must include skills/availability (you already added)
      shiftTemplates,      // grouped object
      accommodationData,
      startDate
    );
    const converted = updated.map(convertBackToWeek);
    updateEmployees(converted, "AI from Accommodation");
  };

  const handleAITrain = () => {
    // A) demand learner (how many) – you already had this
    const mem = trainFromWeek(employees, accommodationData, startDate);
    console.log("🧠 Demand memory updated:", mem);

    // B) fairness + shadow learner (who/rotation + how often shadowing happened)
    const history = buildPlannerHistory();
    const fair = trainFairnessFromWeek(history, employees);
    console.log("⚖️  Fairness/shadow updated:", fair);

    // C) decrement shadow weeks for new staff (transition to normal rotation)
    updateShadowPeriods(employees);
    // persist if you store employees in localStorage
    try { localStorage.setItem("employees", JSON.stringify(employees)); } catch {}
  };




  const colorOptions = ["bg-yellow-100", "bg-blue-100", "bg-green-100", "bg-pink-100", "bg-purple-100"];


{/*useEffect(() => {
  if (employees.length > 0) {
    localStorage.setItem("employees", JSON.stringify(employees));
  }
}, [employees]);*/}


  return (
    <div className="p-4 bg-background text-foreground transition-colors">
{/* Responsive Compact Toolbar */}
<Box
  display="flex"
  flexWrap="wrap"
  alignItems="center"
  justifyContent="space-between"
  gap={1.5}
  mb={2}
  sx={{
    backgroundColor: 'background.paper',
    p: 1.5,
    borderRadius: 2,
    boxShadow: 1
  }}
>
  {/* Left - Action buttons */}
  <Box display="flex" alignItems="center" gap={0.5} flexWrap="wrap">
    <Tooltip title="Undo (Ctrl+Z)">
      <IconButton size="small" color="primary" onClick={onUndo}>
        <Undo fontSize="small" />
      </IconButton>
    </Tooltip>
    <Tooltip title="Redo (Ctrl+Y)">
      <IconButton size="small" color="primary" onClick={onRedo}>
        <Redo fontSize="small" />
      </IconButton>
    </Tooltip>
    <Tooltip title="Reset Planner">
      <IconButton size="small" color="error" onClick={onReset}>
        <RestartAlt fontSize="small" />
      </IconButton>
    </Tooltip>
    <Tooltip title="Add Employee">
      <IconButton size="small" color="success" onClick={onAddEmployee}>
        <PersonAdd fontSize="small" />
      </IconButton>
    </Tooltip>
    <Tooltip title="Auto-Schedule">
      <IconButton size="small" color="secondary" onClick={handleAutoSchedule}>
        🧠
      </IconButton>
    </Tooltip>

  </Box>

  {/* Middle - Week navigation */}
  <Box display="flex" alignItems="center" gap={0.5} flexWrap="wrap">
    <Tooltip title="Previous Week">
      <IconButton size="small" onClick={() => handleWeekChange("prev")}>
        <ArrowBack fontSize="small" />
      </IconButton>
    </Tooltip>
    <Typography variant="body2" fontWeight="500">{weekLabel}</Typography>
    <Tooltip title="Next Week">
      <IconButton size="small" onClick={() => handleWeekChange("next")}>
        <ArrowForward fontSize="small" />
      </IconButton>
    </Tooltip>
    <Tooltip title={showGaps ? "Hide Time Gaps" : "Show Time Gaps"}>
      <IconButton
        size="small"
        color={showGaps ? "primary" : "default"}
        onClick={() => setShowGaps(prev => !prev)}
      >
        ⏱️
      </IconButton>
    </Tooltip>
  </Box>

  {/* Right - Filters, Date, Export */}
  <Box
    display="flex"
    alignItems="center"
    gap={1}
    flexWrap="wrap"
    sx={{
      flexGrow: 1,
      justifyContent: { xs: "flex-start", md: "flex-end" }
    }}
  >
    {/* Task Filter */}
    <Select
      size="small"
      value={taskFilter}
      onChange={(e) => setTaskFilter(e.target.value)}
      sx={{ width: 150, minWidth: "120px" }}
     >
      <MenuItem value="all">Show All</MenuItem>
      <MenuItem value="CO">CO</MenuItem>
      <MenuItem value="Tour">Tour</MenuItem>
      <MenuItem value="Dinner + Activity">Dinner + Activity</MenuItem>
      <MenuItem value="Dinner">Dinner</MenuItem>
      <MenuItem value="Dinner + Campfire">Dinner + Campfire</MenuItem>
      <MenuItem value="Dinner + AcheryTag">Dinner + AcheryTag</MenuItem>
      <MenuItem value="Breakfast">Breakfast</MenuItem>
      <MenuItem value="Activity">Activity</MenuItem>
      <MenuItem value="Repos">Repos</MenuItem>
      <MenuItem value="Shop">Shop</MenuItem>

    </Select>

    {/* Search */}
    <TextField
      placeholder="Search employee..."
      size="small"
      value={searchQuery}
      onChange={(e) => setSearchQuery(e.target.value)}
      InputProps={{
        startAdornment: (
          <InputAdornment position="start">
            <Search fontSize="small" />
          </InputAdornment>
        )
      }}
      sx={{ minWidth: "160px", flexShrink: 0 }}
    />

    {/* Date Picker */}
    <TextField
      type="date"
      value={startDate}
      onChange={(e) => setStartDate(e.target.value)}
      size="small"
      sx={{ minWidth: "120px", flexShrink: 0 }}
    />

  {/* AI buttons */}
  <Button
    size="small"
    variant="contained"
    color="secondary"
    onClick={handleAIScheduleFromAccommodation}
  >
    🧠 Schedule from Accommodation
  </Button>

  <Button
    size="small"
    variant="outlined"
    onClick={handleAITrain}
  >
    📈 Train from this week
  </Button>


    {/* Export */}
    <Button
      variant="outlined"
      color="success"
      size="small"
      startIcon={<Download />}
      onClick={() => {
        const weekDates = [...Array(7)].map((_, i) =>
          dayjs(startDate).add(i, "day").format("DD/MM/YYYY")
        );
        exportMasterPlanner(accommodationData, employees, weekDates);
      }}
    >
      Export
    </Button>
  </Box>
</Box>


<p className="text-xs text-gray-500 italic mb-4">
  💡 Hold <strong>Alt</strong> or <strong>Ctrl</strong> while dragging to copy a shift
</p>

{/* ✅ Accommodation Overview placed above Deputy Shift Schedule */}
<AccommodationPlanner
  accommodationData={accommodationData}
  setAccommodationData={setAccommodationData}
  startDate={startDate}
  setStartDate={setStartDate}
  showForm={false}
/>


      <Snackbar
        open={!!overlapMessage}
        autoHideDuration={3000}
        onClose={() => setOverlapMessage("")}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Alert onClose={() => setOverlapMessage("")} severity="error">
          {overlapMessage}
        </Alert>
      </Snackbar>

      <Dialog
      open={!!confirmDeleteInfo}
      onClose={() => setConfirmDeleteInfo(null)}
    >
      <DialogTitle>Confirm Deletion</DialogTitle>
      <DialogContent>
        <DialogContentText>
          Are you sure you want to delete this shift? 
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setConfirmDeleteInfo(null)} color="primary">
          Cancel
        </Button>
        <Button onClick={confirmDeleteShift} color="error" variant="contained">
          Delete Shift
        </Button>
      </DialogActions>
    </Dialog>

     {/* Delete menu */}
      <Menu
        anchorEl={deleteAnchorEl}
        open={Boolean(deleteAnchorEl)}
        onClose={() => { setDeleteAnchorEl(null); setDeleteEmpIndex(null); }}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <MenuItem
          onClick={() => {
            if (deleteEmpIndex == null) return;
            const emp = employees[deleteEmpIndex];
            onDeleteEmployeeGlobal?.(emp.id || emp.name, "soft");
            setDeleteAnchorEl(null); setDeleteEmpIndex(null);
          }}
        >
          Deactivate after this week (Soft)
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (deleteEmpIndex == null) return;
            const emp = employees[deleteEmpIndex];
            onDeleteEmployeeGlobal?.(emp.id || emp.name, "hard");
            setDeleteAnchorEl(null); setDeleteEmpIndex(null);
          }}
          sx={{ color: "error.main", fontWeight: 600 }}
        >
          Permanently delete (Hard)
        </MenuItem>
      </Menu>


    <DndContext
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
     
    



      <div className="overflow-x-auto">
        <div className="min-w-max">
        <div className="grid grid-cols-[160px_repeat(7,minmax(120px,1fr))_90px] border-b border-border">
          <div className="bg-card text-card-foreground font-semibold p-1">Employee</div>
          {days.map((d, i) => (
            <div key={d} className="bg-card text-card-foreground font-semibold p-1 border-l border-border">

                <div>{d}</div>
                <div className="text-sm text-gray-500">{sampleWeek[i].date}</div>
              </div>
            ))}
            <div className="bg-white font-semibold p-1 border-l text-right">Total</div>
          </div>

          

            {enrichedEmployees
              .filter(emp => emp.name.toLowerCase().includes(searchQuery.toLowerCase()))
              .map((emp, empIndex) => {

              const shifts = emp.shifts || {};
              const totalWeeklyMinutes = getWeeklyTotal(emp);
              const rowClass =
                totalWeeklyMinutes > DANGER_LIMIT_MINUTES ? "bg-red-100" :
                totalWeeklyMinutes > WARNING_LIMIT_MINUTES ? "bg-orange-100" : "";

              return (
                <div
                  key={emp.id || emp.name}
                  className={`grid grid-cols-[160px_repeat(7,minmax(120px,1fr))_90px] border-t border-border ${rowClass}`}

                >
                
                {/* FIRST CELL (sticky left) */}
                <div className="sticky left-0 z-10 bg-background/95 backdrop-blur-sm border-r border-border flex items-center gap-2 p-1 group min-w-0">
                  {/* avatar (don’t shrink) */}
                  {emp.avatar ? (
                    <img
                      src={emp.avatar}
                      alt={emp.name}
                      className="w-6 h-6 rounded-full object-cover border flex-shrink-0"
                    />
                  ) : (
                    <img
                      src="https://i.pravatar.cc/40?img=8"
                      alt="avatar"
                      className="w-6 h-6 rounded-full object-cover border flex-shrink-0"
                    />
                  )}

                  {/* text can shrink and truncate */}
                  <div className="flex-1 min-w-0">
                    <Tooltip title={emp.name}>
                      <div className="text-xs font-bold truncate">{emp.name}</div>
                    </Tooltip>
                    <div className="text-[10px] text-muted-foreground whitespace-nowrap">
                      {emp.contractHours}h/w •{" "}
                      {emp.contractRemaining >= 0
                        ? `${Math.round(emp.contractRemaining / 60)}h left`
                        : `+${Math.round(emp.contractExceeded / 60)}h extra`}
                    </div>
                  </div>

                  {/* actions at the far right */}
                  <div className="ml-1 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <IconButton
                      size="small"
                      onClick={() => onEditEmployee?.(emp)}
                      title="Edit"
                      aria-label="Edit employee"
                    >
                      <EditIcon fontSize="inherit" />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={(e) => {
                        setDeleteAnchorEl(e.currentTarget);
                        setDeleteEmpIndex(empIndex);
                      }}
                      aria-label="Delete options"
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                </div>




                  {days.map((day, dayIndex) => {
                    const shiftList = shifts[day] || [];
                    const total = calculateTotalMinutes(shiftList);

                    // Gap calculations
                    const sameDayGaps = calculateSameDayGaps(shiftList);
                    const nextDay = days[dayIndex + 1];
                    const nextDayShifts = shifts[nextDay] || [];
                    const nextGap = nextDay ? calculateNextDayGap(shiftList, nextDayShifts) : null;
                    const offGap = nextDay ? calculateGapAcrossOffDays(shifts, days, dayIndex) : null;

                    return (
                      <ShiftDropZone key={day} empIndex={empIndex} day={day}>
                      {shiftList
                      .filter(shift => taskFilter === "all" || shift.task === taskFilter)
                      .map((shift, shiftIndex) => {
                      const displayShift = shift.shadow
                        ? { ...shift, task: `${shift.task} (shadow)` }
                        : shift;
                        return (
                          <DraggableShiftCard
                            key={shiftIndex}
                            shift={displayShift}
                            empIndex={empIndex}
                            day={day}
                            shiftIndex={shiftIndex}
                            onEdit={() => handleEditShift(empIndex, day, shiftIndex)}
                            onDelete={() => handleDeleteShift(empIndex, day, shiftIndex)}
                          />
                        );
                    })}



                          {showGaps && sameDayGaps.map((g, i) => (
                            <div key={`break-${i}`} className={`text-xs ${g.ok ? "text-green-600" : "text-red-600 font-semibold"}`}>
                              Break: {formatTime(g.duration)}
                            </div>
                          ))}

                          {showGaps && nextGap && (
                            <div className={`text-xs mt-1 ${nextGap.ok ? "text-green-600" : "text-red-600 font-semibold"}`}>
                              Rest → {formatTime(nextGap.duration)}
                            </div>
                          )}

                          {showGaps && offGap && (
                            <div className={`text-xs mt-1 ${offGap.ok ? "text-green-600" : "text-red-600 font-semibold"}`}>
                              OFF gap → {formatTime(offGap.duration)}
                            </div>
                          )}



                        <div className="relative">
                        <Button
                            size="small"
                            variant="text"
                            onClick={() => {
                              setDialogOpen(true);
                              setDialogContext({ empIndex, day });
                            }}
                            className="opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                          >
                            + Add Shift
                         </Button>


                        {/*<Menu
                          anchorEl={menuAnchorEl}
                          open={
                            Boolean(menuAnchorEl) &&
                            activeShiftMenu.emp === empIndex &&
                            activeShiftMenu.day === day
                          }
                          onClose={() => setMenuAnchorEl(null)}
                          anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
                          transformOrigin={{ vertical: "top", horizontal: "left" }}
                          PaperProps={{
                            sx: { width: 200 },
                          }}
                        >
                          {Object.entries(shiftTemplates).map(([category, templates]) => (
                    <div key={category}>
                      <div className="px-3 py-1 text-xs font-semibold text-gray-500">{category}</div>
                      {templates.map((template) => (
                        <MenuItem
                          key={template.label}
                          onClick={() => {
                            handleAddShiftFromTemplate(empIndex, day, template);
                            setMenuAnchorEl(null);
                          }}
                        >
                          {template.label}
                        </MenuItem>
                      ))}
                    </div>
                  ))}


                          <MenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddCustomShift(empIndex, day);
                              setMenuAnchorEl(null);
                            }}
                            sx={{ color: "primary.main", fontWeight: "bold" }}
                          >
                            Custom Shift…
                          </MenuItem>
                        </Menu>*/}


                          {/*{activeShiftMenu.emp === empIndex && activeShiftMenu.day === day && (
                            <div className="shift-menu absolute z-50 bg-white border rounded shadow mt-1 w-44">

                              {shiftTemplates.map((template, idx) => (
                                <button
                                  key={idx}
                                  onClick={() => handleAddShiftFromTemplate(empIndex, day, template)}
                                  className="w-full text-left px-3 py-2 text-sm hover:bg-gray-100"
                                >
                                  {template.label}
                                </button>
                              ))}
                              <button
                                onClick={() => handleAddCustomShift(empIndex, day)}
                                className="w-full text-left px-3 py-2 text-sm text-blue-600 hover:bg-gray-100"
                              >
                                Custom Shift…
                              </button>
                            </div>
                          )}*/}
                        </div>


                        {total > 0 && (
                          <div className="text-xs text-right text-muted-foreground mt-1">
                            Total: {formatHM(total)}
                          </div>
                        )}
                      </ShiftDropZone>
                    );
                  })}



                  <div className="p-1 border-l border-border text-right font-semibold text-sm text-foreground">

                    {formatHM(totalWeeklyMinutes)}
                  </div>
                </div>
              );
            })}
        </div>

        {/* ✅ Shift Edit Modal - outside the grid, still inside scrollable view */}
        {showModal && editingShift && (
          <ShiftEditModal
            shift={editingShift}
            onClose={() => setShowModal(false)}
            onSave={handleModalSave}
          />
        )}
        <ShiftTemplateDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSelectTemplate={(template) => {
          handleAddShiftFromTemplate(dialogContext.empIndex, dialogContext.day, template);
          setDialogOpen(false);
        }}
      />
      </div>
    </DndContext>


      
    </div>
  );
}

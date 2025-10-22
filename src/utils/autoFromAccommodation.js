import dayjs from "dayjs";
import { buildingColorMap } from "@/constants/buildingColors";
import { adjustDemandWithMemory } from "@/ai/aiMemory";
import { buildRotationOrder } from "@/ai/aiFairness";



// ---- logging ----
const LOG_LEVELS = { none:0, error:1, warn:2, info:3, debug:4 };
const LOG_CONF = {
  level: (typeof window !== "undefined" && localStorage.getItem("plannerLogLevel")) || "warn",
  // quick on/off flags for very chatty helpers
  SHOW_FORM_WINDOWS: false,  // set true only when debugging the booking→windows mapping
};
const LV = () => LOG_LEVELS[String(LOG_CONF.level).toLowerCase()] ?? LOG_LEVELS.warn;
const LOG = {
  debug: (...a) => { if (LV() >= LOG_LEVELS.debug) console.debug(...a); },
  info:  (...a) => { if (LV() >= LOG_LEVELS.info)  console.log(...a);   },
  warn:  (...a) => { if (LV() >= LOG_LEVELS.warn)  console.warn(...a);  },
  error: (...a) => { if (LV() >= LOG_LEVELS.error) console.error(...a); },
  table: (rows) => { if (LV() >= LOG_LEVELS.debug) { try { console.table(rows); } catch { console.log(rows); } } }
};



// ---- Repos helpers ----
const dayOrder = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];


// ---- feature switches ----
const FEATURES = {
  SHADOW_PAIRING: false, // ⬅️ set to true only if you want shadows to be auto-paired
};

// --- presence flags for a building/day from bookings ---
function presenceFlags(accommodationData, theDay, building) {
  let present=false, isArrival=false, isDeparture=false;
  (accommodationData||[]).filter(r => r.building===building).forEach(rec=>{
    (rec.bookings||[]).forEach(bk=>{
      const st = dayjs(bk.startDate).startOf("day");
      const en = dayjs(bk.endDate).startOf("day");
      const p  = !theDay.isBefore(st,"day") && !theDay.isAfter(en,"day");
      if (p) {
        present = true;
        if (theDay.isSame(st,"day")) isArrival = true;
        else if (theDay.isSame(en,"day")) isDeparture = true;
      }
    });
  });
  return { present, isArrival, isDeparture };
}

function enforceSingleDinnerPerBuilding(employees, accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO).startOf("day");
  const demand = buildPerBuildingDemand(accommodationData, startDateISO);

  for (let di = 0; di < 7; di++) {
    const dayName = dayOrder[di];
    const theDay  = weekStart.add(di,"day");

    // which buildings appear that day
    const buildings = new Set();
    employees.forEach(e => (e.shifts?.[dayName]||[]).forEach(s => s.building && buildings.add(s.building)));

    buildings.forEach(building => {
      const needDinner = ((demand?.[dayName]?.[building]?.Dinner)||0) > 0;

      // all current dinner holders that day/building
      const dinnerers = employees.filter(e =>
        (e.shifts?.[dayName]||[]).some(s => !s.shadow &&
          s.building===building &&
          isDinnerish(s.task))
      );

      // 🔒 If demand==0 → ensure NO dinner at all
      if (!needDinner) {
        if (dinnerers.length) {
          employees.forEach(e => {
            e.shifts[dayName] = (e.shifts[dayName]||[])
              .filter(s => !(s.building===building && isDinnerish(s.task)));
          });
        }
        return; // next building
      }

      // demand>0 → enforce exactly one dinner
      if (dinnerers.length > 1) {
        const weeklyMinutes = (emp) => Object.values(emp.shifts||{}).flat()
          .reduce((m,s)=> s?.start&&s?.end ? m + (mins(s.end)-mins(s.start)) : m, 0);

        const pick = dinnerers.slice().sort((a,b)=>{
          let sa = 0, sb = 0;
          if ((a.preferredBuildings||[]).includes(building)) sa += 1;
          if ((b.preferredBuildings||[]).includes(building)) sb += 1;
          sa += Math.max(0, 10000 - weeklyMinutes(a));
          sb += Math.max(0, 10000 - weeklyMinutes(b));
          return sb - sa;
        })[0];

        dinnerers.forEach(e => {
          if (e === pick) return;
          e.shifts[dayName] = (e.shifts[dayName]||[])
            .filter(s => !(s.building===building && isDinnerish(s.task)));
        });

      } else if (dinnerers.length === 0) {
        // demand>0 but none assigned → aggressive fill (OK here)
        const { dinner, activity } = mealAndActivityWindow(accommodationData, theDay, building);
        if (dinner?.start && dinner?.end) {
          assignForBuildingDay({
            employees,
            dayName,
            building,
            taskKey: "Dinner",
            slots: 1,
            shiftTemplatesGrouped: { "Dinner + Activity":[{ task:"Dinner", start:dinner.start, end:dinner.end }] },
            dinnerWindow: dinner,
            activityWindow: activity,
            allowOverAllocate: true
          });
        }
      }
    });
  }
}


// A) No Dinner for anyone who toured that day
function guard_NoDinnerIfTour(employees) {
  for (const emp of employees) {
    for (const d of dayOrder) {
      if (!hasDidTour(emp, d)) continue;
      const before = emp.shifts?.[d] || [];
      const kept = before.filter(s => {
        const t = (s.task||"").toLowerCase();
        return !(t.startsWith("dinner") || t.includes("activity"));
      });
      if (kept.length !== before.length) emp.shifts[d] = kept;
    }
  }
}

// B) No Dinner if CO for that person ends after 13:00 (when they also hold Dinner that day)
function guard_NoDinnerIfLateCO(employees) {
  for (const emp of employees) {
    for (const d of dayOrder) {
      const list = emp.shifts?.[d] || [];
      if (!list.length) continue;

      const hasDinner = list.some(s => {
        const t = (s.task||"").toLowerCase();
        return t.startsWith("dinner") || t.includes("activity");
      });
      if (!hasDinner) continue;

      // latest CO end time that day
      const maxCoEnd = list
        .filter(s => (s.task||"").toLowerCase().includes("co"))

        .reduce((m,s) => Math.max(m, mins(s.end)), 0);

      if (maxCoEnd > mins("13:00")) {
        // remove dinner/activity for this day (violates rule)
        emp.shifts[d] = list.filter(s => {
          const t = (s.task||"").toLowerCase();
          return !(t.startsWith("dinner") || t.includes("activity"));
        });
      }
    }
  }
}



const CO_WINDOWS = [
  { start:"08:00", end:"10:30" },
  { start:"10:45", end:"13:00" },
  { start:"13:30", end:"15:00" },
];

function markDidTour(emp, dayName) {
  if (!emp._didTour) emp._didTour = new Set();
  emp._didTour.add(dayName);
}

function hasDidTour(emp, dayName) {
  return !!(emp._didTour && emp._didTour.has(dayName)) ||
    (emp.shifts?.[dayName] || []).some(s => {
      const t = (s.task || "").toLowerCase();
      return t.startsWith("tour") || t.includes("breakfast → tour");
    });
}




function checkCoverage(employees, demand, weekStartISO) {
  // counts assigned (excluding shadows) vs. required, per day/building/task
  const normalize = (t="") => t.toLowerCase();

  const dayOrder = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  const assigned = {}; // assigned[day][building] = { Breakfast, Dinner, Tour, CO }

  // Build a quick index of assigned work
  for (const e of employees) {
    for (const d of dayOrder) {
      const L = e.shifts?.[d] || [];
      for (const s of L) {
        if (s.shadow) continue; // shadows don't satisfy demand
        const b = s.building || s.meta?.building;
        if (!b) continue;
        const cell = (assigned[d] ||= {}); 
        const byB  = (cell[b] ||= { Breakfast:0, Dinner:0, Tour:0, CO:new Set() });

      const t = String(s.task || "").toLowerCase().trim();

// Flags
const isBreakfast = t === "breakfast";
const isDinnerish = t.startsWith("dinner");
const isTourish   = t.startsWith("tour");
const isBfastTour = t.includes("breakfast → tour");
const isCO        = t === "co";
const isBfastCO   = t.includes("breakfast → co");

// Normal tasks
if (isBreakfast) byB.Breakfast += 1;
if (isDinnerish) byB.Dinner    += 1;
if (isTourish)   byB.Tour      += 1;
if (isCO)        byB.CO.add(e.id);

// ✅ Merged labels: count them for both
if (isBfastTour) {
  byB.Breakfast += 1;
  byB.Tour      += 1;
}
if (isBfastCO) {
  byB.Breakfast += 1;
  byB.CO.add(e.id);
}

      }
    }
  }

  const missing = [];
  const extra = [];
  const rows = [];

  const need = demand;
  for (const day of Object.keys(need)) {
    for (const [building, req] of Object.entries(need[day])) {
      const got = (assigned[day]?.[building]) || { Breakfast:0, Dinner:0, Tour:0, CO:new Set() };
      const have = {
        Breakfast: got.Breakfast,
        Dinner:    got.Dinner,
        Tour:      got.Tour,
        CO:        (got.CO instanceof Set ? got.CO.size : (got.CO || 0)), // CO counts distinct people
      };

      for (const key of ["Breakfast","Dinner","Tour","CO"]) {
        const want = req[key] || 0;
        const h    = have[key] || 0;
        if (h < want) {
          missing.push({ day, building, task:key, need: want - h });
        } else if (h > want) {
          extra.push({ day, building, task:key, over: h - want });
        }
      }

      rows.push({
        day, building,
        need_B: req.Breakfast||0, have_B: have.Breakfast,
        need_T: req.Tour||0,      have_T: have.Tour,
        need_D: req.Dinner||0,    have_D: have.Dinner,
        need_CO:req.CO||0,        have_CO:have.CO
      });
    }
  }

  // pretty console output
   if (missing.length) {
   LOG.error("⛔ Coverage MISSING", missing);
 }
   if (extra.length) {
   LOG.warn("⚠️ Coverage EXTRA", extra);
 }

 LOG.table(rows);

  return { missing, extra, matrix: rows };
}




 // --- Learned rotation + shadow helpers ---
 function baseTaskName(t = "") {
   const low = t.toLowerCase();
   if (low.startsWith("dinner")) return "Dinner";
   if (low === "co" || low === "changeover") return "CO";
   if (low.startsWith("tour")) return "Tour";
   if (low.startsWith("breakfast")) return "Breakfast";
   return t;
 }

 // Can a shadow (new staff) take this window? Keep it simple: no overlap + 11h overnight
 function canShadow(emp, dayName, building, start, end) {
   // block if OFF
   if (hasRepos(emp, dayName)) return false;
   // no overlap
   if (!isFreeThatDay(emp, dayName, { task: "SHADOW", start, end, building })) return false;
   // overnight 11h
   const y = prevDayName(dayName);
   const yEnd = lastEndOn(emp, y);
   if (yEnd) {
     const restMin = (24*60 - mins(yEnd)) + mins(start);
     if (restMin < 11*60) return false;
   }
   return true;
 }

  function findShadow(employees, dayName, building, start, end) {
  if (!FEATURES.SHADOW_PAIRING) return null; // ⬅️ gate
  return employees.find(e =>
    e?.isNew && e.shadowWeeksLeft > 0 && canShadow(e, dayName, building, start, end)
  ) || null;
}



// Changeover options
const CO_OPTIONS = {
  splitBreakfastWindow: false,
  breakfastCoLabel: "Breakfast → CO" // set true if you want 07:15–08:45 + 08:45–10:45
};


// HH:MM helpers
const maxHHMM = (a,b) => (mins(a) > mins(b) ? a : b);

function removeBreakfastThisDay(emp, dayName, building) {
  emp.shifts[dayName] = (emp.shifts[dayName] || []).filter(
    s => (s.task || "").toLowerCase() !== "breakfast" || s.building !== building
  );
}

// --- VALIDATOR: verifies your 5 business rules + shows misses/violations ---
export function validateAutoFromAccommodation(emps, accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO).startOf("day");
  const demand = buildPerBuildingDemand(accommodationData, startDateISO);
  const dayNames = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

  const issues = []; // each: { day, building, rule, detail }
  const isDinnerish = (t="") => {
    const tt = (t||"").toLowerCase();
    return tt.startsWith("dinner") || tt.includes("activity");
  };
  const isTourish = (t="") => (t||"").toLowerCase().startsWith("tour") || (t||"").toLowerCase().includes("breakfast → tour");
  const isBreakfast = (t="") => (t||"").toLowerCase().trim() === "breakfast";

  // helper: unique employees with a task at building/day
  const uniqPeopleWith = (day, building, pred) => {
    const set = new Set();
    for (const e of emps) {
      const L = e.shifts?.[day] || [];
      if (L.some(s => !s.shadow && s.building === building && pred(s))) set.add(e.id);
    }
    return [...set];
  };

  // helper: first/only dinner holder at building/day
  const dinnerHolder = (day, building) => {
    for (const e of emps) {
      const L = e.shifts?.[day] || [];
      if (L.some(s => !s.shadow && s.building === building && isDinnerish(s.task))) return e;
    }
    return null;
  };

  // continuity memory per building for rule #2
  const lastTourLeadByBldg = {};

  for (let di = 0; di < dayNames.length; di++) {
    const dayName = dayNames[di];
    const byB = demand[dayName] || {};
    const theDay = weekStart.add(di, "day");

    for (const building of Object.keys(byB)) {
      const { breakfast, dinner, activity } = mealAndActivityWindow(accommodationData, theDay, building);

      // use the helper directly
      const { present, isArrival, isDeparture } = presenceFlags(accommodationData, theDay, building);
      const inStay = present && !isArrival && !isDeparture;


      // ---------- Rule 1: CO = 3 on arrival & departure; CO starts after breakfast on departure ----------
      if (isArrival || isDeparture) {
        const coPeople = uniqPeopleWith(dayName, building, s => (s.task||"").toLowerCase()==="co");
        if (coPeople.length !== 3) {
          issues.push({
            day: dayName, building, rule: "R1",
            detail: `Expected 3 distinct CO staff on ${isArrival ? "arrival" : "departure"} — got ${coPeople.length}.`
          });
        }
        // “when the group leaves after breakfast the CO starts” → on departure day,
        // warn if any CO slice starts BEFORE breakfast end (if we have a breakfast time)
        if (isDeparture && breakfast?.end) {
          const hasBfastCO = emps.some(e =>
            (e.shifts?.[dayName]||[]).some(s =>
              s.building===building && (s.task||"").toLowerCase().includes("breakfast → co")
            )
          );
          // If we *merged* Breakfast → CO, allow other CO slices during breakfast.
          const bad = hasBfastCO ? [] : emps.flatMap(e => (e.shifts?.[dayName]||[])
            .filter(s => (s.task||"").toLowerCase()==="co" && s.building===building && mins(s.start) < mins(breakfast.end))
          );
          if (bad.length) {
            issues.push({
              day: dayName, building, rule: "R1",
              detail: `CO has slices starting before breakfast end (${breakfast.end}).`
            });
          }
        }
      }

      // ---------- Rule 2: one person does Breakfast + full-day Tour on in-stay days (continuity preferred) ----------
      if (inStay) {
        // Find breakfast holder(s)
        const bfastPeople = uniqPeopleWith(dayName, building, s => isBreakfast(s.task));
        const segments = buildDayTourSegments(breakfast || null, dinner || null);
        if (!segments.length && (byB[building]?.Tour || 1)) {
          // If no segments could be built but Tour needed, flag (timing missing)
          // Not fatal if no Tour required that day.
        }
        let ok = false;
        let bfastTourLead = null;

        for (const pid of bfastPeople) {
          const e = emps.find(x => x.id === pid);
          if (!e) continue;
          const todays = e.shifts?.[dayName] || [];
          const hasB = todays.some(s => !s.shadow && s.building===building && isBreakfast(s.task));
          const coversAllTourSegs = segments.every(seg =>
            todays.some(s => !s.shadow && s.building===building && (s.task||"").toLowerCase().startsWith("tour")
              && mins(s.start) <= mins(seg.start) && mins(s.end) >= mins(seg.end))
          );
          if (hasB && (segments.length ? coversAllTourSegs : todays.some(s => (s.task||"").toLowerCase().startsWith("tour")))) {
            ok = true; bfastTourLead = e; break;
          }
        }

        if (!ok) {
          issues.push({
            day: dayName, building, rule: "R2",
            detail: `Expected one person to do Breakfast + FULL Tour coverage (same person) — not found.`
          });
        }

        // continuity: try same person across in-stay days
        if (bfastTourLead) {
          const prev = lastTourLeadByBldg[building];
          if (prev && prev !== bfastTourLead.id) {
            issues.push({
              day: dayName, building, rule: "R2",
              detail: `Continuity: Tour leader changed from ${prev} to ${bfastTourLead.id}.`
            });
          }
          lastTourLeadByBldg[building] = bfastTourLead.id;
        }
      }

      // ---------- Rule 3: Tour vs Dinner mutual exclusion; CO cutoff vs Dinner ----------
      for (const e of emps) {
        const L = (e.shifts?.[dayName] || []).filter(s => !s.shadow && s.building===building);
        if (!L.length) continue;

        const hasTour = L.some(s => isTourish(s.task));
        const hasDinner = L.some(s => isDinnerish(s.task));
        if (hasTour && hasDinner) {
          issues.push({ day: dayName, building, rule: "R3", detail: `${e.name||e.id} has Tour + Dinner on same day.` });
        }

        // CO cutoff based on Dinner presence
        const coEnds = L.filter(s => (s.task||"").toLowerCase()==="co").map(s => mins(s.end));
        if (coEnds.length) {
          const maxEnd = Math.max(...coEnds);
          const limit = hasDinner ? mins("13:00") : mins("15:30");
          if (maxEnd > limit) {
            issues.push({
              day: dayName, building, rule: "R3",
              detail: `${e.name||e.id} has CO ending at ${hhmm(maxEnd)} (limit ${hasDinner ? "13:00 with Dinner" : "15:30 without Dinner"}).`
            });
          }
        }
      }

      // ---------- Rule 4: Single Dinner per building; Dinner holder covers Activity window ----------
      if ((byB?.[building]?.Dinner || 0 ) > 0) {
        const dinnerPeople = uniqPeopleWith(dayName, building, s => isDinnerish(s.task));
        if (dinnerPeople.length !== 1) {
          issues.push({
            day: dayName, building, rule: "R4",
            detail: `Expected exactly 1 Dinner assignee — got ${dinnerPeople.length}.`
          });
        } else if (activity?.start && activity?.end) {
          const holder = dinnerHolder(dayName, building);
          if (holder) {
            const L = holder.shifts?.[dayName] || [];
            // must have a single span that covers activity
            const spans = L.filter(s => !s.shadow && s.building===building && isDinnerish(s.task));
            const coversActivity = spans.some(s => mins(s.start) <= mins(activity.start) && mins(s.end) >= mins(activity.end));
            if (!coversActivity) {
              issues.push({
                day: dayName, building, rule: "R4",
                detail: `Dinner person (${holder.name||holder.id}) does not cover Activity ${activity.start}-${activity.end}.`
              });
            }
          }
        }
      }
    }
  }

  // ---------- Output ----------
  const ok = issues.length === 0;
  if (!ok) LOG.error("⛔ AutoFromAccommodation: issues found");

  if (!ok) {
    console.groupCollapsed("%cDetail (click to expand)", "color:#444;font-weight:600");
    for (const it of issues) {
      console.warn(`[${it.rule}] ${it.day} ${it.building} — ${it.detail}`);
    }
    LOG.table(issues.map(x => ({ rule:x.rule, day:x.day, building:x.building, detail:x.detail })));
    console.groupEnd();
  }

  return { ok, issues };
}

function enforceSingleTourPerBuilding(employees) {
  for (const d of dayOrder) {
    const buildings = new Set();
    employees.forEach(e => (e.shifts?.[d]||[]).forEach(s => s.building && buildings.add(s.building)));

    buildings.forEach(building => {
      const holders = employees.map(e => {
        const L = (e.shifts?.[d]||[]).filter(s =>
          !s.shadow &&
          s.building === building &&
          (
            normalizeTask(s.task).startsWith("tour") ||
            normalizeTask(s.task).includes("breakfast → tour") ||
            normalizeTask(s.task).includes("breakfast -> tour")
          )
        );
        if (!L.length) return null;
        const minutes = L.reduce((m,s)=> m + (mins(s.end)-mins(s.start)), 0);
        const hasBreakfast = (e.shifts?.[d]||[]).some(s =>
          s.building === building && normalizeTask(s.task) === "breakfast"
        );
        return { e, minutes, hasBreakfast };
      }).filter(Boolean);

      if (holders.length <= 1) return;

      // Keep: breakfast+tour first; else longest tour; tiebreaker = lowest weekly minutes
      holders.sort((a,b)=>{
        if (a.hasBreakfast !== b.hasBreakfast) return a.hasBreakfast ? -1 : 1;
        if (b.minutes !== a.minutes) return b.minutes - a.minutes;
        return weeklyMinutes(a.e) - weeklyMinutes(b.e);
      });
      const keepId = holders[0].e.id;

      employees.forEach(emp => {
        if (emp.id === keepId) return;
        emp.shifts[d] = (emp.shifts?.[d]||[]).filter(s =>
          !(s.building === building && (
              normalizeTask(s.task).startsWith("tour") ||
              normalizeTask(s.task).includes("breakfast → tour") ||
              normalizeTask(s.task).includes("breakfast -> tour")
          ))
        );
      });
    });
  }
}


// ---- task label normalizers & predicates ----
function normalizeTask(t = "") {
  return String(t).toLowerCase().replace(/\s+/g, " ").trim();
}
function isDinnerish(task = "") {
  const t = normalizeTask(task);
  return t.startsWith("dinner") || t.includes("activity");
}

// Has at least one dinner/activity on this day?
function hasDinnerToday(emp, dayName) {
  return (emp.shifts?.[dayName] || []).some(s => {
    const t = (s.task || "").toLowerCase();
    return t.startsWith("dinner") || t.includes("activity");
  });
}

function isTourishTask(task = "") {
  const s = normalizeTask(task || "");
  return s.startsWith("tour")
      || s.includes("breakfast → tour")
      || s.includes("breakfast -> tour"); // fallback if arrow becomes ->
}





function didAnyTourToday(emp, dayName) {
  // uses merged "Breakfast → Tour" too
  const list = emp.shifts?.[dayName] || [];
  const hasTourSlice = list.some(s => {
    const t = normalizeTask(s.task || "");
    return t.startsWith("tour") || t.includes("breakfast → tour");
  });
  const flag = !!(emp._didTour && emp._didTour.has(dayName));
  return hasTourSlice || flag;
}




// Can this employee legally take a specific time window for CO on this day/building?
function canTakeWindow(emp, dayName, building, startHHMM, endHHMM, opts = { ignoreMax:false }) {
  // treat this as a CO shift
  const tpl = { task: "CO", start: startHHMM, end: endHHMM, building };

  // OFF day? do not assign
  if (hasRepos(emp, dayName)) return false;

  // no overlap
  if (!isFreeThatDay(emp, dayName, tpl)) return false;

  // allow merging with same-task (CO) contiguous pieces; else require 5h between distinct shifts
  if (!wouldMergeSameTask(emp.shifts?.[dayName], tpl)) {
    const todays = emp.shifts?.[dayName] || [];
    for (const s of todays) {
      const distinct = (s.task || "") !== "CO" || s.building !== building;
      if (!distinct) continue;
      const endGap   = mins(startHHMM) - mins(s.end);
      const startGap = mins(s.start)  - mins(endHHMM);
      if ((endGap > 0 && endGap < 300) || (startGap > 0 && startGap < 300)) return false;
    }
  }

  // 11h overnight rest (yesterday end → this start)
  const y = prevDayName(dayName);
  const yEnd = lastEndOn(emp, y);
  if (yEnd) {
    const restMin = (24*60 - mins(yEnd)) + mins(startHHMM);
    if (restMin < 11*60) return false;
  }

  // weekly max hours (can be ignored for the final “guarantee coverage” slot)
  if (!opts.ignoreMax) {
    const addMin = mins(endHHMM) - mins(startHHMM);
    const maxPerWeekMin = (emp.preferences?.maxHoursPerWeek ?? 35) * 60;
    if (weeklyMinutes(emp) + addMin > maxPerWeekMin) return false;
  }

  return true;
}


// Can this employee take *all* of these CO slices?
function canTakeAllWindows(emp, dayName, building, slices) {
  // simulate in-order placement so same-day 5h checks see earlier added CO pieces
  const scratch = JSON.parse(JSON.stringify(emp));
  scratch.shifts = scratch.shifts || { Mon:[], Tue:[], Wed:[], Thu:[], Fri:[], Sat:[], Sun:[] };
  for (const sl of slices) {
    if (!canTakeWindow(scratch, dayName, building, sl.start, sl.end)) return false;
    scratch.shifts[dayName] = [ ...(scratch.shifts[dayName] || []), { task:"CO", start: sl.start, end: sl.end, building } ];
  }
  return true;
}



function replaceShiftWindow(emp, dayName, oldStart, oldEnd, newStart, newEnd) {
  const list = emp.shifts?.[dayName] || [];
  const idx = list.findIndex(s => s.task === "CO" && s.start === oldStart && s.end === oldEnd);
  if (idx >= 0) {
    const copy = [...list];
    copy[idx] = { ...copy[idx], start: newStart, end: newEnd };
    emp.shifts[dayName] = copy;
    return true;
  }
  return false;
}

function firstAssigneeFor(empList, dayName, task, start, end) {
  for (const e of empList) {
    const L = e.shifts?.[dayName] || [];
    if (L.some(s => s.task === task && s.start === start && s.end === end)) return e;
  }
  return null;
}


// returns "HH:MM" from a template object that has end like "13:00"
const endHHMM = (tpl) => tpl?.end || "00:00";

// --- OFF/Repos helpers ---
const isReposShift = (s) => ((s.task || "").toLowerCase() === "repos");
const hasRepos = (emp, day) => (emp.shifts?.[day] || []).some(isReposShift);


// Default timings if not filled in form
const DEFAULTS = {
  breakfast: { start: "07:00", end: "09:00" },
  dinner: { start: "18:30", end: "21:00" },
  arrival: { start: "16:00", end: "18:00" },
  departure: { start: "07:00", end: "09:00" },
  activityAM: { start: "10:00", end: "12:00" },
  activityPM: { start: "14:00", end: "17:00" },
};

// Where to end daytime Tour if there is no Dinner time given
const DEFAULT_TOUR_DAY_END = "18:00";

// Auto breaks to carve out of the daytime tour (edit to taste)
const BREAK_RULES = [
  { label: "Lunch",       start: "12:30", durationMin: 30 }, // 12:30–13:00
  { label: "Short break", start: "15:00", durationMin: 15 }, // 15:00–15:15
];


// "07:30-08:45" | "07:30" | "" -> {start,end}
function parseRange(str, fallback) {
  if (!str) return { ...fallback };
  if (str.includes("-")) {
    const [s, e] = str.split("-").map(v => v.trim());
    return { start: s || fallback.start, end: e || fallback.end };
  }
  return { start: str.trim(), end: fallback.end };
}


function tailwindFor(building) {
  return buildingColorMap?.[building]?.tailwind || "bg-yellow-100";
}

// ==== SMART SCHEDULER CONFIG (fairness/continuity) ====
const SMART_CFG = {
  MAX_DINNERS_PER_WEEK: 3,        // strict cap per person
  HOURS_EQUALIZE_TOLERANCE_MIN: 60 * 4, // try to keep weekly hours within ±4h
  WEIGHTS: {
    continuitySameBuilding: 4,     // keep same person on same building across the stay
    breakfastThenTour: 6,          // prefer Breakfast person to do Tour same day/building
    fairnessHours: 0.01,           // prefer lower total minutes (pull towards average)
    preferredBuilding: 3,          // slight bias if employee has preferredBuildings
    dinnerOverusePenalty: 5        // penalize candidates above dinner cap
  }
};

// Optional per-employee fields supported:
// e.preferredBuildings?: string[]; e.seniority?: 'junior'|'mid'|'senior';
// e.skills may include 'driver', 'first_aid', etc. (kept simple list).

// ---- week/day helpers ----
//const dayOrder = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const prevDayName = d => {
  const i = dayOrder.indexOf(d);
  return i > 0 ? dayOrder[i - 1] : null; // null = “no previous day in this week”
};

// Total minutes & dinner count this week (current state)
function totalMinutesThisWeek(emp){
  return Object.values(emp.shifts||{}).flat().reduce((m,s)=>{
    if(!s?.start||!s?.end) return m; return m + (mins(s.end)-mins(s.start));
  },0);
}
function dinnersThisWeek(emp){
  return Object.values(emp.shifts||{}).flat().filter(s =>
    (s.task||"").toLowerCase().startsWith("dinner")
  ).length;
}

// Find if employee already worked this building earlier this week
function workedBuildingThisWeek(emp, building){
  return Object.entries(emp.shifts||{}).some(([d,list]) =>
    (list||[]).some(s => (s.building||"")===building)
  );
}
function workedBuildingYesterday(emp, dayName, building){
  const y = prevDayName(dayName); if(!y) return false;
  return (emp.shifts?.[y]||[]).some(s => (s.building||"")===building);
}

// Merge "Breakfast" immediately followed by one or more "Tour" slices (<=5m gap, same building)
// Returns a new array of shifts for that day.
function mergeBreakfastWithTour(dayShifts = []) {
  const toMin = (t) => {
    const [h, m] = (t || "0:0").split(":").map(Number);
    return h * 60 + m;
  };

  const list = [...dayShifts].sort((a, b) => toMin(a.start) - toMin(b.start));
  const out = [];

  for (let i = 0; i < list.length; i++) {
    const cur = list[i];
    const task = (cur.task || "").toLowerCase().trim();

    // only merge when current slice is Breakfast
    if (task !== "breakfast") {
      out.push(cur);
      continue;
    }

    let mergedStart = cur.start;
    let mergedEnd = cur.end;
    const building = cur.building || cur.meta?.building;
    let j = i + 1;

    // chain all contiguous Tour slices (gap <= 5 minutes; same building if provided)
    while (j < list.length) {
      const next = list[j];
      const isTour = (next.task || "").toLowerCase().startsWith("tour");
      const sameBuilding = !building || !next.building
        ? true
        : next.building === building;
      const gap = toMin(next.start) - toMin(mergedEnd);

      if (isTour && sameBuilding && gap >= 0 && gap <= 5) {
        mergedEnd = next.end;   // extend through this tour segment
        j++;
      } else {
        break;
      }
    }

    if (mergedEnd !== cur.end) {
      // We consumed at least one Tour: replace with a single merged slice
      out.push({
        ...cur,
        start: mergedStart,
        end: mergedEnd,
        task: "Breakfast → Tour",
        // keep color/building/meta from breakfast unless you want a specific color
        // color: cur.color || "bg-amber-100",
      });
      i = j - 1; // skip the Tour slices we merged
    } else {
      out.push(cur);
    }
  }

  return out;
}


// ---------- helpers ----------
const mins = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const shiftMinutes = (tpl) => mins(tpl.end) - mins(tpl.start);

const hhmm = (m) => `${String(Math.floor(m/60)).padStart(2,"0")}:${String(m%60).padStart(2,"0")}`;

// Split [start,end] by BREAK_RULES into clean segments
function splitByConfiguredBreaks(startHHMM, endHHMM) {
  const S = mins(startHHMM), E = mins(endHHMM);
  if (!(E > S)) return [];

  let segments = [{ s: S, e: E }];

  for (const br of BREAK_RULES) {
    const bS = mins(br.start);
    const bE = bS + (br.durationMin || 0);
    if (bE <= S || bS >= E) continue;

    const next = [];
    for (const seg of segments) {
      if (bE <= seg.s || bS >= seg.e) { next.push(seg); continue; }
      if (seg.s < bS) next.push({ s: seg.s, e: Math.max(seg.s, bS) });
      if (seg.e > bE) next.push({ s: Math.min(seg.e, bE), e: seg.e });
    }
    segments = next;
  }

  return segments
    .filter(x => x.e - x.s >= 5) // drop tiny slivers
    .map(x => ({ start: hhmm(x.s), end: hhmm(x.e) }));
}

// Build daytime Tour segments when there is NO mid-day activity:
// start at Breakfast END → end at Dinner START (or DEFAULT_TOUR_DAY_END)
function buildDayTourSegments(breakfastWindow, dinnerWindow) {
  if (!breakfastWindow?.end) return [];
  const dayStart = breakfastWindow.end;
  const dayEnd   = dinnerWindow?.start || DEFAULT_TOUR_DAY_END;
  if (mins(dayEnd) <= mins(dayStart)) return [];
  return splitByConfiguredBreaks(dayStart, dayEnd);
}

function assignTourSegmentsNoActivity({
  employees, dayName, building, shiftTemplatesGrouped,
  segments, preferredEmpIds = [], rotationIds = []
}) {
  // HARD RULE: no partial tours — leave unfilled so R2 validator can flag it.
  LOG.error(`[R2] ${dayName} ${building} — split tours are not allowed; leaving Tour unassigned.`);
  return 0;
}




function weeklyMinutes(emp) {
  return Object.values(emp.shifts || {}).flat().reduce((sum, s) => {
    if (!s?.start || !s?.end) return sum;
    return sum + shiftMinutes(s);
  }, 0);
}
function isFreeThatDay(emp, dayName, tpl) {
  // Hard off if day has a Repos marker
  if (hasRepos(emp, dayName)) return false;

  const list = emp.shifts?.[dayName] || [];
  const s = mins(tpl.start), e = mins(tpl.end);
  return !list.some(x => mins(x.start) < e && s < mins(x.end));
}


function pickTemplateForTask(shiftTemplatesGrouped, taskKey) {
  const all = Object.values(shiftTemplatesGrouped).flat();
  const exact = all.find(t => (t.task || "").toLowerCase() === taskKey.toLowerCase());
  if (exact) return exact;

  // fallback by section name
  const by = (k) => (shiftTemplatesGrouped[k] || [])[0];

  if (/^co$/.test(taskKey.toLowerCase())) return by("changeover") || exact;
  if (/^tour$/.test(taskKey.toLowerCase())) return by("Tour") || exact;
  if (/^breakfast$/.test(taskKey.toLowerCase())) return by("Breakfast") || exact;

  // dinner → prefer Dinner + Activity if available
  if (taskKey.toLowerCase().startsWith("dinner")) {
    const dinnerActivity = (shiftTemplatesGrouped["Dinner + Activity"] || [])
      .find(t => (t.task || "").toLowerCase().startsWith("dinner"));
    if (dinnerActivity) return dinnerActivity;

    const justDinner = all.find(t => (t.task || "").toLowerCase() === "dinner");
    if (justDinner) return justDinner;
    return (shiftTemplatesGrouped["Dinner + Activity"] || [])[0] || exact;
  }

  return all[0];
}

// Choose the best Tour template based on the activity window.
// 1) Prefer templates that fully cover the activity [start,end].
// 2) Otherwise choose the closest that minimizes uncovered minutes.
function pickBestTourTemplate(shiftTemplatesGrouped, activityWindow) {
  const all = Object.values(shiftTemplatesGrouped || {}).flat();
  const tours = all.filter(t => (t.task || "").toLowerCase().includes("tour"));

  if (!tours.length) {
    // fall back to generic picker so nothing breaks
    return pickTemplateForTask(shiftTemplatesGrouped, "Tour");
  }

  if (!activityWindow?.start || !activityWindow?.end) {
    // no specific activity window → choose the longest Tour template
    return tours.slice().sort((a, b) => {
      const durA = mins(a.end) - mins(a.start);
      const durB = mins(b.end) - mins(b.start);
      return durB - durA;
    })[0];
  }

  const aS = mins(activityWindow.start);
  const aE = mins(activityWindow.end);

  // First pass: templates that fully cover activity
  const covering = tours.filter(t => mins(t.start) <= aS && mins(t.end) >= aE);
  if (covering.length) {
    // among covering, pick the shortest that still covers (tighter fit)
    return covering.slice().sort((a, b) => {
      const durA = mins(a.end) - mins(a.start);
      const durB = mins(b.end) - mins(b.start);
      return durA - durB;
    })[0];
  }

  // Second pass: pick the closest by penalty (uncovered minutes)
  const withPenalty = tours.map(t => {
    const tS = mins(t.start), tE = mins(t.end);
    const leftGap  = Math.max(0, aS - tS); // tour starts earlier → small gap; starts later → penalty
    const rightGap = Math.max(0, tE - aE); // tour ends later → small gap; ends earlier → penalty
    // We want small absolute differences on both sides, so penalize undershoot/overshoot:
    const missLeft  = Math.max(0, aS - tS);     // tour starts AFTER activity start
    const missRight = Math.max(0, aE - tE);     // tour ends BEFORE activity end
    const penalty = missLeft + missRight + Math.abs(leftGap - rightGap) * 0.1;
    return { t, penalty };
  }).sort((x, y) => x.penalty - y.penalty);

  return withPenalty[0].t;
}


// ---------- rotation storage (per task & per building) ----------
function getRotation() {
  try { return JSON.parse(localStorage.getItem("aiRotation") || "{}"); }
  catch { return {}; }
}

function coDoubleIndexFor(building, weekKey) {
  const key = `coDoubleIndex::${building}`;
  let rot = {};
  try { rot = JSON.parse(localStorage.getItem(key) || "{}"); } catch {}
  let idx = rot[weekKey];
  if (idx === undefined) {
    // alternate 0 ↔ 1 each new week key
    const lastIdx = rot.__last ?? 1;
    idx = (lastIdx === 0 ? 1 : 0);
    rot[weekKey] = idx;
    rot.__last = idx;
    localStorage.setItem(key, JSON.stringify(rot));
  }
  return idx; // 0 means double 08:00–10:45; 1 means double 11:00–13:00
}


function setRotation(rot) {
  localStorage.setItem("aiRotation", JSON.stringify(rot));
}
const rotKey = (taskKey, building) => `${taskKey.toLowerCase()}::${building}`;

function buildTasksFromBooking(b) {
  const tasks = [];
  const start = dayjs(b.startDate).startOf("day");
  const end = dayjs(b.endDate).startOf("day");

  for (let d = start.clone(); d.isSameOrBefore(end, "day"); d = d.add(1, "day")) {
    // Breakfast
    const br = parseRange(b.breakfastTime, DEFAULTS.breakfast);
    tasks.push({ type: "Breakfast", date: d.format("YYYY-MM-DD"), start: d.hour(br.start.split(":")[0]).minute(br.start.split(":")[1]).toDate(), end: d.hour(br.end.split(":")[0]).minute(br.end.split(":")[1]).toDate(), building: b.building, school: b.school, pax: b.pax, color: b.color });

    // Activities
    const todays = (b.activityTimes || []).filter(a => a.date && dayjs(a.date).isSame(d, "day"));
    if (todays.length) {
      todays.forEach(a => {
        const st = a.start || DEFAULTS.activityAM.start;
        const en = a.end || DEFAULTS.activityAM.end;
        tasks.push({ type: a.label ? `Activity • ${a.label}` : "Activity", date: d.format("YYYY-MM-DD"), start: d.hour(st.split(":")[0]).minute(st.split(":")[1]).toDate(), end: d.hour(en.split(":")[0]).minute(en.split(":")[1]).toDate(), building: b.building, school: b.school, pax: b.pax, color: b.color });
      });
    } else {
      tasks.push({ type: "Activity AM", date: d.format("YYYY-MM-DD"), start: d.hour(DEFAULTS.activityAM.start.split(":")[0]).minute(DEFAULTS.activityAM.start.split(":")[1]).toDate(), end: d.hour(DEFAULTS.activityAM.end.split(":")[0]).minute(DEFAULTS.activityAM.end.split(":")[1]).toDate(), building: b.building, school: b.school, pax: b.pax, color: b.color });
      tasks.push({ type: "Activity PM", date: d.format("YYYY-MM-DD"), start: d.hour(DEFAULTS.activityPM.start.split(":")[0]).minute(DEFAULTS.activityPM.start.split(":")[1]).toDate(), end: d.hour(DEFAULTS.activityPM.end.split(":")[0]).minute(DEFAULTS.activityPM.end.split(":")[1]).toDate(), building: b.building, school: b.school, pax: b.pax, color: b.color });
    }

    // Dinner
    const dn = parseRange(b.dinnerTime, DEFAULTS.dinner);
    tasks.push({ type: "Dinner", date: d.format("YYYY-MM-DD"), start: d.hour(dn.start.split(":")[0]).minute(dn.start.split(":")[1]).toDate(), end: d.hour(dn.end.split(":")[0]).minute(dn.end.split(":")[1]).toDate(), building: b.building, school: b.school, pax: b.pax, color: b.color });
  }

  // Arrival (first day)
  const ar = parseRange(b.arrivalTime, DEFAULTS.arrival);
  tasks.push({ type: "Arrival", date: start.format("YYYY-MM-DD"), start: start.hour(ar.start.split(":")[0]).minute(ar.start.split(":")[1]).toDate(), end: start.hour(ar.end.split(":")[0]).minute(ar.end.split(":")[1]).toDate(), building: b.building, school: b.school, pax: b.pax, color: b.color });

  // Departure (last day)
  const dp = parseRange(b.departureTime, DEFAULTS.departure);
  tasks.push({ type: "Departure", date: end.format("YYYY-MM-DD"), start: end.hour(dp.start.split(":")[0]).minute(dp.start.split(":")[1]).toDate(), end: end.hour(dp.end.split(":")[0]).minute(dp.end.split(":")[1]).toDate(), building: b.building, school: b.school, pax: b.pax, color: b.color });

  return tasks;
}


// ---------- DEMAND: per-day, per-building ----------
/**
 * Rules implemented from your spec:
 * - CO (departure day): 3 staff PER building.
 * - Breakfast: 1 per building for each in-stay morning (days after arrival up to and including departure morning).
 * - Dinner: 1 per building for each evening the group is present (arrival night through the night before departure).
 * - Tour: 1 per building on days AFTER arrival (not arrival night), up to the day before departure.
 * - If multiple groups in the same building on the same day → still 1 per building (not per group).
 */
// --- Demand: per-day, per-building (CO on arrival & departure; Tour on in-stay days) ---
export function buildPerBuildingDemand(accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO);
  const days = [...Array(7)].map((_, i) => weekStart.add(i, "day"));
  const demand = {};
  days.forEach(d => (demand[d.format("ddd")] = {}));

  (accommodationData || []).forEach((rec) => {
    const building = rec.building;

    (rec.bookings || []).forEach(bk => {
      const start = dayjs(bk.startDate).startOf("day");
      const end   = dayjs(bk.endDate).startOf("day");

      days.forEach(d => {
        const dn = d.format("ddd");
        const cell = (demand[dn][building] ||= { Breakfast:0, Dinner:0, Tour:0, CO:0 });

        const present     = !d.isBefore(start, "day") && !d.isAfter(end, "day");
        const isArrival   = d.isSame(start, "day");
        const isDeparture = d.isSame(end, "day");
        const inStay      = present && !isArrival && !isDeparture;

        // Look up only what the form explicitly provides
        const { breakfast, dinner } = mealAndActivityWindow(accommodationData, d, building, { allowGlobal: true });

        // CO on arrival & departure
        if (isArrival || isDeparture) cell.CO = 3;

        // Breakfast only if booking has a breakfast window this day
        if (breakfast) cell.Breakfast = 1;

        // Dinner only if booking has a dinner window this day AND it's not the departure day
        if (dinner && !isDeparture) cell.Dinner = 1;

        // Tour policy: in-stay days. (Keep as-is or gate behind an explicit flag if you add one.)
        if (inStay) cell.Tour = 1;
      });
    });
  });

  // cap per building
  Object.keys(demand).forEach(d => {
    Object.entries(demand[d]).forEach(([b, c]) => {
      demand[d][b] = {
        Breakfast: Math.min(1, c.Breakfast || 0),
        Dinner:    Math.min(1, c.Dinner    || 0),
        Tour:      Math.min(1, c.Tour      || 0),
        CO:        Math.min(3, c.CO        || 0),
      };
    });
  });

  return demand;
}



// Map a day to ISO string for lookup in per-day maps on bookings
function isoOf(dayjsObj){ return dayjsObj.format("YYYY-MM-DD"); }

// STRICT by default: only return windows that exist in the booking.
// - uses per-day maps (breakfastTimes/dinnerTimes) first
// - then a single global time string if present (e.g., "18:30-21:00")
// - never falls back to DEFAULTS
function mealAndActivityWindow(accommodationData, theDay, building, opts = {}) {
  const { allowGlobal = true } = opts; // keep global strings as "explicit"
  const iso = isoOf(theDay);
  const out = { breakfast: null, dinner: null, activity: null };

  const rec = (accommodationData || []).find(b => b.building === building);
  if (!rec) return out;

  for (const bk of (rec.bookings || [])) {
    const st = dayjs(bk.startDate).startOf("day");
    const en = dayjs(bk.endDate).startOf("day");
    const present = !theDay.isBefore(st, "day") && !theDay.isAfter(en, "day");
    if (!present) continue;

    // BREAKFAST
    if (!out.breakfast) {
      if (bk.breakfastTimes?.[iso]?.start && bk.breakfastTimes?.[iso]?.end) {
        const { start, end } = bk.breakfastTimes[iso];
        out.breakfast = { start, end };
      } else if (allowGlobal && typeof bk.breakfastTime === "string" && bk.breakfastTime.includes("-")) {
        const [start, end] = bk.breakfastTime.split("-").map(v => v.trim());
        if (start && end) out.breakfast = { start, end };
      }
    }

    // DINNER
    if (!out.dinner) {
      if (bk.dinnerTimes?.[iso]?.start && bk.dinnerTimes?.[iso]?.end) {
        const { start, end } = bk.dinnerTimes[iso];
        out.dinner = { start, end };
      } else if (allowGlobal && typeof bk.dinnerTime === "string" && bk.dinnerTime.includes("-")) {
        const [start, end] = bk.dinnerTime.split("-").map(v => v.trim());
        if (start && end) out.dinner = { start, end };
      }
    }

    // ACTIVITY (per-day list)
    if (!out.activity && Array.isArray(bk.activityTimes) && bk.activityTimes.length) {
      const todays = bk.activityTimes.filter(a => a.date && dayjs(a.date).isSame(theDay, "day"));
      if (todays.length) {
        const a = todays[0];
        if (a.start && a.end) out.activity = { start: a.start, end: a.end, label: (a.label || "Activity").trim() };
      }
    }

    if (out.breakfast || out.dinner || out.activity) break;
  }

  // STRICT → do NOT apply DEFAULTS here
  return out;
}





function computeDayDemandScores(demand) {
  const scores = {};
  const W = { Breakfast: 5, Tour: 10, Dinner: 50, CO: 80 }; // heavier weight for Dinner/CO
  dayOrder.forEach(d => {
    const byB = demand[d] || {};
    let s = 0;
    Object.values(byB).forEach(c => {
      s += (W.Breakfast * (c.Breakfast || 0))
         + (W.Tour      * (c.Tour      || 0))
         + (W.Dinner    * (c.Dinner    || 0))
         + (W.CO        * (c.CO        || 0));
    });
    scores[d] = s;
  });
  return scores;
}

// --- Rest-rule helpers ---
// map Mon..Sun to next/prev
const nextDayName = d => dayOrder[Math.min(dayOrder.indexOf(d) + 1, dayOrder.length - 1)];
//const prevDayName = d => dayOrder[Math.max(dayOrder.indexOf(d) - 1, 0)];

// last end on a day, first start on a day
function lastEndOn(emp, day) {
  const list = emp.shifts?.[day] || [];
  if (!list.length) return null;
  const sorted = [...list].sort((a,b)=>mins(a.end)-mins(b.end));
  return sorted[sorted.length-1]?.end || null;
}
function firstStartOn(emp, day) {
  const list = emp.shifts?.[day] || [];
  if (!list.length) return null;
  const sorted = [...list].sort((a,b)=>mins(a.start)-mins(b.start));
  return sorted[0]?.start || null;
}

// treat tiny slices of the same task as one logical shift
function wouldMergeSameTask(existing, incoming) {
  // if same task & same building and the gap <= 30 min, consider continuous
  const SAME_TASKS = new Set(["Tour","Breakfast","Dinner","CO"]); // extend if you use variants
  const sameKind = (s) => (s.task||"").replace(/\s*\+.*/,'').trim();
  const sIn = sameKind(incoming);
  const overlapOrTouch = (s) => {
    if (sameKind(s) !== sIn) return false;
    if (s.building !== incoming.building) return false;
    const gap = Math.max( mins(incoming.start) - mins(s.end),
                          mins(s.start) - mins(incoming.end) );
    return gap <= 30; // <=30min → treat as continuous
  };
  return (existing||[]).some(overlapOrTouch);
}


function rebalanceFillIdleDays(employees) {
  const TARGET_MAX = 40 * 60; // minutes

  for (const day of ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]) {
    const idle = employees
      .map(e => ({ e, minutes: weeklyMinutes(e) }))
      .filter(x => (x.e.shifts?.[day] || []).length === 0)
      .sort((a,b) => a.minutes - b.minutes); // underworked first

    if (!idle.length) continue;

    const AVG = employees.length
  ? employees.map(weeklyMinutes).reduce((a,b)=>a+b,0) / employees.length
  : 0;

  const donors = employees
    .map(e => ({ e, minutes: weeklyMinutes(e), todays: (e.shifts?.[day] || []) }))
    .filter(x => {
      const hasAny = x.todays.length >= 1;
      const hasDinner = x.todays.some(s => (s.task || "").toLowerCase().startsWith("dinner"));
     return hasAny && (hasDinner || x.minutes > AVG + 180); // 3h above average
    })
  .sort((a,b) => b.minutes - a.minutes);


    for (const r of idle) {
      let filled = false;

      for (const d of donors) {
        if (filled) break;

        // donor's shifts today, prefer moving Dinner/CO first (keep breakfast→tour intact)
        const sorted = (d.e.shifts?.[day] || [])
         .slice()
          // ❗ don’t ever move CO slices; keep the bundle intact
          .filter(s => (s.task || "").toLowerCase() !== "co")
          // still prefer moving Dinner first
          .sort((a, b) => {
            const pa = (a.task || "").toLowerCase().startsWith("dinner") ? 0 : 1;
            const pb = (b.task || "").toLowerCase().startsWith("dinner") ? 0 : 1;
            return pa - pb;
          });

        for (let i = 0; i < sorted.length; i++) {
          const sft = sorted[i];
          const lowTask = (sft.task || "").toLowerCase();

          // don’t break breakfast→tour chain for donor
          const donorHasBreakfast = (d.e.shifts?.[day] || []).some(x =>
            (x.task || "").toLowerCase() === "breakfast" ||
            (x.task || "").toLowerCase().includes("breakfast → tour")
          );
          const isTourish = lowTask.startsWith("tour") || lowTask.includes("breakfast → tour");
          if (donorHasBreakfast && (isTourish || lowTask === "breakfast")) continue;

          // receiver legality checks
          if (!isFreeThatDay(r.e, day, sft)) continue;
          if (!wouldMergeSameTask(r.e.shifts?.[day], { ...sft })) {
            const todays = r.e.shifts?.[day] || [];
            let gapOK = true;
            for (const ts of todays) {
              const endGap = mins(sft.start) - mins(ts.end);
              const startGap = mins(ts.start) - mins(sft.end);
              const distinct = (ts.task || "") !== (sft.task || "") || ts.building !== sft.building;
              if (distinct && ((endGap > 0 && endGap < 300) || (startGap > 0 && startGap < 300))) { gapOK = false; break; }
            }
            if (!gapOK) continue;
          }
          const yIdx = Math.max(0, ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].indexOf(day)-1);
          const yDay = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][yIdx];
          const yEnd = lastEndOn(r.e, yDay);
          if (yEnd) {
            const rest = (24*60 - mins(yEnd)) + mins(sft.start);
            if (rest < 11*60) continue;
          }
          // dinner cap & no tour+dinner same day for receiver
          if (lowTask.startsWith("dinner")) {
            if (dinnersThisWeek(r.e) >= SMART_CFG.MAX_DINNERS_PER_WEEK) continue;
            const hasTour = (r.e.shifts?.[day] || []).some(x =>
              (x.task || "").toLowerCase().startsWith("tour") ||
              (x.task || "").toLowerCase().includes("breakfast → tour")
            );
            if (hasTour || (r.e._didTour && r.e._didTour.has(day))) continue;

            // ⛔ Receiver already has a dinner today → don't move a second dinner to them
            if (hasDinnerToday(r.e, day)) continue;
          }

          // move shift d -> r
          d.e.shifts[day] = (d.e.shifts?.[day] || []).filter(x => x !== sft);
          r.e.shifts[day] = [ ...(r.e.shifts?.[day] || []), sft ];
          filled = true;
          break;
        }
      }
    }
  }
}

function pickReposAfterScheduling(employees) {
  const DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  const dayMinutes = (emp, d) => (emp.shifts?.[d] || []).reduce((m,s)=>m + (mins(s.end)-mins(s.start)), 0);

  for (const emp of employees) {
    const sorted = DAYS.map(d => ({ day:d, min: dayMinutes(emp, d) })).sort((a,b)=>a.min - b.min);
    const chosen = [];

    for (const cand of sorted) {
      if (chosen.length === 2) break;

      if (cand.min === 0) {
        emp.shifts[cand.day] = [{ start:"00:00", end:"00:00", task:"Repos", color:"bg-gray-200", generatedByAI:true }];
        chosen.push(cand.day);
        continue;
      }

      // Try to resettle all shifts on that day to others
      const shifts = (emp.shifts?.[cand.day] || []).slice();
      let movedAll = true;

      for (const s of shifts) {
        // ❗ don’t relocate CO slices; they must stay together
        if ((s.task || "").toLowerCase() === "co") { continue; }
        let moved = false;
        const receivers = employees
          .filter(e2 => e2 !== emp)
          .sort((a,b)=>weeklyMinutes(a)-weeklyMinutes(b)); // underworked first
        for (const rec of receivers) {
          if (!isFreeThatDay(rec, cand.day, s)) continue;
          if (!wouldMergeSameTask(rec.shifts?.[cand.day], s)) {
            const todays = rec.shifts?.[cand.day] || [];
            let gapOK = true;
            for (const ts of todays) {
              const endGap = mins(s.start) - mins(ts.end);
              const startGap = mins(ts.start) - mins(s.end);
              const distinct = (ts.task || "") !== (s.task || "") || ts.building !== s.building;
              if (distinct && ((endGap > 0 && endGap < 300) || (startGap > 0 && startGap < 300))) { gapOK = false; break; }
            }
            if (!gapOK) continue;
          }
          const yIdx = Math.max(0, DAYS.indexOf(cand.day)-1);
          const yDay = DAYS[yIdx];
          const yEnd = lastEndOn(rec, yDay);
          if (yEnd) {
            const rest = (24*60 - mins(yEnd)) + mins(s.start);
            if (rest < 11*60) continue;
          }
          if ((s.task||"").toLowerCase().startsWith("dinner")) {
            const hasTour = (rec.shifts?.[cand.day] || []).some(x =>
              (x.task || "").toLowerCase().startsWith("tour") ||
              (x.task || "").toLowerCase().includes("breakfast → tour")
            );
            if (hasTour || (rec._didTour && rec._didTour.has(cand.day))) continue;
            if (dinnersThisWeek(rec) >= SMART_CFG.MAX_DINNERS_PER_WEEK) continue;
          }

          rec.shifts[cand.day] = [ ...(rec.shifts?.[cand.day] || []), s ];
          moved = true;
          break;
        }
        if (!moved) { movedAll = false; break; }
      }

      if (movedAll) {
        emp.shifts[cand.day] = [{ start:"00:00", end:"00:00", task:"Repos", color:"bg-gray-200", generatedByAI:true }];
        chosen.push(cand.day);
      }
    }
  }
}

function backfillBreakfastGaps(employees, demand, shiftTemplatesGrouped, accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO).startOf("day");
  for (const d of dayOrder) {
    const byBuilding = demand[d] || {};
    const dayIdx = dayOrder.indexOf(d);
    const theDay = weekStart.add(dayIdx, "day");

    for (const building of Object.keys(byBuilding)) {
      const needed = byBuilding[building]?.Breakfast || 0;
      if (needed <= 0) continue;

      const have = employees.filter(e =>
        (e.shifts?.[d] || []).some(s => {
          const t = (s.task || "").toLowerCase();
          return s.building === building && (
            t === "breakfast" || t.includes("breakfast → co") || t.includes("breakfast → tour")
          );
        })
      ).length;

      if (have >= needed) continue;

      const { breakfast } = mealAndActivityWindow(accommodationData, theDay, building);
      if (!breakfast?.start || !breakfast?.end) continue;

      // Look for a (single) Tour owner for this building/day
      const tourOwners = employees.filter(e =>
        (e.shifts?.[d] || []).some(s =>
          !s.shadow && s.building === building &&
          ((s.task || "").toLowerCase().startsWith("tour") || (s.task || "").toLowerCase().includes("breakfast → tour"))
        )
      );

      if (tourOwners.length === 1) {
        const lead = tourOwners[0];
        const leadHasBreakfast = (lead.shifts?.[d] || []).some(s => {
          const t = (s.task || "").toLowerCase();
          return s.building === building && (t === "breakfast" || t.includes("breakfast → tour") || t.includes("breakfast → co"));
        });

        if (!leadHasBreakfast) {
          const tpl = { task: "Breakfast", start: breakfast.start, end: breakfast.end, building };
          const y = prevDayName(d);
          const yEnd = lastEndOn(lead, y);
          const restOK = !yEnd || ((24*60 - mins(yEnd)) + mins(breakfast.start)) >= 11*60;

          if (restOK && isFreeThatDay(lead, d, tpl)) {
            lead.shifts[d] = [ ...(lead.shifts[d] || []), { ...tpl, color: tailwindFor(building), generatedByAI: true } ];
          } else {
            LOG.error(`[R2] ${d} ${building} — Tour lead can't take Breakfast; leaving Breakfast unassigned to avoid split.`);
          }
        }
        continue; // do NOT place Breakfast on anyone else
      }

      // No Tour that day → safe to backfill Breakfast normally (arrival/departure mornings, etc.)
      assignForBuildingDay({
        employees,
        dayName: d,
        building,
        taskKey: "Breakfast",
        slots: needed - have,
        shiftTemplatesGrouped,
        breakfastWindow: breakfast,
        allowOverAllocate: true
      });
    }
  }
}


function backfillTourGaps(employees, demand, shiftTemplatesGrouped, accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO).startOf("day");
  for (const d of dayOrder) {
    const byBuilding = demand[d] || {};
    const dayIdx = dayOrder.indexOf(d);
    const theDay = weekStart.add(dayIdx, "day");

    for (const building of Object.keys(byBuilding)) {
      const needed = byBuilding[building]?.Tour || 0;
      if (needed <= 0) continue;

      const have = employees.filter(e =>
       (e.shifts?.[d] || []).some(s =>
        s.building === building && isTourishTask(s.task)
       )
      ).length;


      if (have < needed) {
        const { breakfast, dinner } = mealAndActivityWindow(accommodationData, theDay, building);

        // Strict policy: try single-person full-day tour first
        const placedFull = assignTourOnePersonPerDay({
          employees,
          dayName: d,
          building,
          breakfastWindow: breakfast || null,
          dinnerWindow: dinner || null,
          preferredEmpId: null
        });

        if (!placedFull) {
          LOG.error(`[R2] ${d} ${building} — couldn't place one-person Tour; no partial tour will be assigned.`);
        }

      }
    }
  }
}


function backfillDinnerGaps(employees, demand, shiftTemplatesGrouped, accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO).startOf("day");

  for (const d of dayOrder) {
    const byBuilding = demand[d] || {};
    const dayIdx = dayOrder.indexOf(d);
    const theDay = weekStart.add(dayIdx, "day");

    for (const building of Object.keys(byBuilding)) {
      const needed = byBuilding[building]?.Dinner || 0;
      if (needed <= 0) continue;

      const have = employees.filter(e =>
        (e.shifts?.[d] || []).some(s =>
          (s.task || "").toLowerCase().startsWith("dinner") && s.building === building
        )
      ).length;

      if (have < needed) {
        const { dinner, activity } = mealAndActivityWindow(accommodationData, theDay, building);

        LOG.warn(`[BACKFILL] ${d} ${building} missing ${needed - have} Dinner(s). Trying fallback...`);

        assignForBuildingDay({
          employees,
          dayName: d,
          building,
          taskKey: "Dinner",
          slots: needed - have,
          shiftTemplatesGrouped,
          dinnerWindow: dinner || null,
          activityWindow: activity || null,
          // allow going above max hours as an emergency fill
          allowOverAllocate: true,
        });
      }
    }
  }
}




function applyReposForWeek(updated, demand) {
  const scores = computeDayDemandScores(demand);

  // helper: get consecutive day pairs inside the same week (Mon–Tue, ..., Sat–Sun)
  const consecutivePairs = [];
  for (let i = 0; i < dayOrder.length - 1; i++) {
    consecutivePairs.push([dayOrder[i], dayOrder[i + 1]]);
  }

  updated.forEach(emp => {
    // candidate “zero‑shift” days only (to guarantee no clash with work)
    const zeroDays = dayOrder.filter(d => (emp.shifts?.[d] || []).length === 0);

    let chosen = [];

    // 1) Try to find TWO CONSECUTIVE zero‑shift days with the lowest total demand score
    const zeroPairs = consecutivePairs
      .filter(([a, b]) => zeroDays.includes(a) && zeroDays.includes(b))
      .map(([a, b]) => ({
        pair: [a, b],
        score: (scores[a] ?? 0) + (scores[b] ?? 0) + Math.random() * 0.001, // tiny jitter to break ties
      }))
      .sort((x, y) => x.score - y.score);

    if (zeroPairs.length > 0) {
      chosen = zeroPairs[0].pair; // best consecutive pair
    } else {
      // 2) If we can’t get consecutive, take the two lowest‑demand zero‑shift days (non‑consecutive)
      if (zeroDays.length >= 2) {
        chosen = zeroDays
          .map(d => ({ d, score: (scores[d] ?? 0) + Math.random() * 0.001 }))
          .sort((x, y) => x.score - y.score)
          .slice(0, 2)
          .map(x => x.d);
      } else if (zeroDays.length === 1) {
        // 3) Only one zero‑shift day available → assign one repo, skip the 2nd to avoid overlapping real shifts
        chosen = [zeroDays[0]];
        console.warn(`Repos: only one zero‑shift day available for ${emp.name}; leaving second repos unassigned.`);
      } else {
        // 4) No zero‑shift days at all → skip (never place repos on working days)
        console.warn(`Repos: no zero‑shift days available for ${emp.name}; skipping repos to avoid overlap.`);
      }
    }

    // finally add the repos markers (visual only), guaranteed to be on empty days
    chosen.forEach(day => {
      const list = emp.shifts[day] || [];
      const hasRepos = list.some(s => (s.task || "").toLowerCase() === "repos");
      if (!hasRepos && list.length === 0) { // double‑guard: only if truly empty
        emp.shifts[day] = [
          ...list,
          { start: "00:00", end: "00:00", task: "Repos", color: "bg-gray-200", generatedByAI: true }
        ];
      }
    });
  });
}

function assignCOFullDay({
  employees,
  dayName,
  building,
  slots = 3,
  breakfastWindow = null,
  hasDinner = false,
  isDeparture = false
}) {
  if (slots <= 0) return 0;
  const want = Math.min(3, slots);

  // Build the day’s CO slices
  // Only 2 slices on departure (drop 13:30–15:00). Non-departure gets the 3rd slice when no dinner.
    let wins = [ { start:"08:00", end:"10:30" }, { start:"10:45", end:"13:00" } ];
    if (!isDeparture && !hasDinner) wins.push({ start:"13:30", end:"15:00" });

  // Shift first slice to start after breakfast on departure day
  if (isDeparture && breakfastWindow?.end) {
    wins[0].start = maxHHMM(wins[0].start, breakfastWindow.end);
  }

  const canTakeAllSlices = (emp, ignoreMax = false) =>
    wins.every(w => canTakeWindow(emp, dayName, building, w.start, w.end, { ignoreMax }));

  const score = (e) => {
    // prefer continuity & underworked
    let s = 0;
    if (workedBuildingThisWeek(e, building)) s += 5;
    if ((e.preferredBuildings||[]).includes(building)) s += 2;
    s += Math.max(0, 10000 - weeklyMinutes(e)); // underworked first
    return s;
  };

  const pool = employees
    .filter(e => (e.availability?.[dayName] ?? true) && !hasRepos(e, dayName))
    .sort((a,b)=>score(b)-score(a));

  let placed = 0;
  for (const emp of pool) {                      // pass 1: normal limits
   if (placed >= want) break;
   if (!canTakeAllSlices(emp, false)) continue;
   const slices = wins.map(w => ({
      task: "CO", start: w.start, end: w.end, building,
      color: tailwindFor(building), generatedByAI: true,
      meta: { coUntil: w.end } // last one will be 15:00
    }));
    emp.shifts[dayName] = [ ...(emp.shifts[dayName]||[]), ...slices ];
    placed++;
  }
   if (placed < want) {                           // pass 2: ignore max-hours as emergency
   for (const emp of pool) {
     if (placed >= want) break;
     // skip already placed
     const hasAny = (emp.shifts?.[dayName]||[]).some(s => (s.task||"").toLowerCase()==="co" && s.building===building);
     if (hasAny) continue;
     if (!canTakeAllSlices(emp, true)) continue;
     const slices = wins.map(w => ({
       task: "CO", start: w.start, end: w.end, building,
       color: tailwindFor(building), generatedByAI: true,
       meta: { coUntil: w.end, warning: "Over max hours (shortage)" }
     }));
     emp.shifts[dayName] = [ ...(emp.shifts[dayName]||[]), ...slices ];
     placed++;
   }
 }
  return placed;
}


function assignBreakfastPlusFullTour({
  employees, dayName, building, breakfastWindow, dinnerWindow
}) {
  // Build daytime tour: from breakfast.end → dinner.start (or 18:00 default), split by breaks
  const tourSegments = (() => {
    if (!breakfastWindow?.end) return [];
    const dayStart = breakfastWindow.end;
    const dayEnd   = dinnerWindow?.start || "18:00";
    if (mins(dayEnd) <= mins(dayStart)) return [];
    return splitByConfiguredBreaks(dayStart, dayEnd);
  })();

  if (!breakfastWindow || !tourSegments.length) return 0;

  const canTakeAll = (emp) => {
    if (hasRepos(emp, dayName)) return false;
    // breakfast
    if (!isFreeThatDay(emp, dayName, { task:"Breakfast", start:breakfastWindow.start, end:breakfastWindow.end, building })) return false;
    // all tour segments
    for (const seg of tourSegments) {
      if (!isFreeThatDay(emp, dayName, { task:"Tour", start:seg.start, end:seg.end, building })) return false;
    }
    // 11h rest vs yesterday
    const y = prevDayName(dayName);
    const yEnd = lastEndOn(emp, y);
    if (yEnd) {
      const rest = (24*60 - mins(yEnd)) + mins(breakfastWindow.start);
      if (rest < 11*60) return false;
    }
    return true;
  };

  const score = (e) => {
    let s = 0;
    if (workedBuildingThisWeek(e, building)) s += 5;
    if ((e.preferredBuildings||[]).includes(building)) s += 2;
    s += Math.max(0, 10000 - weeklyMinutes(e)); // underworked first
    return s;
  };

  const pool = employees
    .filter(e => (e.availability?.[dayName] ?? true) && !hasRepos(e, dayName))
    .sort((a,b)=>score(b)-score(a));

  for (const emp of pool) {
    if (!canTakeAll(emp)) continue;

    // breakfast
    emp.shifts[dayName] = [
      ...(emp.shifts[dayName]||[]),
      { task:"Breakfast", start:breakfastWindow.start, end:breakfastWindow.end, building, color:tailwindFor(building), generatedByAI:true }
    ];
    // full Tour
    for (const seg of tourSegments) {
      emp.shifts[dayName].push({ task:"Tour", start:seg.start, end:seg.end, building, color:tailwindFor(building), generatedByAI:true });
    }
    // mark for no-dinner rule
    markDidTour(emp, dayName);
    return 1;
  }
  return 0;
}


// like assignBreakfastPlusFullTour, but ONLY Tour (no breakfast)
// tries to give ALL daytime tour segments to a single person
function assignTourOnePersonPerDay({
  employees, dayName, building, breakfastWindow, dinnerWindow, preferredEmpId = null
}) {
  const segments = buildDayTourSegments(breakfastWindow || null, dinnerWindow || null);
  if (!segments.length) return 0;

  const canTakeAll = (emp) => {
    if (hasRepos(emp, dayName)) return false;

    // no overlap for all segments; allow “merge” for contiguous Tour slices
    for (const seg of segments) {
      if (!isFreeThatDay(emp, dayName, { task:"Tour", start:seg.start, end:seg.end, building })) return false;
      // overnight rest vs yesterday for the FIRST segment only (strongest constraint)
      const y = prevDayName(dayName);
      const yEnd = lastEndOn(emp, y);
      if (yEnd && seg === segments[0]) {
        const rest = (24*60 - mins(yEnd)) + mins(seg.start);
        if (rest < 11*60) return false;
      }
    }
    return true;
  };

  const score = (e) => {
    let s = 0;
    if (workedBuildingThisWeek(e, building)) s += 5;
    if ((e.preferredBuildings||[]).includes(building)) s += 2;
    s += Math.max(0, 10000 - weeklyMinutes(e));
    return s;
  };

  const basePool = employees
    .filter(e => (e.availability?.[dayName] ?? true) && !hasRepos(e, dayName))
    .sort((a,b)=>score(b)-score(a));

  // If we have a preferred lead, try them first
  const pool = preferredEmpId
    ? [ ...basePool.filter(e => e.id === preferredEmpId), ...basePool.filter(e => e.id !== preferredEmpId) ]
    : basePool;

  for (const emp of pool) {
    if (!canTakeAll(emp)) continue;

    for (const seg of segments) {
      emp.shifts[dayName] = [
        ...(emp.shifts[dayName] || []),
        { task:"Tour", start:seg.start, end:seg.end, building, color:tailwindFor(building), generatedByAI:true }
      ];
    }
    markDidTour(emp, dayName); // blocks dinner via your guards
    return 1;
  }
  // couldn’t place a full-day tour on one person → leave unfilled (or fallback later)
  return 0;
}



// ---------- assignment with pairing ----------
function assignForBuildingDay({
  employees,
  dayName,
  building,
  taskKey,
  slots,
  shiftTemplatesGrouped,
  preferredEmpIds = [],
  breakfastWindow = null,
  dinnerWindow = null,
  activityWindow = null,
  allowOverAllocate = true
}) {
  if (slots <= 0) return 0;

  const keyLower = (taskKey || "").toLowerCase();
  const rotationIds = (() => {
  try {
     const ids = (buildRotationOrder(employees, building, baseTaskName(taskKey)) || []).map(e => e.id);
     return ids;
   } catch { return []; }
 })();

  employees.forEach(e => { if (!e._didTour) e._didTour = new Set(); });


  // Template to use (Tour won't use this function anymore)
  const tplBase = pickTemplateForTask(shiftTemplatesGrouped, taskKey);
  if (!tplBase) return 0;

  let tpl = { ...tplBase };

  // Force Breakfast to exact per-day time from AddGroupDialog
if (keyLower.startsWith("breakfast") && breakfastWindow?.start && breakfastWindow?.end) {
  tpl.start = breakfastWindow.start;
  tpl.end   = breakfastWindow.end;
  tpl.task  = "Breakfast";
}


  // Expand Dinner to cover activity
  if (keyLower.startsWith("dinner")) {
    const dinStart = dinnerWindow?.start ?? tplBase.start;
    const dinEnd   = dinnerWindow?.end   ?? tplBase.end;
    const actStart = activityWindow?.start ?? null;
    const actEnd   = activityWindow?.end   ?? null;

    let mergedStart = dinStart;
    let mergedEnd   = dinEnd;

    if (actStart && actEnd) {
      mergedStart = Math.min(mins(actStart), mins(dinStart)) === mins(actStart) ? actStart : dinStart;
      mergedEnd   = Math.max(mins(actEnd),   mins(dinEnd))   === mins(actEnd)   ? actEnd   : dinEnd;
    }

    tpl.start = mergedStart;
    tpl.end   = mergedEnd;

    const label = (activityWindow?.label || "Activity").trim();
    const baseName = (tplBase.task || "Dinner").replace(/\s*\+\s*.*$/i, "Dinner").trim();
    tpl.task = `${baseName} + ${label}`;
  }

    // Everyone can do all tasks; only availability matters
      // Everyone can do all tasks; only availability matters
    let candidates = employees
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => (e.availability?.[dayName] ?? true) && !hasRepos(e, dayName));

      // Also exclude anyone who has a CO slice that ends at or after 15:00 on this day
  const hasLateCO = (emp) =>
    (emp.shifts?.[dayName] || []).some(s =>
      (s.task || "").toLowerCase() === "co" && mins(s.end) >= mins("15:00")
    );
  if (keyLower.startsWith("dinner")) {
    candidates = candidates.filter(({ e }) => !hasLateCO(e));
  }

  // 🚫 If this task is Dinner/Dinner + Activity, remove anyone who already did Tour today
  const didAnyTourToday = (emp) =>
    !!(emp._didTour && emp._didTour.has(dayName)) ||
    (emp.shifts?.[dayName] || []).some(s => {
      const t = (s.task || "").toLowerCase();
      return t.startsWith("tour") || t.includes("breakfast → tour");
    });

  if (keyLower.startsWith("dinner")) {
    const excluded = employees
    .filter(e => (e.availability?.[dayName] ?? true) && !hasRepos(e, dayName))
    .filter(e => didAnyTourToday(e))
    .map(e => e.name || e.id);

  LOG.debug(`[Dinner ${dayName} ${building}] excluded due to Tour:`, excluded);
    candidates = candidates.filter(({ e }) => !didAnyTourToday(e));
  }

    // ⛔ Also exclude anyone who already has a dinner/activity today
  if (keyLower.startsWith("dinner")) {
    candidates = candidates.filter(({ e }) => !hasDinnerToday(e, dayName));
  }




  if (!candidates.length) return 0;

  const maxPerWeek = (emp) => (emp.preferences?.maxHoursPerWeek ?? 35) * 60;

  const canAssign = (emp, ignoreMax = false) => {
    const addMin = mins(tpl.end) - mins(tpl.start);
    // 0) no overlap
    if (!isFreeThatDay(emp, dayName, tpl)) return false;

    // 0b) allow merging contiguous same-task slices (don’t block Tour segments, etc.)
    if (wouldMergeSameTask(emp.shifts?.[dayName], { ...tpl, building })) {
      // skip same-day 5h rule for “merged” logical shift; rest rules below still apply across days
    } else {
      // 1) 5h same-day break between distinct shifts
      const todays = emp.shifts?.[dayName] || [];
      // if employee already has a distinct shift today, ensure >= 300 min gap both sides
      for (const s of todays) {
        const endGap  = mins(tpl.start) - mins(s.end);   // gap after existing → before new
        const startGap = mins(s.start) - mins(tpl.end);  // gap before existing → after new
        const distinct = (s.task||"") !== (tpl.task||"") || s.building !== building;
        if (distinct) {
          // if they are in time order and gap exists but < 300 → reject
          if (endGap > 0 && endGap < 300) return false;
          if (startGap > 0 && startGap < 300) return false;
        }
      }
    }

    // 2) 11h overnight rest (last shift yesterday → this new shift today)
    const y = prevDayName(dayName);
    const yEnd = lastEndOn(emp, y);
    if (yEnd) {
      const restMin = (24*60 - mins(yEnd)) + mins(tpl.start);
      if (restMin < 11*60) return false;
    }

        // Tour person cannot do Dinner/Activity the same day
    const lowerTask = (tpl.task || "").toLowerCase();
    const isDinnerish = lowerTask.startsWith("dinner") || lowerTask.includes("activity");
    const didTourToday = !!(emp._didTour && emp._didTour.has(dayName));
    // ⛔ One dinner per person per day
    if (isDinnerish && hasDinnerToday(emp, dayName)) return false;
    if (isDinnerish && didTourToday) return false;

    // Defensive: also block if they already have Tour on this day
    if (isDinnerish) {
      const hasTourToday = (emp.shifts?.[dayName] || []).some(
        s => (s.task || "").toLowerCase().startsWith("tour") ||
            (s.task || "").toLowerCase().includes("breakfast → tour")
      );
      if (hasTourToday) return false;
    }

    

    // existing dinner rules
   if (keyLower.startsWith("dinner")) {
    if (dinnersThisWeek(emp) >= SMART_CFG.MAX_DINNERS_PER_WEEK) return false;
    }


    if (!ignoreMax && (weeklyMinutes(emp) + addMin > maxPerWeek(emp))) return false;
    return true;
  };


  const avgWeekMin = (() => {
    const totals = employees.map(totalMinutesThisWeek);
    return totals.reduce((a, b) => a + b, 0) / Math.max(1, totals.length);
  })();

  const score = (emp) => {
    let s = 0;
    if (workedBuildingThisWeek(emp, building)) s += SMART_CFG.WEIGHTS.continuitySameBuilding;
    if (workedBuildingYesterday(emp, dayName, building)) s += SMART_CFG.WEIGHTS.continuitySameBuilding;
    if ((emp.preferredBuildings || []).includes(building)) s += SMART_CFG.WEIGHTS.preferredBuilding;

    const delta = avgWeekMin - totalMinutesThisWeek(emp);
    s += delta * SMART_CFG.WEIGHTS.fairnessHours;

    if (keyLower.startsWith("dinner"))
      s -= dinnersThisWeek(emp) * SMART_CFG.WEIGHTS.dinnerOverusePenalty;

    return s;
  };

  const idxOf = (id) => {
      const i = rotationIds.indexOf(id);
      return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };
    const ordered = [...candidates].sort((a, b) => {
      const ra = idxOf(a.e.id), rb = idxOf(b.e.id);
      if (ra !== rb) return ra - rb;          // rotation priority first
      return score(b.e) - score(a.e);         // then your fairness score
  });

  const addShiftTo = (emp, shiftObj) => {
    // 🔒 Final hard guard: never add Dinner(+anything) to someone who toured today
    const lowerTask = (shiftObj.task || "").toLowerCase();
    const isDinnerish = lowerTask.startsWith("dinner") || lowerTask.includes("activity");

    const empDidTourToday =
      !!(emp._didTour && emp._didTour.has(dayName)) ||
      (emp.shifts?.[dayName] || []).some(s => {
        const t = (s.task || "").toLowerCase();
        return t.startsWith("tour") || t.includes("breakfast → tour");
      });

    if (isDinnerish && empDidTourToday) {
      console.warn(`Blocked Dinner for ${emp.name} on ${dayName} — already did Tour.`);
      return;
    }

    // ✅ add main shift
    emp.shifts[dayName] = [ ...(emp.shifts[dayName] || []), shiftObj ];

  };




  let assigned = 0;

  // Preferred first (no merge)
  for (const prefId of preferredEmpIds) {
    if (assigned >= slots) break;
    const hit = ordered.find(c => c.e.id === prefId);
    if (hit && canAssign(hit.e)) {
      addShiftTo(hit.e, { ...tpl, color: tailwindFor(building), building, generatedByAI: true });
      assigned++;
    }
  }

  // Remaining by score
  for (const pick of ordered) {
    if (assigned >= slots) break;
    if (preferredEmpIds.includes(pick.e.id)) continue;
    if (!canAssign(pick.e)) continue;

    addShiftTo(pick.e, { ...tpl, color: tailwindFor(building), building, generatedByAI: true });
    assigned++;
  }

  // Shortage fallback
  if (allowOverAllocate && assigned < slots) {
    for (const pick of ordered) {
      if (assigned >= slots) break;
      if (!canAssign(pick.e, /*ignoreMax*/ true)) continue;

      addShiftTo(pick.e, {
        ...tpl,
        color: tailwindFor(building),
        building,
        generatedByAI: true,
        meta: { warning: "Over max hours (shortage)" }
      });
      assigned++;
    }
  }

  return assigned;
}

function validateMatchesForm(emps, accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO).startOf("day");
  const issues = [];

  for (let di = 0; di < 7; di++) {
    const theDay = weekStart.add(di, "day");
    const dayName = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][di];

    // buildings that appear in the roster on this day
    const buildings = new Set();
    emps.forEach(e => (e.shifts?.[dayName]||[]).forEach(s => s.building && buildings.add(s.building)));

    buildings.forEach(building => {
      const { dinner, activity } = mealAndActivityWindow(accommodationData, theDay, building, { allowGlobal: true });

      const haveDinner = emps.some(e =>
        (e.shifts?.[dayName]||[]).some(s => !s.shadow && s.building===building && (s.task||"").toLowerCase().startsWith("dinner"))
      );
      const haveActivity = emps.some(e =>
        (e.shifts?.[dayName]||[]).some(s => !s.shadow && s.building===building && (s.task||"").toLowerCase().includes("activity"))
      );

      if (haveDinner && !dinner)   issues.push({ day: dayName, building, kind: "Dinner scheduled but no dinner window in form" });
      if (haveActivity && !activity) issues.push({ day: dayName, building, kind: "Activity scheduled but no activity in form" });
    });
  }

  if (issues.length) LOG.error("⛔ Form mismatch (schedule vs booking)", issues);
  return issues;
}




    // MAIN
    export function scheduleFromAccommodation(employees, shiftTemplatesGrouped, accommodationData, startDateISO) {
      // Base demand from accommodation…
      let demand = buildPerBuildingDemand(accommodationData, startDateISO);
      // ✅ ADD THIS LINE RIGHT HERE
  logFormWindows(accommodationData, startDateISO);
      // …then adjust with learned averages from previous weeks (aiMemory.js)
      try {
        // Flatten per-building counts into day totals so adjustDemandWithMemory can do its job,
        // then re-apply back per building (since per-building is 0/1 or 3, this keeps shape).
        // For simplicity: add the delta on the SAME building (keeps “per building” behavior).
        const dayTotals = {};
        Object.entries(demand).forEach(([day, byB]) => {
          dayTotals[day] = { Dinner:0, CO:0, Tour:0 };
          Object.values(byB).forEach(c => {
            dayTotals[day].Dinner += c.Dinner||0;
            dayTotals[day].CO     += c.CO||0;
            dayTotals[day].Tour   += c.Tour||0;
          });
        });
        const adjusted = adjustDemandWithMemory(dayTotals, accommodationData);
        // Spread any positive delta across buildings that already have that task flagged
        Object.entries(demand).forEach(([day, byB]) => {
          const delta = {
            Dinner: Math.max(0, (adjusted[day]?.Dinner||0) - (dayTotals[day]?.Dinner||0)),
            CO:     Math.max(0, (adjusted[day]?.CO    ||0) - (dayTotals[day]?.CO    ||0)),
            Tour:   Math.max(0, (adjusted[day]?.Tour  ||0) - (dayTotals[day]?.Tour  ||0)),
          };
          if (delta.Dinner || delta.CO || delta.Tour) {
            for (const [building, counts] of Object.entries(byB)) {
              if (delta.Dinner && counts.Dinner > 0) { counts.Dinner = Math.min(1, (counts.Dinner||0) + 1); delta.Dinner--; }
              if (delta.Tour   && counts.Tour   > 0) { /* keep at 1 */ delta.Tour--; }
              if (delta.CO     && counts.CO     > 0) { counts.CO = Math.min(3, (counts.CO||0) + 1); delta.CO--; }
              if (delta.Dinner<=0 && delta.Tour<=0 && delta.CO<=0) break;
            }
          }
        });
      } catch (e) { console.warn("adjustDemandWithMemory failed; using base demand", e); }
      // Safety cap: never exceed per-building limits after memory distribution
    Object.values(demand).forEach(byB => {
      Object.values(byB).forEach(c => {
        c.Breakfast = Math.min(1, c.Breakfast || 0);
        c.Dinner    = Math.min(1, c.Dinner    || 0);
        c.Tour      = Math.min(1, c.Tour      || 0);
        c.CO        = Math.min(3, c.CO        || 0);
      });
    });
      LOG.debug("AI demand map for week:", demand);

    // Remove any existing Repos markers first (we will place fresh ones later)
  const updated = employees.map(e => {
    const base = { Mon:[], Tue:[], Wed:[], Thu:[], Fri:[], Sat:[], Sun:[] };
    const cleaned = {};
    for (const d of dayOrder) {
      const list = (e.shifts?.[d] || []).filter(s => !isReposShift(s));
      cleaned[d] = list;
    }
    return { ...e, shifts: { ...base, ...cleaned } };
  });


 

  // Day → Building → counts
    Object.entries(demand).forEach(([dayName, byBuilding]) => {
    const weekStart = dayjs(startDateISO).startOf("day");
    const dayIndex = dayOrder.indexOf(dayName); // Mon=0..Sun=6
    const theDay = weekStart.add(dayIndex, "day");
 // Mon=1 in dayjs with ISOWeek? if off, keep your own mapping
    Object.entries(byBuilding).forEach(([building, counts]) => {
     const { breakfast, dinner, activity} = mealAndActivityWindow(accommodationData, theDay, building);

     const { isArrival, isDeparture } =
     presenceFlags(accommodationData, theDay, building);
      // ---------- Breakfast (assign first, at exact  per-day time) ----------
    // continuity across stay: remember who led tour last time for this building
if (!globalThis.__tourLeadByBuilding) globalThis.__tourLeadByBuilding = {};
const tourLeadByBuilding = globalThis.__tourLeadByBuilding;

// ---------- Breakfast / Tour / CO / Dinner (new order) ----------
let breakfastAssignees = [];
let a1 = 0, a2 = 0, a3 = 0, a4 = 0;

// (A) Try Breakfast + Full Tour by ONE person (best case: same person does both)
let tourAssigned = 0;
let breakfastFromFullTour = 0;

if ((counts.Tour || 0) > 0 && breakfast) {
  // optional: bias to yesterday’s tour lead (continuity)
  // (assignBreakfastPlusFullTour doesn't take a preferred ID, so we just try it)
  tourAssigned = assignBreakfastPlusFullTour({
    employees: updated,
    dayName,
    building,
    breakfastWindow: breakfast,
    dinnerWindow: dinner
  });

  if (tourAssigned) {
    breakfastFromFullTour = 1;
    // remember who ended up with Tour today
    const lead = (updated.find(e =>
      (e.shifts?.[dayName]||[]).some(s => (s.task||"").toLowerCase().startsWith("tour") && s.building===building)
    ) || {}).id;
    if (lead) tourLeadByBuilding[building] = lead;
  }
}

// (B) Breakfast (only if not already placed by step A)
if (!breakfastFromFullTour && (counts.Breakfast || 0) > 0) {
  const beforeLens = updated.map(e => (e.shifts[dayName] || []).length);
  a1 = assignForBuildingDay({
    employees: updated,
    dayName,
    building,
    taskKey: "Breakfast",
    slots: counts.Breakfast,
    shiftTemplatesGrouped,
    breakfastWindow: breakfast || null,
  });
  updated.forEach((emp, idx) => {
    const grew = (emp.shifts[dayName] || []).length > (beforeLens[idx] || 0);
    if (!grew) return;
    const hasBreakfastHere = (emp.shifts[dayName] || []).some(
      s => (s.task === "Breakfast") && (s.building === building)
    );
    if (hasBreakfastHere) breakfastAssignees.push(emp.id);
  });
}

// If this is an arrival/departure (CO) day, you can reset continuity if you want:
// if ((counts.CO||0) > 0) delete tourLeadByBuilding[building];

// (C) Tour — enforce ONE person per day (prefer yesterday’s tour lead, else breakfast person)
if (!tourAssigned && (counts.Tour || 0) > 0) {
  const preferred = tourLeadByBuilding[building] || breakfastAssignees[0] || null;

  a2 = assignTourOnePersonPerDay({
    employees: updated,
    dayName,
    building,
    breakfastWindow: breakfast || null,
    dinnerWindow: dinner || null,
    preferredEmpId: preferred
  });

if (a2) {
  // remember who led tour today for continuity tomorrow
  const lead = (updated.find(e =>
    (e.shifts?.[dayName]||[]).some(s => (s.task||"").toLowerCase().startsWith("tour") && s.building===building)
  ) || {}).id;
  if (lead) tourLeadByBuilding[building] = lead;

  // ✅ Ensure Breakfast and Tour are on the SAME person to satisfy R2
  if (breakfast?.start && breakfast?.end && (counts.Breakfast || 0) > 0) {
    // remove any existing Breakfast at this building/day
    updated.forEach(e => {
      e.shifts[dayName] = (e.shifts[dayName]||[])
        .filter(s => !((s.task||"").toLowerCase()==="breakfast" && s.building===building));
    });

    // add Breakfast to the Tour lead if legal
    const leadEmp = updated.find(e => e.id === lead);
    if (leadEmp) {
      const tpl = { task:"Breakfast", start:breakfast.start, end:breakfast.end, building };
      const y = prevDayName(dayName);
      const yEnd = lastEndOn(leadEmp, y);
      const restOK = !yEnd || ((24*60 - mins(yEnd)) + mins(breakfast.start)) >= 11*60;
      if (restOK && isFreeThatDay(leadEmp, dayName, tpl)) {
        leadEmp.shifts[dayName] = [
          ...(leadEmp.shifts[dayName]||[]),
          { ...tpl, color: tailwindFor(building), generatedByAI: true }
        ];
        breakfastAssignees = [lead];
      }
    }
  }
} else {
  // Fallback: split the Tour across best available candidates so coverage isn't missed
  const tourSegments = buildDayTourSegments(breakfast || null, dinner || null);
  if (tourSegments.length) {
    a2 = assignTourSegmentsNoActivity({
      employees: updated,
      dayName,
      building,
      shiftTemplatesGrouped,
      segments: tourSegments,
      preferredEmpIds: breakfastAssignees,
      rotationIds: (buildRotationOrder(updated, building, "Tour") || []).map(e => e.id)
    });
  }
}

}

// (D) CO — keep your existing logic (unchanged), just moved AFTER Tour
let coPreferredIds = [];
if ((counts.CO || 0) > 0) {
  const hasDinner = !!(dinner && dinner.start && dinner.end);

  // Rank candidates: Breakfast(this building, this day) → continuity → fairness
  const avgWeekMin = (() => {
    const totals = updated.map(totalMinutesThisWeek);
    return totals.reduce((a,b)=>a+b,0)/Math.max(1,totals.length);
  })();
  const score = (emp) => {
    let s = 0;
    if (breakfastAssignees.includes(emp.id)) s += 1000;
    if (workedBuildingThisWeek(emp, building)) s += SMART_CFG.WEIGHTS.continuitySameBuilding;
    if (workedBuildingYesterday(emp, dayName, building)) s += SMART_CFG.WEIGHTS.continuitySameBuilding;
    if ((emp.preferredBuildings || []).includes(building)) s += SMART_CFG.WEIGHTS.preferredBuilding;
    const delta = avgWeekMin - totalMinutesThisWeek(emp);
    s += delta * SMART_CFG.WEIGHTS.fairnessHours;
    return s;
  };

  const candidates = updated
    .filter(e => (e.availability?.[dayName] ?? true) && !hasRepos(e, dayName))
    .sort((a,b)=>score(b)-score(a));

  const canTakeBundle = (emp, ignoreMax = false) => {
    let wins = hasDinner
      ? [ { start:"08:00", end:"10:30" }, { start:"10:45", end:"13:00" } ]
      : [ { start:"08:00", end:"10:45" }, { start:"11:00", end:"13:00" }, { start:"13:30", end:"15:00" } ];

    const isBreakfastCO = !!(breakfast?.start) && breakfastAssignees.includes(emp.id);

    const scratch = JSON.parse(JSON.stringify(emp));
    scratch.shifts = scratch.shifts || { Mon:[], Tue:[], Wed:[], Thu:[], Fri:[], Sat:[], Sun:[] };

    if (isBreakfastCO && CO_OPTIONS.splitBreakfastWindow) {
      removeBreakfastThisDay(scratch, dayName, building);
      wins = [
        { start: breakfast.start, end: breakfast.end },
        { start: breakfast.end,   end: "10:45"       },
        ...wins.slice(1)
      ];
    } else if (isBreakfastCO) {
      removeBreakfastThisDay(scratch, dayName, building);
      // Merge Breakfast directly into CO on *any* day (esp. departure) → "Breakfast → CO"
      wins[0].start = breakfast.start; // e.g., 07:00–10:45
    }

    for (const w of wins) {
      if (!canTakeWindow(scratch, dayName, building, w.start, w.end, { ignoreMax })) return false;
      scratch.shifts[dayName] = [
        ...(scratch.shifts[dayName] || []),
        { task:"CO", start:w.start, end:w.end, building }
      ];
    }
    return true;
  };

  const addBundle = (emp) => {
    let wins = [ { start:"08:00", end:"10:30" }, { start:"10:45", end:"13:00" } ];
    if (!isDeparture && !hasDinner) wins.push({ start:"13:30", end:"15:00" });

    const isBreakfastCO = !!(breakfast?.start) && breakfastAssignees.includes(emp.id);

    if (isBreakfastCO && CO_OPTIONS.splitBreakfastWindow) {
      removeBreakfastThisDay(emp, dayName, building);
      wins = [
        { start: breakfast.start, end: breakfast.end },
        { start: breakfast.end,   end: "10:45"       },
        ...wins.slice(1)
      ];
    } else if (isBreakfastCO) {
      removeBreakfastThisDay(emp, dayName, building);
      wins[0].start = breakfast.start;
    }



    const coSlices = wins.map((w, idx) => ({
        task: (isBreakfastCO && idx === 0)
        ? (CO_OPTIONS.breakfastCoLabel || "Breakfast → CO")
        : "CO",
      start: w.start, end: w.end, color: tailwindFor(building),
      building, generatedByAI: true
    }));

    emp.shifts[dayName] = [ ...(emp.shifts[dayName] || []), ...coSlices ];

  };


  const placed = [];
    // First, force-try the breakfast holder(s)
  for (const prefId of breakfastAssignees) {
    if (placed.length >= 3) break;
    const e = candidates.find(c => c.id === prefId);
    if (!e) continue;
    if (!placed.includes(e.id) && canTakeBundle(e, false)) {
      addBundle(e); placed.push(e.id);
    }
  }

  for (const emp of candidates) {
    if (placed.length >= 3) break;
    if (canTakeBundle(emp, false)) { addBundle(emp); placed.push(emp.id); }
  }
  if (placed.length < 3) {
    for (const emp of candidates) {
      if (placed.length >= 3) break;
      if (placed.includes(emp.id)) continue;
      if (canTakeBundle(emp, true)) { addBundle(emp); placed.push(emp.id); }
    }
  }

  coPreferredIds = placed.slice();
  a4 = placed.length;
  // --- DEPARTURE MORNING MERGE: ensure Breakfast → CO (single person) ---
if (isDeparture && breakfast?.start && breakfast?.end && placed.length) {
  const coAlreadyHasBreakfast = placed.some(id => breakfastAssignees.includes(id));

  if (!coAlreadyHasBreakfast) {
    const coLead = updated.find(e => e.id === placed[0]); // first CO assignee

    // legal checks: rest + no overlap at breakfast window
    const y = prevDayName(dayName);
    const yEnd = lastEndOn(coLead, y);
    const restOK = !yEnd || ((24*60 - mins(yEnd)) + mins(breakfast.start)) >= 11*60;
    const freeOK = isFreeThatDay(coLead, dayName, {
      task: "Breakfast", start: breakfast.start, end: breakfast.end, building
    });

    if (restOK && freeOK) {
      // 1) remove any Breakfast at this building/day (it was causing the 07:00–07:45 orphan)
      updated.forEach(emp => {
        emp.shifts[dayName] = (emp.shifts[dayName] || []).filter(s =>
          !(s.building === building && (s.task || "").toLowerCase() === "breakfast")
        );
      });

      // 2) extend the earliest CO slice on coLead back to breakfast.start and relabel it
      const todays = coLead.shifts[dayName] || [];
      let earliestIdx = -1;
      for (let i = 0; i < todays.length; i++) {
        const s = todays[i];
        if (s.building === building && (s.task || "").toLowerCase().includes("co")) {
          if (earliestIdx === -1 || mins(s.start) < mins(todays[earliestIdx].start)) earliestIdx = i;
        }
      }

      if (earliestIdx >= 0) {
        const copy = [...todays];
        copy[earliestIdx] = {
          ...copy[earliestIdx],
          start: breakfast.start,
          task: CO_OPTIONS.breakfastCoLabel || "Breakfast → CO",
        };
        coLead.shifts[dayName] = copy;

        // remember: breakfast is now owned by coLead
        breakfastAssignees = [coLead.id];
      }
    }
    // If rest/overlap fails, we leave assignments as-is (normal CO slices, separate short breakfast).
  }
}

}

// (E) Dinner — unchanged; your guards will remove it if they toured or had CO → ≥15:00
if ((counts.Dinner || 0) > 0) {
  a3 = assignForBuildingDay({
    employees: updated,
    dayName,
    building,
    taskKey: "Dinner",
    slots: counts.Dinner,
    shiftTemplatesGrouped,
    dinnerWindow: dinner || null,
    activityWindow: activity || null,
    preferredEmpIds: coPreferredIds.length ? coPreferredIds : breakfastAssignees
  });
}

    LOG.debug(`[${dayName}] ${building} -> assigned: B=${a1 || breakfastFromFullTour}, T=${a2 || tourAssigned}, D=${a3}, CO=${a4}`);

  });
});

   // 👉 Add two Repos days per employee, weighted to low-demand days
  

   // 👉 Merge Breakfast → Tour before returning
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const mergedEmployees = updated.map(emp => {
    const shifts = emp.shifts || {};
    const newShifts = { ...shifts };
    for (const d of DAYS) {
      newShifts[d] = mergeBreakfastWithTour(shifts[d] || []);
    }
    return { ...emp, shifts: newShifts };
  });

rebalanceFillIdleDays(mergedEmployees);
pickReposAfterScheduling(mergedEmployees);

// Fill any gaps for B/T/CO (Dinner last, because dinner can be removed by guards)
backfillBreakfastGaps(mergedEmployees, demand, shiftTemplatesGrouped, accommodationData, startDateISO);
backfillTourGaps(mergedEmployees, demand, shiftTemplatesGrouped, accommodationData, startDateISO);

// Guards that may remove some dinners (tour or CO→15:00 days)
guard_NoDinnerIfTour(mergedEmployees);
guard_NoDinnerIfLateCO(mergedEmployees);

// After guards, Dinner might be missing → fill again
backfillDinnerGaps(mergedEmployees, demand, shiftTemplatesGrouped, accommodationData, startDateISO);


// After guards and backfillDinnerGaps:
enforceSingleDinnerPerBuilding(mergedEmployees, accommodationData, startDateISO);
enforceSingleTourPerBuilding(mergedEmployees);

// Extra safety: nothing in roster unless it exists in the form
const formMismatches = validateMatchesForm(mergedEmployees, accommodationData, startDateISO);

// Optional auto-fix: remove any Dinner/Activity where the form has no window
for (const m of formMismatches) {
  mergedEmployees.forEach(e => {
    e.shifts[m.day] = (e.shifts[m.day]||[]).filter(s => {
      const t = (s.task||"").toLowerCase();
      if (s.building !== m.building) return true;
      if (m.kind.startsWith("Dinner")   && t.startsWith("dinner")) return false;
      if (m.kind.startsWith("Activity") && t.includes("activity")) return false;
      return true;
    });
  });
}

function logFormWindows(accommodationData, startDateISO) {
  const weekStart = dayjs(startDateISO);
  const rows = [];
  for (let i=0;i<7;i++){
    const d = weekStart.add(i,"day");
    const dn = d.format("ddd");
    (accommodationData||[]).forEach(rec=>{
      const bldg = rec.building;
      const { breakfast, dinner, activity } = mealAndActivityWindow(accommodationData, d, bldg, { allowGlobal:true });
      if (breakfast || dinner || activity) {
        rows.push({
          day: dn, building: bldg,
          breakfast: breakfast ? `${breakfast.start}-${breakfast.end}` : "",
          dinner:    dinner    ? `${dinner.start}-${dinner.end}`       : "",
          activity:  activity  ? `${activity.start}-${activity.end}`   : ""
        });
      }
    });
  }
  if (LOG_CONF.SHOW_FORM_WINDOWS) {
    LOG.table(rows);
  }
}



// (optional) one-run debugger to spot any violations that still slip through
(function debugNoDinnerIfTour(list){
  const DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  for (const emp of list) {
    for (const d of DAYS) {
      const L = emp.shifts?.[d] || [];
      if (!L.length) continue;
      const hasTour = didAnyTourToday(emp, d);
      const hasDinner = L.some(s => isDinnerish(s.task));
      if (hasTour && hasDinner) {
        LOG.error(`[VIOLATION] ${emp.name || emp.id} ${d} has Tour & Dinner:`,
          L.map(s => `${s.task}${s.shadow ? " (shadow)" : ""} ${s.start}-${s.end} @${s.building}`));
      }
    }
  }
})(mergedEmployees);

// After guards/backfills and enforceSingleDinnerPerBuilding:
const report = checkCoverage(mergedEmployees, demand, startDateISO);
const rules  = validateAutoFromAccommodation(mergedEmployees, accommodationData, startDateISO);

if (!rules.ok) LOG.error("Business-rule validator found issues:", rules.issues);
if (report.missing.length) LOG.error("Unfilled demand after scheduling:", report.missing);




return mergedEmployees;

}

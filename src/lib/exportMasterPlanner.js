import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
dayjs.extend(customParseFormat);

// ================== EXPORT-ONLY HELPERS ==================
const TOUCH_GAP_MIN = 5;

const toMin = (t = "00:00") => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};

const hhmm = (mins) => {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
};

const fmtHM = (mins = 0) => `${Math.floor(mins/60)}h ${mins % 60}m`;

const h2m = v => (Number.isFinite(v) ? Math.round(v * 60) : null);
const coalesce = (...vals) => vals.find(v => v != null);


// --- CO templates (fixed windows)
const CO_TEMPLATES = [
  { s: toMin("08:00"), e: toMin("10:30") }, // 08:00–10:30
  { s: toMin("10:45"), e: toMin("13:00") }, // 10:45–13:00
  { s: toMin("13:30"), e: toMin("15:00") }, // 13:30–15:00
];


// ---- Slot windows in minutes (same as the 4 columns)
const SLOT_WINDOWS = [
  { s: toMin("05:00"), e: toMin("11:00") }, // Morning
  { s: toMin("11:00"), e: toMin("15:00") }, // Afternoon 1
  { s: toMin("15:00"), e: toMin("18:00") }, // Afternoon 2
  { s: toMin("18:00"), e: toMin("24:00") }, // Evening
];

const overlapMins = (aS, aE, bS, bE) => Math.max(0, Math.min(aE, bE) - Math.max(aS, bS));

function slotByOverlap(s, e) {
  const overlaps = SLOT_WINDOWS.map(w => overlapMins(s, e, w.s, w.e));
  const max = Math.max(...overlaps);
  const ties = overlaps
    .map((v, i) => ({ v, i }))
    .filter(o => o.v === max)
    .map(o => o.i);

  if (ties.length === 1) return ties[0];

  // 1) Special-case the A1 vs A2 tie -> prefer A1 (index 1)
  if (ties.includes(1) && ties.includes(2)) return 1;

  // 2) Midpoint tie-breaker, but if exactly on a boundary, bias earlier slot
  const mid = (s + e) / 2;
  const midSlot =
    mid <= SLOT_WINDOWS[0].e ? 0 :
    mid <= SLOT_WINDOWS[1].e ? 1 :
    mid <= SLOT_WINDOWS[2].e ? 2 : 3;
  if (ties.includes(midSlot)) return midSlot;

  // 3) Final tie-breaker: prefer the EARLIER slot (leftmost)
  return Math.min(...ties);
}




// --- helpers for smart slot placement ---
function pickFill(seg) {
  let fill = "FFFFFFFF";
  if (seg?.color) {
    const raw = tailwindToHex[seg.color] || seg.color;
    if (/^#[0-9A-Fa-f]{6}$/.test(raw)) fill = "FF" + raw.replace("#","");
    else if (/^FF[0-9A-Fa-f]{6}$/.test(raw)) fill = raw;
  }
  return fill;
}

  function lineFor(seg) {
  const t = (seg.task || "").trim();
  const when = (seg.start && seg.end) ? `${seg.start} – ${seg.end}` : "";

  // Make CO match the two-line style
  if (/^(co|changeover)$/i.test(t)) {
    return `CO\n${when}`;
  }

  // Others unchanged
  return t ? `${t}\n${when}` : when;
}



/**
 * Place a segment in its best slot; if that cell is used, push right;
 * if none free to the right, use the nearest free on the left.
 * As a last resort, append to the preferred cell.
 */
function placeSegment(shiftCells, seg) {
  const preferred = slotByOverlap(seg._s, seg._e); // 0..3

  // try rightwards
  for (let i = preferred; i < 4; i++) {
    if (!shiftCells[i] || !shiftCells[i].value) {
      shiftCells[i] = { value: lineFor(seg), fillColor: pickFill(seg) };
      return;
    }
  }

  // try leftwards
  for (let i = preferred - 1; i >= 0; i--) {
    if (!shiftCells[i] || !shiftCells[i].value) {
      shiftCells[i] = { value: lineFor(seg), fillColor: pickFill(seg) };
      return;
    }
  }

  // last resort: append to preferred
  const idx = Math.min(preferred, 3);
  if (!shiftCells[idx]) shiftCells[idx] = { value: "", fillColor: pickFill(seg) };
  shiftCells[idx].value += `\n${lineFor(seg)}`;
}



// Strip "+ Activity" part so "Dinner + Disco" → "dinner"
const baseTask = (t = "") => t.replace(/\s*\+.*/i, "").trim().toLowerCase();

/**
 * Merge contiguous or adjacent slices for a single day.
 * - Same building + same base task, touching within ≤5 min → merge
 * - "Breakfast → Tour" followed by touching "Tour" (same building) → merge into "Breakfast → Tour"
 */
function normalizeDayForExport(dayShifts = []) {
  const list = [...dayShifts].sort((a, b) => toMin(a.start) - toMin(b.start));
  const out = [];

  for (const cur of list) {
    const prev = out[out.length - 1];
    if (!prev) {
      out.push({ ...cur });
      continue;
    }

    const sameBldg = (prev.building || "") === (cur.building || "");
    const gap = toMin(cur.start) - toMin(prev.end);
    const touches = gap >= 0 && gap <= TOUCH_GAP_MIN;

    const prevBase = baseTask(prev.task);
    const curBase = baseTask(cur.task);

    const b2tChain =
      touches && sameBldg &&
      (prev.task || "").toLowerCase().startsWith("breakfast → tour") &&
      (cur.task || "").toLowerCase().startsWith("tour");

    const sameTaskChain =
    touches &&
    sameBldg &&
    prevBase === curBase &&
    prevBase &&
    prevBase !== "co"; // ⬅️ do NOT merge CO pieces


    if (b2tChain || sameTaskChain) {
      prev.end = cur.end;
      if (b2tChain) prev.task = "Breakfast → Tour";
    } else {
      out.push({ ...cur });
    }
  }

  // Deduplicate
  const seen = new Set();
  return out.filter(s => {
    const k = `${s.start}|${s.end}|${(s.task || "").trim()}|${s.building || ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
// =========================================================


const colToLetter = (col) => {
  let letter = "";
  while (col > 0) {
    const rem = (col - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    col = Math.floor((col - 1) / 26);
  }
  return letter;
};



const getFontColorForHex = (hex) => {
  if (!hex || hex.length < 6) return "FF000000"; // default to black
  const c = hex.replace("#", "");
  const r = parseInt(c.substring(0, 2), 16);
  const g = parseInt(c.substring(2, 4), 16);
  const b = parseInt(c.substring(4, 6), 16);
  const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
  return brightness > 186 ? "FF000000" : "FFFFFFFF"; // black or white
};

// Darken a hex color so border is visible but still matches theme
function darkenHex(hex, percent = 15) {
  if (!hex.startsWith("#")) hex = `#${hex}`;
  const num = parseInt(hex.slice(1), 16);
  let r = (num >> 16) - Math.round(2.55 * percent);
  let g = ((num >> 8) & 0x00FF) - Math.round(2.55 * percent);
  let b = (num & 0x0000FF) - Math.round(2.55 * percent);
  r = r < 0 ? 0 : r;
  g = g < 0 ? 0 : g;
  b = b < 0 ? 0 : b;
  return (
    (1 << 24) +
    (r << 16) +
    (g << 8) +
    b
  )
    .toString(16)
    .toUpperCase()
    .slice(1);
}




const tailwindToHex = {
  "bg-yellow-100": "FFFDE68A",
  "bg-blue-100":   "FFDBEAFE",
  "bg-green-100":  "FFD9F99D",
  "bg-pink-100":   "FFFBCFE8",
  "bg-purple-100": "FFE9D5FF",
  "bg-red-100":    "FFFECACA",
  "bg-indigo-100": "FFC7D2FE",
  "bg-gray-100":   "FFF3F4F6",
  "bg-orange-100": "FFFFEDD5",
  "bg-gray-50":    "FFFAFAFA",

  // 🔥 Missing ones from your logs:
  "bg-white-50":   "FFFFFFFF",  // Or "FFF9FAFB" for light gray
  "bg-rose-100":   "FFFFE4E6",
  "bg-teal-100":   "FFCCFBF1",
};




const dayColors = [
  "FFE2F0D9", // Monday
  "FFFFFFCC", // Tuesday
  "FFCCE5FF", // Wednesday
  "FFFFD9E6", // Thursday
  "FFFFEACC", // Friday
  "FFD9D9FF", // Saturday
  "FFFFDADA", // Sunday
];

const dayHeaderColors = [
  "FFB7E1CD", // Monday - darker
  "FFF7F1C3", // Tuesday
  "FFB3D1F0", // Wednesday
  "FFF7CCD9", // Thursday
  "FFFDE6B9", // Friday
  "FFCCC6F3", // Saturday
  "FFF6BDBD", // Sunday
];

const dayShiftColors = [
  "FFE2F0D9", // Monday - lighter (same as your original)
  "FFFFFFCC", // Tuesday
  "FFCCE5FF", // Wednesday
  "FFFFD9E6", // Thursday
  "FFFFEACC", // Friday
  "FFD9D9FF", // Saturday
  "FFFFDADA", // Sunday
];


const buildingColorMap = {
  "Manoir": "FFFDE68A",     // Light Yellow
  "Auberge": "FFDBEAFE",    // Light Blue
  "Gareyne": "FFD9F99D",    // Light Green
  "Caserne A": "FFFFEDD5",  // Orange
  "Caserne B": "FFFFEDD5",  // Same Orange
};


// Softer grid greys
const BORDER_LIGHT  = "FFCBD5E1"; // slate-300
const BORDER_MEDIUM = "FF94A3B8"; // slate-400



const capitalize = (str) => str.charAt(0).toUpperCase() + str.slice(1);



export const exportMasterPlanner = async (accommodationData, staffData, weekDates) => {
  console.log(accommodationData); 
  const weekDatesParsed = weekDates.map(dateStr => dayjs(dateStr, "DD/MM/YYYY").format("YYYY-MM-DD"));

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Master Planner");

  const shiftLabels = ["Morning", "Afternoon 1", "Afternoon 2", "Evening"];
  const dayColSpan = shiftLabels.length;
  const weekDays = weekDates.map(date => dayjs(date, "DD/MM/YYYY").format("dddd"));

  // 1. Main Title Row
  sheet.mergeCells(1, 1, 1, 1 + weekDates.length * dayColSpan);
  const mainTitleCell = sheet.getCell(1, 1);
  mainTitleCell.value = "📅 Weekly Accommodation & Staff Planner";
  mainTitleCell.font = { name: "Segoe UI", bold: true, size: 16 };
  mainTitleCell.alignment = { horizontal: "center", vertical: "middle" };
  mainTitleCell.border = {
  top: { style: "medium", color: { argb: "FF000000" } },
  bottom: { style: "medium", color: { argb: "FF000000" } },
  left: { style: "medium", color: { argb: "FF000000" } },
  right: { style: "medium", color: { argb: "FF000000" } },
};


  // 2. Accommodation Title
  sheet.mergeCells(2, 1, 2, 1 + weekDates.length * dayColSpan);
  const accomTitleCell = sheet.getCell(2, 2);
  accomTitleCell.value = "🏨 Accommodation Plan";
  accomTitleCell.font = { name: "Segoe UI", bold: true, size: 14 };
  accomTitleCell.alignment = { horizontal: "center", vertical: "middle"  };
  accomTitleCell.border = {
  top: { style: "medium", color: { argb: "FF000000" } },
  bottom: { style: "medium", color: { argb: "FF000000" } },
  left: { style: "medium", color: { argb: "FF000000" } },
  right: { style: "medium", color: { argb: "FF000000" } },
};


  // 3. Date + Day Rows
  const dateRow = sheet.addRow(["", ...weekDates.flatMap(() => Array(4).fill(""))]);
  const dayRow = sheet.addRow(["", ...weekDates.flatMap(() => Array(4).fill(""))]);

  weekDates.forEach((date, i) => {
    const colStart = 2 + i * 4;
    const colEnd = colStart + 3;

    sheet.mergeCells(dateRow.number, colStart, dateRow.number, colEnd);
    sheet.mergeCells(dayRow.number, colStart, dayRow.number, colEnd);

    const dateCell = sheet.getCell(dateRow.number, colStart);
    const dayCell = sheet.getCell(dayRow.number, colStart);

    dateCell.value = date;
    dayCell.value = dayjs(date, "DD/MM/YYYY").format("dddd").toUpperCase();


    dateCell.alignment = dayCell.alignment = { horizontal: "center" };

    const headerColor = dayHeaderColors[i % 7];

    dateCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: headerColor },
    };
    dayCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: headerColor },
    };
    
    

    dateCell.font = dayCell.font = { name: "Segoe UI", bold: true };
  });



// 4. Accommodation Rows

const shiftMap = {
  "Morning": 0,
  "Afternoon 1": 1,
  "Afternoon 2": 2,
  "Evening": 3
};

let currentAccomRow = sheet.lastRow ? sheet.lastRow.number + 2 : 5;



accommodationData.forEach((buildingObj) => {
 const row = sheet.getRow(currentAccomRow);
  row.height = 30;

  const mergedRanges = new Set();

  // Building name cell
  const buildingCell = row.getCell(1);
  buildingCell.value = buildingObj.building;
  buildingCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: buildingColorMap[buildingObj.building]?.replace("#", "") || "FFFFFFFF" }
  };
  buildingCell.font = { bold: true, size: 14, color: { argb: "FF000000" } };

  // 🔁 Loop through each booking for that building
    // 🔁 Loop through each booking for that building
  buildingObj.bookings.forEach((b) => {
  if (!b.startDate || !b.endDate) return;

  const startShift = b.startShift || "Evening";
  const endShift   = b.endShift   || "Morning";

  const startDayIndex = weekDates.findIndex(d => dayjs(d, "DD/MM/YYYY").isSame(b.startDate, "day"));
  const endDayIndex   = weekDates.findIndex(d => dayjs(d, "DD/MM/YYYY").isSame(b.endDate, "day"));
  if (startDayIndex === -1 && endDayIndex === -1) return;

  const firstIdx = Math.max(0, startDayIndex === -1 ? 0 : startDayIndex);
  const lastIdx  = Math.min(weekDates.length - 1, endDayIndex === -1 ? weekDates.length - 1 : endDayIndex);

  const shiftMap = { "Morning": 0, "Afternoon 1": 1, "Afternoon 2": 2, "Evening": 3 };
  let startSlot = shiftMap[startShift] ?? 0;
  let endSlot   = shiftMap[endShift] ?? 3;

  // Clamp booking edges to visible week:
  // - If booking started BEFORE this sheet, begin at Morning of first visible day
  // - If booking ends AFTER this sheet, end at Evening of last visible day
  if (startDayIndex === -1) startSlot = 0; // Morning
  if (endDayIndex === -1)   endSlot   = 3; // Evening

  const bigStartCol = 2 + firstIdx * 4 + startSlot;
  const bigEndCol   = 2 + lastIdx * 4 + endSlot;

  const mergeKey = `${currentAccomRow}-${bigStartCol}-${bigEndCol}`;

  // ✅ Helper: check if any cell in the big span is already merged
  const canBigMerge = () => {
    for (let c = bigStartCol; c <= bigEndCol; c++) {
      if (sheet.getCell(currentAccomRow, c).isMerged) return false;
    }
    return true;
  };

  if (canBigMerge() && !mergedRanges.has(mergeKey)) {
    // ✅ Merge once for the whole booking
    sheet.mergeCells(currentAccomRow, bigStartCol, currentAccomRow, bigEndCol);
    mergedRanges.add(mergeKey);

    const cell = row.getCell(bigStartCol);
    const text = `${b.school}${b.pax ? `\n(${b.pax} pax)` : ""}`;
    cell.value = text;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.font = { bold: true, size: 12, color: { argb: getFontColorForHex(b.color) } };

    const fillColor = b.color?.replace("#", "") || "FFD700";
    const borderColor = darkenHex(`#${fillColor}`, 20);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillColor } };
    cell.border = {
      top:    { style: "medium", color: { argb: borderColor } },
      left:   { style: "medium", color: { argb: borderColor } },
      bottom: { style: "medium", color: { argb: borderColor } },
      right:  { style: "medium", color: { argb: borderColor } },
    };

  } else {
    // ❌ Fallback: merge + style per day like before
    for (let dayIdx = firstIdx; dayIdx <= lastIdx; dayIdx++) {
      const startSlot = dayIdx === startDayIndex ? (shiftMap[startShift] ?? 0) : 0;
      const endSlot   = dayIdx === endDayIndex   ? (shiftMap[endShift]   ?? 3) : 3;

      const startCol = 2 + dayIdx * 4 + startSlot;
      const endCol   = 2 + dayIdx * 4 + endSlot;

      const dayMergeKey = `${currentAccomRow}-${startCol}-${endCol}`;
      if (startCol <= endCol && !mergedRanges.has(dayMergeKey)) {
        if ([...Array(endCol - startCol + 1)].every((_, i) => !sheet.getCell(currentAccomRow, startCol + i).isMerged)) {
          sheet.mergeCells(currentAccomRow, startCol, currentAccomRow, endCol);
          mergedRanges.add(dayMergeKey);
        }
      }

      const cell = row.getCell(startCol);
      if (dayIdx === firstIdx) {
        cell.value = `${b.school}${b.pax ? `\n(${b.pax} pax)` : ""}`;
      } else {
        cell.value = "";
      }

      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.font = { bold: true, size: 12, color: { argb: getFontColorForHex(b.color) } };

      const fillColor = b.color?.replace("#", "") || "FFD700";
      const borderColor = darkenHex(`#${fillColor}`, 20);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fillColor } };
      cell.border = {
        top:    { style: "medium", color: { argb: borderColor } },
        left:   { style: "medium", color: { argb: borderColor } },
        bottom: { style: "medium", color: { argb: borderColor } },
        right:  { style: "medium", color: { argb: borderColor } },
      };
    }
  }
});

  // Next building row
  currentAccomRow++;
});




  // 5. Staff Planner Title
  sheet.addRow([]);
  const staffTitleRow = sheet.addRow(["👥 Staff Weekly Planner"]);
  sheet.mergeCells(staffTitleRow.number, 1, staffTitleRow.number, 1 + weekDates.length * 4);
  const staffTitleCell = sheet.getCell(staffTitleRow.number, 1);
  staffTitleCell.font = { bold: true, size: 14 };
  staffTitleCell.alignment = { horizontal: "center",vertical: "middle"  };

  // 6. Shift Labels Row
  const shiftLabelRow = sheet.addRow([
    "", // Employee name column
    ...weekDates.flatMap((_, i) => {
      const color = dayColors[i % 7];
      return shiftLabels.map(label => ({ label, color }));
    }),
    { label: "Total", color: "FFEFEFEF" } // ✅ Add this object for "Total"
  ]);
  
  
  shiftLabelRow.eachCell((cell, colIdx) => {
    const shiftInfo = shiftLabelRow.values[colIdx];
  
    let label = "";
    let fillColor = "FFD9D9D9"; // fallback color
  
    if (typeof shiftInfo === "object" && shiftInfo !== null) {
      label = shiftInfo.label;
      fillColor = shiftInfo.color || fillColor;
    } else {
      label = shiftInfo;
    }
  
    cell.value = label;
    cell.font = { bold: true, name: "Segoe UI", size: 11 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: fillColor },
    };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = {
      bottom: { style: "thin", color: { argb: BORDER_MEDIUM } },
    };
  });
  
  

// 7. Staff Rows (Fixed with correct shift alignment)
const dayKeys = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];



staffData.forEach((emp, empIndex) => {
  const rowData = [emp.name];
  const totalRowData = [""]; // Start with blank for name
  const bgColor = empIndex % 2 === 0 ? "FFFFFFFF" : "FFB7DEE8";
  let weeklyMinutes = 0; // Add this above the loop (outside dayKeys.forEach)

  // Categorise shifts based on their start time
    /*const shiftTimeRanges = {
      morning:    { start: "05:00", end: "10:59" },
      afternoon1: { start: "11:00", end: "14:59" },
      afternoon2: { start: "15:00", end: "17:59" },
      evening:    { start: "18:00", end: "23:59" }
    };

    function isTimeInRange(time, range) {
      const [h, m] = time.split(":").map(Number);
      const t = h * 60 + m;

      const [sh, sm] = range.start.split(":").map(Number);
      const startMins = sh * 60 + sm;

      const [eh, em] = range.end.split(":").map(Number);
      const endMins = eh * 60 + em;

      return t >= startMins && t < endMins;
    }

    function getShiftSlot(startTime) {
      if (isTimeInRange(startTime, shiftTimeRanges.morning)) return 0; // Morning
      if (isTimeInRange(startTime, shiftTimeRanges.afternoon1)) return 1; // Afternoon 1
      if (isTimeInRange(startTime, shiftTimeRanges.afternoon2)) return 2; // Afternoon 2
      if (isTimeInRange(startTime, shiftTimeRanges.evening)) return 3; // Evening
      return 0; // Default to Morning if no match
    }*/


        // boundaries and “gaps” for non-CO (Tour & others)
    const CUTS_DEFAULT = ["12:30", "13:00", "15:00", "15:15"].map(toMin);
    const GAPS_DEFAULT = [
      { s: toMin("12:30"), e: toMin("13:00") }, // lunch
      { s: toMin("15:00"), e: toMin("15:15") }  // short break
    ];

    // boundaries and gap for CO (Changeover)
    const CUTS_CO = ["10:45", "11:00", "13:00", "13:30"].map(toMin);
    const GAPS_CO = [
      { s: toMin("10:45"), e: toMin("11:00") }, // short break
      { s: toMin("13:00"), e: toMin("13:30") }  // lunch break
    ];


    // map a segment to a slot index (0..3)
    /*function slotFor(startMin, endMin) {
      if (endMin <= toMin("12:30")) return 0;                     // Morning
      if (startMin >= toMin("13:00") && endMin <= toMin("15:00")) return 1; // Afternoon 1
      if (startMin >= toMin("15:15") && endMin <= toMin("18:00")) return 2; // Afternoon 2
      if (startMin >= toMin("18:00")) return 3;                   // Evening
      // If odd span remains, push to the later bucket
      if (startMin < toMin("13:00") && endMin > toMin("12:30")) return 1;
      if (startMin < toMin("15:15") && endMin > toMin("15:00")) return 2;
      return 3;
    }*/

    function pad(h, m) {
      return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`;
    }
    function fromMin(mins) {
      return pad(Math.floor(mins/60), mins % 60);
    }

  function splitForSlots(shift) {
    if (!shift.start || !shift.end) return [];
    const s = toMin(shift.start), e = toMin(shift.end);
    if (!(e > s)) return [];

    return [{ ...shift, _s: s, _e: e }];
  }





  dayKeys.forEach((dayKey) => {
    const shifts = emp.shifts?.[dayKey] || [];
    const shiftCells = Array(4).fill(null);
    let dailyMinutes = 0;
    const normalizedShifts = normalizeDayForExport(shifts);

  // Check if the whole day is a special shift
const isRepos = shifts.some(s => /repos/i.test(s.task));
const isRecup = shifts.some(s => /récup/i.test(s.task));
const isFerier = shifts.some(s => /férié/i.test(s.task));
const isConge = shifts.some(s => /congé/i.test(s.task));

if (isRepos || isRecup || isFerier || isConge) {
 let label = "REPOS", color = "FFFFFF00";
  if (isRecup)  { label = "RÉCUP";      color = "FFADD8E6"; }
  if (isFerier) { label = "JOUR FÉRIÉ"; color = "FFFFC0CB"; }
  if (isConge)  { label = "CONGÉS";     color = "FFFFA07A"; }


  // Fill all 4 shifts for the day with same label/color
  for (let i = 0; i < 4; i++) {
    shiftCells[i] = { value: label, fillColor: color, special: true };
  }

  // ✅ Add time for totals:
  if (isFerier || isConge) {
    dailyMinutes += 420; // 7h for Jour férié & Congés
  }
  // Repos & Récup remain 0h

} else {


  // Normal shift logic (smart, UI-like placement)
  // Build segments (CO can be split inside splitForSlots), then place per time
  const segs = normalizedShifts
    .flatMap(s => splitForSlots(s))
    .sort((a, b) => {
      const sa = slotByOverlap(a._s, a._e);
      const sb = slotByOverlap(b._s, b._e);
      // Put Evening (slot 3) first, then 0,1,2
      const ra = sa === 3 ? -1 : sa;
      const rb = sb === 3 ? -1 : sb;
      if (ra !== rb) return ra - rb;
      return a._s - b._s; // then by start time within the same slot
    });

  segs.forEach(seg => placeSegment(shiftCells, seg));



  // Normal shift logic
  // 1) split after normalization (we only cut lunch/short break, NOT 18:00)
  /*const segs = normalizedShifts.flatMap(s => splitForSlots(s));

  // 2) bucket by START time only, so a Tour 15:15–19:00 stays one piece in A2
  const buckets = [[], [], [], []];
  segs.forEach(seg => {
    // NEW: choose the box by *overlap* with the 4 time windows
    const idx = slotByOverlap(seg._s, seg._e);
    buckets[idx].push(seg);

  });



    // 3) sort each bucket by start time and render
    for (let slotIndex = 0; slotIndex < 4; slotIndex++) {
      const list = buckets[slotIndex].sort((a, b) => a._s - b._s);
      if (!list.length) continue;

      const cellLines = list.map(seg => {
        const hasTime = seg.start && seg.end;
        const taskText = seg.task || "";
        const timeText = hasTime ? `${seg.start} – ${seg.end}` : "";
        return `${taskText}${timeText ? `\n${timeText}` : ""}`;
      });

      // color: stick with first seg’s color if set
      let fillColor = "FFFFFFFF";
      const first = list[0];
      if (first?.color) {
        const raw = tailwindToHex[first.color] || first.color;
        if (/^#[0-9A-Fa-f]{6}$/.test(raw)) fillColor = "FF" + raw.replace("#", "");
        else if (/^FF[0-9A-Fa-f]{6}$/.test(raw)) fillColor = raw;
      }

      // join segments with a blank line between different tasks (optional)
      const value = cellLines.join("\n");

      // write cell
      if (shiftCells[slotIndex] && shiftCells[slotIndex].value) {
        shiftCells[slotIndex].value += `\n${value}`;
      } else {
        shiftCells[slotIndex] = { value, fillColor };
      }
    }*/

    // 4) totals (use original shifts — same as before)
    shifts.forEach(seg => {
      if (seg?.start && seg?.end) {
        const [sh, sm] = seg.start.split(":").map(Number);
        const [eh, em] = seg.end.split(":").map(Number);
        dailyMinutes += (eh * 60 + em) - (sh * 60 + sm);
      }
  });

      
}

    

    for (let i = 0; i < 4; i++) {
      if (!shiftCells[i]) shiftCells[i] = { value: "", fillColor: "FFFFFFFF" };
    }

    weeklyMinutes += dailyMinutes;

    rowData.push(...shiftCells);




    // Total below Afternoon 2
    const totalText = `${Math.floor(dailyMinutes / 60)}h ${dailyMinutes % 60}m`;
  // Add totalTime under 3rd shift column (Afternoon 2)
for (let i = 0; i < 4; i++) {
  if (i === 2) {
    totalRowData.push({ value: totalText, fillColor: "FFEFEFEF" });
  } else {
    totalRowData.push("");
  }
}

  });

  // --- Monthly summary under the name (supports multiple UI field names)
  const targetMins = coalesce(
    emp.monthTargetMins,
    h2m(emp.monthTargetHours),
    emp.contractMins,
    h2m(emp.contractHours)
  );

  const workedMins = coalesce(
    emp.monthWorkedMins,
    h2m(emp.monthWorkedHours),
    emp.mtdMins,
    h2m(emp.mtdHours)
  );

  // If your UI already computes "left", take it directly; otherwise derive it.
  const leftFromUI = coalesce(emp.monthLeftMins, h2m(emp.monthLeftHours));
  const leftMins =
    leftFromUI != null
      ? Math.max(leftFromUI, 0)
      : (Number.isFinite(targetMins) && Number.isFinite(workedMins))
          ? Math.max(targetMins - workedMins, 0)
          : null;

  // Always show LEFT if we have it; add MTD/Target when available
  if (leftMins != null || (workedMins != null && targetMins != null)) {
    const parts = [];
    if (workedMins != null && targetMins != null) {
      parts.push(`MTD: ${fmtHM(workedMins)} / ${fmtHM(targetMins)}`);
    }
    if (leftMins != null) {
      parts.push(`LEFT: ${fmtHM(leftMins)}`);
    }
    rowData[0] = `${emp.name}\n${parts.join(" • ")}`;
  }


// Make sure we only have 28 shift cells (4 per day * 7 days = 28)
// Ensure weekly total is in column 30 (1 name + 28 shifts + 1 total)
while (rowData.length < 1 + 28) {
  rowData.push({ value: "", fillColor: "FFFFFFFF" });
}

// ✅ Push weekly total cell
rowData.push({
  value: `${Math.floor(weeklyMinutes / 60)}h ${weeklyMinutes % 60}m`,
  fillColor: "FFEFEFEF"
});



const topRow = sheet.addRow(rowData.map(c => c?.value ?? c));
const totalRow = sheet.addRow([]); 
totalRow.height = 20;

// ✅ Merge & style special shifts right after adding the row




dayKeys.forEach((dayKey, dayIndex) => {
  const baseCol = 2 + dayIndex * 4;
  const shifts = emp.shifts?.[dayKey] || [];

  // Calculate total time
  let totalMins = 0;
  shifts.forEach(shift => {
    if (shift?.start && shift?.end) {
      const [sh, sm] = shift.start.split(":").map(Number);
      const [eh, em] = shift.end.split(":").map(Number);
      totalMins += (eh * 60 + em) - (sh * 60 + sm);
    }
  });
  const total = `${Math.floor(totalMins / 60)}h ${totalMins % 60}m`;

  // Merge all 4 shift cells
  sheet.mergeCells(totalRow.number, baseCol, totalRow.number, baseCol + 3);
  const mergedCell = sheet.getCell(totalRow.number, baseCol);

  mergedCell.value = total;
  mergedCell.font = { name: "Segoe UI", size: 9, bold: true };
  mergedCell.alignment = { horizontal: "center", vertical: "middle" };
  mergedCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFEFEFEF" },
  };
  mergedCell.border = {
    top: { style: "thin", color: { argb: "FF000000" } },
    bottom: { style: "thin", color: { argb: "FF000000" } },
    left: { style: "thin", color: { argb: "FF000000" } },
    right: { style: "thin", color: { argb: "FF000000" } },
  };
});

// ✅ Make sure we only have 28 shift cells (4 per day * 7 days = 28)
while (rowData.length < 1 + 28) {
  rowData.push({ value: "", fillColor: "FFFFFFFF" });
}
if (rowData.length > 1 + 28) {
  console.warn(`⚠️ Too many shift cells for ${emp.name}, trimming extra cells.`);
  rowData.splice(1 + 28);
}


  topRow.height = 50;
  totalRow.height = 20;

  // Apply styling
  topRow.eachCell((cell, idx) => {
    const original = rowData[idx - 1];
    const isShiftCell = idx > 1 && idx <= 1 + 7 * 4;
    const isShiftEnd = isShiftCell && (idx - 2) % 4 === 3;
    const isNameCell = idx === 1;
    const isWeeklyTotal = idx === 1 + 28 + 1;
  
    cell.font = {
      name: "Segoe UI",
      size: isWeeklyTotal ? 11 : (idx === 1 ? 12 : 9),
      bold: isWeeklyTotal || idx === 1,
    };
    cell.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
  
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: isWeeklyTotal
        ? { argb: "FFEFEFEF" }
        : original?.fillColor
          ? { argb: original.fillColor }
          : { argb: bgColor },
    };
  
    cell.border = {
      top:    { style: "thin",   color: { argb: BORDER_LIGHT } },
      bottom: { style: "medium", color: { argb: BORDER_MEDIUM } },
      left:   {
        style: isNameCell || isWeeklyTotal ? "medium" : "thin",
        color: { argb: isNameCell || isWeeklyTotal ? BORDER_MEDIUM : BORDER_LIGHT }
      },
      right:  {
        style: isShiftEnd || isWeeklyTotal || isNameCell ? "medium" : "thin",
        color: { argb: (isShiftEnd || isWeeklyTotal || isNameCell) ? BORDER_MEDIUM : BORDER_LIGHT }
      }
    };

  });

  dayKeys.forEach((_, dayIndex) => {
    const baseCol = 2 + dayIndex * 4;
    const cellVal = topRow.getCell(baseCol).value;
  
    if (cellVal && /^(REPOS|RÉCUP|JOUR FÉRIÉ|CONGÉS)$/i.test(String(cellVal).trim())) {
     // Merge all 4 shift cells into one
      sheet.mergeCells(topRow.number, baseCol, topRow.number, baseCol + 3);
      const mergedCell = topRow.getCell(baseCol);
  
      // Center text nicely
      mergedCell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  
      // Base colors
      let baseColor = "FFFFE066"; // Repos Yellow
      if (cellVal === "Récup") baseColor = "FF87CEFA"; // Light Blue
      if (cellVal === "Jour férié") baseColor = "FFFFB6C1"; // Pink
      if (cellVal === "Congés") baseColor = "FFFFA07A"; // Light Salmon
  
      // Darker border for premium look
      const borderColor = darkenHex(`#${baseColor.replace(/^FF/, "")}`, 20);
  
      // ✨ Glass/gradient style: Base + white pattern overlay
      mergedCell.fill = {
        type: "pattern",
        pattern: "darkTrellis", // This pattern looks like diagonal shading
        fgColor: { argb: baseColor },
        bgColor: { argb: "FFFFFFFF" } // Soft white overlay
      };
  
      // Bold readable font
      mergedCell.font = { bold: true, size: 12, color: { argb: "FF000000" } };
  
      // Border styling
      mergedCell.border = {
        top:    { style: "medium", color: { argb: borderColor } },
        left:   { style: "medium", color: { argb: borderColor } },
        bottom: { style: "medium", color: { argb: borderColor } },
        right:  { style: "medium", color: { argb: borderColor } }
      };
    }
  });
  
  

  totalRow.eachCell((cell, idx) => {
    const original = totalRowData[idx - 1];
    cell.font = { name: "Segoe UI", size: 9, bold: true };
    cell.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: original?.fillColor ? { argb: original.fillColor } : { argb: "FFFFFFFF" },
    };
    const isShiftCell = idx > 1 && idx <= 1 + 7 * 4;
    const isShiftEnd = isShiftCell && (idx - 2) % 4 === 3;
    
    cell.border = {
    top:    { style: "thin",   color: { argb: BORDER_LIGHT } },
    bottom: { style: "medium", color: { argb: BORDER_MEDIUM } },
    left:   { style: "thin",   color: { argb: BORDER_LIGHT } },
    right:  {
      style: isShiftEnd || idx === totalRowData.length ? "medium" : "thin",
      color: { argb: (isShiftEnd || idx === totalRowData.length) ? BORDER_MEDIUM : BORDER_LIGHT }
    }
  };

  });
});




  // 8. Column Width
  sheet.columns.forEach((col, i) => {
    col.width = i === 0 ? 18 : 16;
  });
  

  // 9. Freeze Header Rows (top 6 rows)
  sheet.views = [
    {
      state: "frozen",
      xSplit: 1,                                // freeze column A
      ySplit: shiftLabelRow.number,             // freeze header rows
      topLeftCell: `B${shiftLabelRow.number + 1}`,
      activeCell:  `B${shiftLabelRow.number + 1}`,
    },
  ];

  // 🔸 Stronger separator at the right edge of each day (Evening column)
  for (let d = 0; d < 7; d++) {
    const colIdx = 2 + d * 4 + 3;
    sheet.getColumn(colIdx).eachCell((cell) => {
      const b = cell.border || {};
      cell.border = {
        top:    b.top    || { style: "thin",   color: { argb: BORDER_LIGHT } },
        bottom: b.bottom || { style: "thin",   color: { argb: BORDER_LIGHT } },
        left:   b.left   || { style: "thin",   color: { argb: BORDER_LIGHT } },
        right:  { style: "medium", color: { argb: BORDER_MEDIUM } },
      };
    });
  }
  // Save File
  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buffer]), "MasterPlanner_Weekly_Export.xlsx");
};
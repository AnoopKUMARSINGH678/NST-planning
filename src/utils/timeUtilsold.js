// utils/timeUtils.js

export const MIN_INTRA_DAY_BREAK = 5 * 60;  // 5 hours in minutes
export const MIN_NEXT_DAY_GAP = 11 * 60;    // 11 hours in minutes
export const MIN_ONE_DAY_OFF_GAP = 35 * 60;

export const calculateMinutes = (start, end, offsetStart = 0, offsetEnd = 0) => {
  if (!start || !end) return 0;
  const [startHour, startMin] = start.split(":" ).map(Number);
  const [endHour, endMin] = end.split(":" ).map(Number);
  const s = new Date(2020, 0, 1 + offsetStart, startHour, startMin);
  const e = new Date(2020, 0, 1 + offsetEnd, endHour, endMin);
  return (e - s) / (1000 * 60);
};

export const formatTime = (min) => {
  const hours = Math.floor(min / 60);
  const minutes = min % 60;
  const pad = (n) => n.toString().padStart(2, "0");
  return `${pad(hours)}h ${pad(minutes)}m`;
};

export const formatHourMinute = (timeStr) => {
  if (!timeStr) return "";
  const [h = "00", m = "00"] = timeStr.split(":" );
  return `${h.padStart(2, "0")}:${m.padStart(2, "0")}`;
};

// ✅ Fixed version of isReposDay
export const isReposDay = (day) => {
  const offWords = ["repos", "off"];

  // A day is OFF only if ALL shifts are either:
  // - have no start or end
  // - AND task is empty or matches "off"/"repos"
  return ["morning", "afternoon1", "afternoon2", "evening"].every((shift) => {
    const s = day[shift];
    const task = (s?.task || "").trim().toLowerCase();
    const start = (s?.start || "").trim();
    const end = (s?.end || "").trim();

    const isTaskOff = offWords.includes(task);
    const isTimeMissing = start === "" && end === "";

    return isTimeMissing && (task === "" || isTaskOff);
  });
};

export const countReposDaysBetween = (week, fromIdx, toIdx) => {
  let count = 0;
  for (let i = fromIdx + 1; i < toIdx; i++) {
    if (isReposDay(week[i])) count++;
  }
  return count;
};


// ✅ Newly added exports
export const getBreakBetweenShifts = (endTime, nextStartTime) => {
  return calculateMinutes(endTime, nextStartTime);
};

export const getNextDayGap = (currentDay, nextDay, offset = 0) => {
  const lastShiftEnd =
    currentDay.evening.end ||
    currentDay.afternoon2.end ||
    currentDay.afternoon1.end ||
    currentDay.morning.end;

  const nextShiftStart =
    nextDay.morning.start ||
    nextDay.afternoon1.start ||
    nextDay.afternoon2.start ||
    nextDay.evening.start;

  return calculateMinutes(lastShiftEnd, nextShiftStart, offset, offset + 1);
};

export const getGapBetweenWorkedShifts = (shifts, currentDayIndex) => {
  const currentDay = shifts[currentDayIndex];

  // ❌ If current day is repos/off, skip — we only check gaps *after* working days
  if (isReposDay(currentDay)) return null;

  // ✅ Find next working day
  let nextWorkingDayIndex = null;
  for (let i = currentDayIndex + 1; i < shifts.length; i++) {
    if (!isReposDay(shifts[i])) {
      nextWorkingDayIndex = i;
      break;
    }
  }

  if (nextWorkingDayIndex === null) return null;

  const gapDays = nextWorkingDayIndex - currentDayIndex;

  // ✅ Important fix here: prevent counting "same-day" long breaks
  if (gapDays === 0) return null; // skip same-day gaps — they're not cross-day rest

  // Last shift of current working day
  const lastShiftEnd =
    currentDay.evening.end ||
    currentDay.afternoon2.end ||
    currentDay.afternoon1.end ||
    currentDay.morning.end;

  // First shift of next working day
  const nextShiftStart =
    shifts[nextWorkingDayIndex].morning.start ||
    shifts[nextWorkingDayIndex].afternoon1.start ||
    shifts[nextWorkingDayIndex].afternoon2.start ||
    shifts[nextWorkingDayIndex].evening.start;

  if (!lastShiftEnd || !nextShiftStart) return null;

  // Calculate minutes between days (offset based on gapDays)
  const gapMinutes = calculateMinutes(lastShiftEnd, nextShiftStart, 0, gapDays);

  return {
    gapMinutes,
    gapDays,
    nextWorkingDayIndex,
  };
};



export const isBreakSufficient = (duration) => duration >= MIN_INTRA_DAY_BREAK;
export const isRestSufficient = (duration) => duration >= MIN_NEXT_DAY_GAP;

// ❌ Legacy static week function
export const getCurrentWeekDates = () => {
  const today = new Date();
  const monday = new Date(today);
  const day = monday.getDay();
  const diffToMonday = day === 0 ? -6 : 1 - day; // Sunday case
  monday.setDate(today.getDate() + diffToMonday);

  const weekDates = [];

  for (let i = 0; i < 7; i++) {
    const date = new Date(monday);
    date.setDate(monday.getDate() + i);
    const formatted = date
      .toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
      .replace(/\//g, "/");
    weekDates.push(formatted);
  }

  return weekDates;
};

// ✅ New dynamic week generator based on startDate
export const generateWeekDates = (startDate, days = 7) => {
  const weekDates = [];
  const base = new Date(startDate);

  for (let i = 0; i < days; i++) {
    const date = new Date(base);
    date.setDate(base.getDate() + i);
    const formatted = date
      .toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      })
      .replace(/\//g, "/");
    weekDates.push(formatted);
  }

  return weekDates;
};

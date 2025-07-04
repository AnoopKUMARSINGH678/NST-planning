// utils/dutyUtils.js

export const isOffDay = (day) => {
  return ["morning", "afternoon1", "afternoon2", "evening"].every(
    (s) => day[s].task?.toLowerCase().includes("off") || day[s].task?.toLowerCase().includes("repos")
  );
};

export const hasEarlyMorning = (day) => {
  const shifts = ["morning", "afternoon1", "afternoon2", "evening"];
  return shifts.some((s) => {
    const start = day[s].start;
    if (!start) return false;
    const [h, m] = start.split(":").map(Number);
    return h < 7 || (h === 7 && m === 0);
  });
};

export const getEligibleDutyStaff = (employees, dayIdx, eligibleNames = []) => {
  const nextIdx = (dayIdx + 1) % 7;
  return employees.filter((emp) => {
    if (!eligibleNames.includes(emp.name)) return false;
    const nextDay = emp.week[nextIdx];
    return !isOffDay(nextDay) && !hasEarlyMorning(nextDay);
  });
};



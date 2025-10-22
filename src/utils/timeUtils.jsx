// src/utils/timeUtils.js
export const calculateMinutes = (start, end) => {
  if (!start || !end || /off|repos/i.test(start) || /off|repos/i.test(end)) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const s = new Date(2000, 0, 1, sh, sm);
  const e = new Date(2000, 0, 1, eh, em);
  const diff = (e - s) / 60000;
  return diff > 0 ? diff : 0;
};

export const formatMinutesToHM = (minutes) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
};

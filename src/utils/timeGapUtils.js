// src/utils/timeGapUtils.js
export const MIN_INTRA_DAY_BREAK = 5 * 60;
export const MIN_NEXT_DAY_GAP = 11 * 60;
export const MIN_ONE_DAY_OFF_GAP = 35 * 60;

const toMinutes = (time) => {
  if (!time) return null;
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

export const formatTime = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}h ${m}m`;
};

export const calculateSameDayGaps = (dayShifts) => {
  const gaps = [];
  const sorted = [...dayShifts].filter(s => s.start && s.end)
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const gap = toMinutes(curr.start) - toMinutes(prev.end);
    gaps.push({
      type: "intra-day",
      from: prev.end,
      to: curr.start,
      duration: gap,
      ok: gap >= MIN_INTRA_DAY_BREAK
    });
  }

  return gaps;
};

export const calculateNextDayGap = (currentShifts, nextShifts) => {
  const curr = [...currentShifts].filter(s => s.end).sort((a, b) => toMinutes(b.end) - toMinutes(a.end))[0];
  const next = [...nextShifts].filter(s => s.start).sort((a, b) => toMinutes(a.start) - toMinutes(b.start))[0];

  if (!curr || !next) return null;

  const gap = toMinutes(next.start) + 1440 - toMinutes(curr.end);
  return {
    type: "inter-day",
    from: curr.end,
    to: next.start,
    duration: gap,
    ok: gap >= MIN_NEXT_DAY_GAP
  };
};

export const calculateGapAcrossOffDays = (shiftsByDay, days, currentIndex) => {
  const currDay = days[currentIndex];
  const currShifts = shiftsByDay[currDay] || [];

  // Skip if no shift on current day
  if (currShifts.length === 0) return null;

  const lastShift = [...currShifts]
    .filter(s => s.end)
    .sort((a, b) => toMinutes(b.end) - toMinutes(a.end))[0];

  if (!lastShift) return null;

  for (let i = currentIndex + 1; i < days.length; i++) {
    const nextDay = days[i];
    const nextShifts = shiftsByDay[nextDay] || [];

    const gapDays = i - currentIndex; // ✅ Declare here

    const hasShiftsBetween = days
      .slice(currentIndex + 1, i)
      .some(d => (shiftsByDay[d] || []).length > 0);

    if (nextShifts.length > 0 && !hasShiftsBetween && gapDays >= 2) {
      const firstNextShift = [...nextShifts]
        .filter(s => s.start)
        .sort((a, b) => toMinutes(a.start) - toMinutes(b.start))[0];

      const gap = toMinutes(firstNextShift.start) + 1440 * gapDays - toMinutes(lastShift.end);

      return {
        type: "off-gap",
        fromDay: currDay,
        toDay: nextDay,
        duration: gap,
        daysBetween: gapDays,
        ok: gap >= MIN_ONE_DAY_OFF_GAP
      };
    }
  }

  return null;
};
import dayjs from "dayjs";

const KEY = "aiMemory_v1";

// { buckets: { paxBucket: { Dinner: avg, CO: avg, Tour: avg } } }
function readMem() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{"buckets":{}}'); }
  catch { return { buckets: {} }; }
}
function writeMem(mem) { localStorage.setItem(KEY, JSON.stringify(mem)); }

// bucket pax: 0-25, 26-50, 51-75, ...
function paxBucket(pax) {
  const p = Number(pax || 0);
  const band = Math.ceil(p / 25) * 25; // 25-wide buckets
  return `${band-24}-${band}`;
}

// Train from the current week’s *final* schedule + accommodation
export function trainFromWeek(employees, accommodationData, startDateISO) {
  const mem = readMem();
  const weekStart = dayjs(startDateISO);
  const days = [...Array(7)].map((_, i) => weekStart.add(i, "day"));

  // count assigned tasks per day
  const dayTaskCounts = {};
  days.forEach(d => {
    const key = d.format("ddd");
    const counts = { Dinner:0, CO:0, Tour:0 };
    employees.forEach(e => {
      (e.shifts?.[key] || []).forEach(s => {
        const t = (s.task || "").toLowerCase();
        if (t === "dinner" || t.startsWith("dinner")) counts.Dinner += 1;
        else if (t === "co") counts.CO += 1;
        else if (t === "tour") counts.Tour += 1;
      });
    });
    dayTaskCounts[key] = counts;
  });

  // for each booking day, update bucket averages
  accommodationData?.forEach(b => {
    (b.bookings || []).forEach(book => {
      const start = dayjs(book.startDate), end = dayjs(book.endDate);
      const pax = Number(book.pax || book.number || 0);
      const bucket = paxBucket(pax);
      if (!mem.buckets[bucket]) mem.buckets[bucket] = { Dinner:0, CO:0, Tour:0, n:0 };

      days.forEach(d => {
        if (d.isBefore(start, "day") || d.isAfter(end, "day")) return;
        const key = d.format("ddd");
        const dayCounts = dayTaskCounts[key] || { Dinner:0, CO:0, Tour:0 };

        // simple running average by count of training examples
        const rec = mem.buckets[bucket];
        const n1 = rec.n + 1;
        rec.Dinner = (rec.Dinner * rec.n + dayCounts.Dinner) / n1;
        rec.CO     = (rec.CO     * rec.n + dayCounts.CO)     / n1;
        rec.Tour   = (rec.Tour   * rec.n + dayCounts.Tour)   / n1;
        rec.n = n1;
      });
    });
  });

  writeMem(mem);
  return mem;
}

// Use memory to adjust naive demand (optional)
export function adjustDemandWithMemory(baseDemand, accommodationData) {
  const mem = readMem();
  const copy = JSON.parse(JSON.stringify(baseDemand));

  // Aggregate avg multipliers per day by pax buckets present that day
  // (super simple: just add +round(avg) for each bucket appearing that day)
  Object.keys(copy).forEach(dayName => {
    let delta = { Dinner:0, CO:0, Tour:0 };
    accommodationData?.forEach(b => {
      (b.bookings || []).forEach(book => {
        const p = Number(book.pax || book.number || 0);
        const bucket = paxBucket(p);
        const rec = mem.buckets[bucket];
        if (rec) {
          delta.Dinner += Math.round(rec.Dinner || 0);
          delta.CO     += Math.round(rec.CO || 0);
          delta.Tour   += Math.round(rec.Tour || 0);
        }
      });
    });
    copy[dayName].Dinner += delta.Dinner;
    copy[dayName].CO     += delta.CO;
    copy[dayName].Tour   += delta.Tour;
  });

  return copy;
}

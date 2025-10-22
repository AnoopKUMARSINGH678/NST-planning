// src/ai/aiFairness.js

// Single storage key for all fairness + shadow memory
const KEY = "aiFairness_v1";

/**
 * Default, safe structure for everything we persist.
 * Keeping this here means we can always deep-merge
 * with whatever is in localStorage without crashing.
 */
const DEFAULT_MEM = {
  taskCounts: {},            // { [empId]: { Dinner: n, Tour: n, ... } }
  buildingCounts: {},        // { [empId]: { BuildingA: n, ... } }
  consecutiveSameTask: {},   // (reserved for future use)
  weeklyHours: {},           // { [empId]: totalMinutes }
  rotationStart: {},         // { "Building|Task": index }
  shadowRules: {
    paxBuckets: {},          // { [paxBucket]: { CO, Dinner, Tour, n } }
    defaultShadowWeeks: 2
  },
  updatedAt: null
};

/** Merge whatever is in storage with our defaults (non-destructively). */
function deepMergeDefaults(obj) {
  const out = { ...DEFAULT_MEM, ...(obj || {}) };

  // Ensure nested objects exist even if missing or corrupted
  out.taskCounts ||= {};
  out.buildingCounts ||= {};
  out.consecutiveSameTask ||= {};
  out.weeklyHours ||= {};
  out.rotationStart ||= {};
  out.shadowRules ||= { paxBuckets: {}, defaultShadowWeeks: 2 };
  out.shadowRules.paxBuckets ||= {};
  if (typeof out.shadowRules.defaultShadowWeeks !== "number") {
    out.shadowRules.defaultShadowWeeks = 2;
  }

  return out;
}

/** Safe read from localStorage, always returning a complete structure. */
function readFairness() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return deepMergeDefaults(parsed);
  } catch {
    // If JSON is corrupted or unavailable, fall back to defaults
    return { ...DEFAULT_MEM };
  }
}

/** Safe write back to localStorage (also normalizes shape before persisting). */
function writeFairness(mem) {
  localStorage.setItem(KEY, JSON.stringify(deepMergeDefaults(mem)));
}

/**
 * Train fairness + shadow rules from a finished week.
 * `plannerHistory` rows should look like:
 *   { empId, task, building, shadow, hours, paxBucket }
 * Shadow rows train shadow proportions by pax bucket and DO NOT affect tallies.
 */
export function trainFairnessFromWeek(plannerHistory = [], employees = []) {
  const mem = readFairness();

  const taskCounts = {};
  const buildingCounts = {};
  const weeklyHours = {};

  for (const row of plannerHistory) {
    const {
      empId,
      task = "",
      building = "",
      shadow = false,
      hours = 0,
      paxBucket = "default"
    } = row || {};

    if (shadow) {
      // Update shadow proportions per pax bucket (running average)
      mem.shadowRules.paxBuckets[paxBucket] =
        mem.shadowRules.paxBuckets[paxBucket] || { CO: 0, Dinner: 0, Tour: 0, n: 0 };

      const rec = mem.shadowRules.paxBuckets[paxBucket];
      const tKey = task.startsWith("Dinner") ? "Dinner" : task; // normalize Dinner + Activity → Dinner
      const n1 = rec.n + 1;
      rec[tKey] = (rec[tKey] * rec.n + 1) / n1; // proportion of days shadowed
      rec.n = n1;
      continue;
    }

    // Count tasks
    if (empId) {
      taskCounts[empId] = taskCounts[empId] || {};
      taskCounts[empId][task] = (taskCounts[empId][task] || 0) + 1;

      buildingCounts[empId] = buildingCounts[empId] || {};
      buildingCounts[empId][building] = (buildingCounts[empId][building] || 0) + 1;

      weeklyHours[empId] = (weeklyHours[empId] || 0) + (hours || 0);
    }
  }

  mem.taskCounts = taskCounts;
  mem.buildingCounts = buildingCounts;
  mem.weeklyHours = weeklyHours;
  mem.updatedAt = new Date().toISOString();

  writeFairness(mem);
  return mem;
}

/**
 * Decrement shadow weeks for new staff at the end of the week.
 * Mutates the provided `employees` array in place.
 */
export function updateShadowPeriods(employees = []) {
  employees.forEach(emp => {
    if (emp?.isNew && typeof emp.shadowWeeksLeft === "number" && emp.shadowWeeksLeft > 0) {
      emp.shadowWeeksLeft -= 1;
      if (emp.shadowWeeksLeft <= 0) emp.isNew = false;
    }
  });
}

/**
 * Build a rotation order (simple round-robin) for a building + task, skipping
 * employees who are still in shadow period.
 *
 * @param {Array} employees  full staff list
 * @param {String} building  e.g. "Gareyne"
 * @param {String} task      e.g. "Tour" | "Dinner" | "Breakfast" | "CO"
 * @returns {Array}          ordered eligible employees (may be empty)
 */
export function buildRotationOrder(employees = [], building = "", task = "") {
  const mem = readFairness();

  // Eligible: not new OR finished shadow
  const eligible = (employees || []).filter(
    e => !e?.isNew || (typeof e?.shadowWeeksLeft === "number" && e.shadowWeeksLeft <= 0)
  );

  // Nothing to rotate – return safely
  if (!eligible.length) return [];

  const key = `${building}|${task}`;

  mem.rotationStart ||= {};
  const startIdx = Number.isInteger(mem.rotationStart[key]) ? mem.rotationStart[key] : 0;

  // Produce order (start at pointer, then wrap)
  const ordered = [...eligible.slice(startIdx), ...eligible.slice(0, startIdx)];

  // Advance pointer for next time (wrap to length)
  mem.rotationStart[key] = (startIdx + 1) % eligible.length;

  writeFairness(mem);
  return ordered;
}

/** Optional helper for dev: wipe memory (use carefully). */
export function __resetFairnessMemory() {
  writeFairness({ ...DEFAULT_MEM, updatedAt: new Date().toISOString() });
}

/** Optional: read-only getter (useful for debugging UIs). */
export function getFairnessSnapshot() {
  return readFairness();
}

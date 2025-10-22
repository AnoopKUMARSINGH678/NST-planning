import React, { useEffect, useMemo, useState } from "react";
import {
  AppBar, Toolbar, IconButton, Typography, Button as MUIButton,
  Dialog, DialogContent, TextField, Grid, MenuItem,
  Divider, Box, Chip, Stack, Tooltip
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import dayjs from "dayjs";

/* ---------- constants ---------- */
const buildingList = ["Manoir", "Auberge", "Gareyne", "Caserne A", "Caserne B"];
const buildingColorMap = {
  Manoir: "#fde68a",
  Auberge: "#dbeafe",
  Gareyne: "#d9f99d",
  "Caserne A": "#ffedd5",
  "Caserne B": "#ffedd5",
};

/* ---------- helpers ---------- */
const fmt = (d) => dayjs(d).format("YYYY-MM-DD");

const betweenDates = (start, end) => {
  const out = [];
  let cur = dayjs(start).startOf("day");
  const last = dayjs(end).startOf("day");
  while (cur.isSameOrBefore(last, "day")) {
    out.push(fmt(cur));
    cur = cur.add(1, "day");
  }
  return out;
};

const mapToArray = (obj) =>
  Object.entries(obj || {}).map(([date, v]) => ({
    date,
    start: v?.start || "",
    end: v?.end || "",
  }));

function makeFormFrom(initial, defaultStartDate) {
  const startIso = initial?.startDate || (defaultStartDate || dayjs().format("YYYY-MM-DD"));
  const endIso =
    initial?.endDate || dayjs(defaultStartDate || undefined).add(1, "day").format("YYYY-MM-DD");

  return {
    building: initial?.building || "Auberge",
    school: initial?.school || "",
    number: initial?.number || "",
    pax: initial?.pax || "",
    startDate: startIso,
    endDate: endIso,
    color: initial?.color || buildingColorMap[initial?.building || "Auberge"],

    // single-range fallbacks
    arrivalTime: initial?.arrivalTime || "",
    departureTime: initial?.departureTime || "",
    breakfastTime: initial?.breakfastTime || "",
    dinnerTime: initial?.dinnerTime || "",

    // per-day arrays: prefer arrays; convert maps if present
    dailyBreakfast:
      initial?.dailyBreakfast?.length
        ? initial.dailyBreakfast
        : mapToArray(initial?.breakfastTimes),
    dailyDinner:
      initial?.dailyDinner?.length
        ? initial.dailyDinner
        : mapToArray(initial?.dinnerTimes),

    activityTimes: initial?.activityTimes || [],
    notes: initial?.notes || ""
  };
}

function ColorSwatches({ value, onChange }) {
  return (
    <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
      {Object.entries(buildingColorMap).map(([label, color]) => {
        const selected = color.toLowerCase() === String(value || "").toLowerCase();
        return (
          <Box
            key={label}
            onClick={() => onChange(color)}
            title={label}
            sx={{
              width: 36,
              height: 28,
              borderRadius: 1.5,
              bgcolor: color,
              border: selected ? "2px solid #111" : "1px solid rgba(0,0,0,0.2)",
              cursor: "pointer",
              boxShadow: selected ? 2 : 0,
              transition: "all .15s ease"
            }}
          />
        );
      })}
    </Box>
  );
}

const isValidRange = (s) => {
  if (!s) return true; // allow empty
  const m = s.match(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/);
  return !!m;
};

/* ---------- component ---------- */
export default function AddGroupDialog({
  open,
  onClose,
  onSave,
  defaultStartDate,
  initial
}) {
  // ✅ Proper initialization
  const [form, setForm] = useState(() => makeFormFrom(initial, defaultStartDate));

  // When opening or changing "initial", reset form
  useEffect(() => {
    if (open) setForm(makeFormFrom(initial, defaultStartDate));
  }, [initial, open, defaultStartDate]);

  // Keep color in sync with building
  useEffect(() => {
    if (!initial?.color && form.building) {
      setForm((f) => ({ ...f, color: buildingColorMap[form.building] || f.color }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.building]);

  const stayDates = useMemo(
    () => betweenDates(form.startDate, form.endDate),
    [form.startDate, form.endDate]
  );

  // ✅ Moved inside so it can use setForm
  const ensureDaily = (kind, date) => {
    setForm(f => {
      if (kind === "breakfast") {
        if (!(f.dailyBreakfast || []).some(r => r.date === date)) {
          return { ...f, dailyBreakfast: [...(f.dailyBreakfast || []), { date, start: "", end: "" }] };
        }
      } else {
        if (!(f.dailyDinner || []).some(r => r.date === date)) {
          return { ...f, dailyDinner: [...(f.dailyDinner || []), { date, start: "", end: "" }] };
        }
      }
      return f;
    });
  };

  const fillActivitiesForStay = () => {
    const existing = new Set(form.activityTimes.map((a) => a.date));
    const toAdd = stayDates
      .filter((d) => !existing.has(d))
      .map((d) => ({ date: d, start: "", end: "", label: "" }));
    if (!toAdd.length) return;
    setForm((f) => ({ ...f, activityTimes: [...f.activityTimes, ...toAdd] }));
  };

  const setActivityField = (idx, key, val) => {
    setForm((f) => {
      const next = [...f.activityTimes];
      next[idx] = { ...next[idx], [key]: val };
      return { ...f, activityTimes: next };
    });
  };

  const fillDailyMealsForStay = () => {
    const dates = stayDates;
    const haveB = new Set((form.dailyBreakfast || []).map(r => r.date));
    const haveD = new Set((form.dailyDinner || []).map(r => r.date));
    const addB = dates.filter(d => !haveB.has(d)).map(d => ({ date: d, start: "", end: "" }));
    const addD = dates.filter(d => !haveD.has(d)).map(d => ({ date: d, start: "", end: "" }));
    if (addB.length || addD.length) {
      setForm(f => ({
        ...f,
        dailyBreakfast: [...(f.dailyBreakfast || []), ...addB],
        dailyDinner: [...(f.dailyDinner || []), ...addD],
      }));
    }
  };

  const setDailyMeal = (kind, idx, key, val) => {
    setForm(f => {
      const arr = kind === "breakfast" ? [...(f.dailyBreakfast || [])] : [...(f.dailyDinner || [])];
      arr[idx] = { ...arr[idx], [key]: val };
      return kind === "breakfast" ? { ...f, dailyBreakfast: arr } : { ...f, dailyDinner: arr };
    });
  };

  const removeDailyMeal = (kind, idx) => {
    setForm(f => {
      const arr = kind === "breakfast" ? [...(f.dailyBreakfast || [])] : [...(f.dailyDinner || [])];
      arr.splice(idx, 1);
      return kind === "breakfast" ? { ...f, dailyBreakfast: arr } : { ...f, dailyDinner: arr };
    });
  };

  const removeActivityRow = (idx) => {
    setForm((f) => {
      const next = [...f.activityTimes];
      next.splice(idx, 1);
      return { ...f, activityTimes: next };
    });
  };

  const save = () => {
    if (!form.school.trim()) {
      alert("Please enter a school name");
      return;
    }
    if (dayjs(form.endDate).isBefore(form.startDate, "day")) {
      alert("End date must be on/after start date");
      return;
    }
    for (const k of ["arrivalTime", "departureTime", "breakfastTime", "dinnerTime"]) {
      if (!isValidRange(form[k])) {
        alert(`${k.replace("Time", "")} must be HH:MM-HH:MM (e.g. 19:00-20:30)`);
        return;
      }
    }

    // Convert per-day arrays to maps keyed by ISO date
    const breakfastTimes = {};
    (form.dailyBreakfast || [])
      .filter(r => r.date && r.start && r.end)
      .forEach(r => { breakfastTimes[r.date] = { start: r.start, end: r.end }; });

    const dinnerTimes = {};
    (form.dailyDinner || [])
      .filter(r => r.date && r.start && r.end)
      .forEach(r => { dinnerTimes[r.date] = { start: r.start, end: r.end }; });

    onSave({
      ...form,
      pax: String(form.pax || "").trim(),
      number: String(form.number || "").trim(),
      breakfastTimes,
      dinnerTimes,
    });
  };

  return (
    <Dialog open={open} onClose={onClose} fullScreen>
      <AppBar elevation={0} color="default" sx={{ borderBottom: 1, borderColor: "divider" }}>
        <Toolbar variant="dense">
          <IconButton edge="start" onClick={onClose} aria-label="close">
            <CloseIcon fontSize="small" />
          </IconButton>
          <Typography variant="subtitle1" sx={{ flex: 1 }}>
            {initial ? "Edit Booking" : "Add Booking"}
          </Typography>
          <MUIButton onClick={save} variant="contained" size="small">
            Save
          </MUIButton>
        </Toolbar>
      </AppBar>

      {/* Spacer to prevent header overlap */}
      <Toolbar variant="dense" />

      <DialogContent dividers sx={{ pt: 2 }}>
        {/* Core details */}
        <Typography variant="overline" color="text.secondary">Group</Typography>
        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid item xs={12} md={4}>
            <TextField
              label="School / Group"
              value={form.school}
              onChange={(e) => setForm({ ...form, school: e.target.value })}
              fullWidth
              autoFocus
              size="small"
            />
          </Grid>
          <Grid item xs={6} md={2}>
            <TextField
              label="Booking #"
              value={form.number}
              onChange={(e) => setForm({ ...form, number: e.target.value })}
              fullWidth
              size="small"
            />
          </Grid>
          <Grid item xs={6} md={2}>
            <TextField
              label="Pax"
              type="number"
              value={form.pax}
              onChange={(e) => setForm({ ...form, pax: e.target.value })}
              fullWidth
              size="small"
            />
          </Grid>
          <Grid item xs={12} md={4}>
            <TextField
              select
              label="Building"
              value={form.building}
              onChange={(e) =>
                setForm({
                  ...form,
                  building: e.target.value,
                  color: buildingColorMap[e.target.value] || form.color
                })
              }
              fullWidth
              size="small"
            >
              {buildingList.map((b) => (
                <MenuItem key={b} value={b}>{b}</MenuItem>
              ))}
            </TextField>
          </Grid>
        </Grid>

        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid item xs={6} md={3}>
            <TextField
              label="Start date"
              type="date"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              fullWidth
              InputLabelProps={{ shrink: true }}
              size="small"
            />
          </Grid>
          <Grid item xs={6} md={3}>
            <TextField
              label="End date"
              type="date"
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              fullWidth
              InputLabelProps={{ shrink: true }}
              size="small"
            />
          </Grid>
          <Grid item xs={12} md={6}>
            <Typography variant="body2" sx={{ mb: 0.5, color: "text.secondary" }}>
              Color
            </Typography>
            <ColorSwatches
              value={form.color}
              onChange={(val) => setForm({ ...form, color: val })}
            />
          </Grid>
        </Grid>

        <Divider sx={{ my: 2 }} />

        {/* Time ranges */}
        <Typography variant="overline" color="text.secondary">Times (ranges)</Typography>
        <Grid container spacing={2} sx={{ mb: 2 }}>
          {[
            { label: "Arrival", key: "arrivalTime", placeholder: "16:00-18:00" },
            { label: "Departure", key: "departureTime", placeholder: "07:00-09:00" },
            { label: "Breakfast", key: "breakfastTime", placeholder: "07:15-08:45" },
            { label: "Dinner", key: "dinnerTime", placeholder: "19:00-20:30" },
          ].map(({ label, key, placeholder }) => (
            <Grid item xs={12} sm={6} md={3} key={key}>
              <TextField
                label={`${label} (e.g. ${placeholder})`}
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                fullWidth
                placeholder={placeholder}
                size="small"
              />
            </Grid>
          ))}
        </Grid>

        <Divider sx={{ my: 2 }} />

        <Typography variant="overline" color="text.secondary">Daily meal times (per-day)</Typography>

        <Box display="flex" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
          <Stack direction="row" spacing={1}>
            <Tooltip title="Create Breakfast & Dinner rows for every day between start/end">
              <MUIButton size="small" variant="outlined" onClick={fillDailyMealsForStay}>
                Auto-add days
              </MUIButton>
            </Tooltip>
          </Stack>
          <Stack direction="row" spacing={1}>
            <MUIButton size="small" onClick={() => setForm(f => ({ ...f, dailyBreakfast: [...(f.dailyBreakfast || []), { date: fmt(form.startDate), start: "", end: "" }] }))}>
              + Breakfast Row
            </MUIButton>
            <MUIButton size="small" onClick={() => setForm(f => ({ ...f, dailyDinner: [...(f.dailyDinner || []), { date: fmt(form.startDate), start: "", end: "" }] }))}>
              + Dinner Row
            </MUIButton>
          </Stack>
        </Box>

        {/* Stacked per-day UI */}
        <Stack spacing={1.5} sx={{ mb: 2 }}>
          {[...new Set([...(form.dailyBreakfast || []).map(r => r.date), ...(form.dailyDinner || []).map(r => r.date)])]
            .filter(Boolean)
            .sort()
            .map(date => {
              const bIdx = (form.dailyBreakfast || []).findIndex(r => r.date === date);
              const dIdx = (form.dailyDinner || []).findIndex(r => r.date === date);
              const b = bIdx >= 0 ? form.dailyBreakfast[bIdx] : null;
              const d = dIdx >= 0 ? form.dailyDinner[dIdx] : null;

              return (
                <Box
                  key={date}
                  sx={{
                    border: "1px solid",
                    borderColor: "divider",
                    borderRadius: 1.5,
                    p: 1.25,
                    bgcolor: "background.paper"
                  }}
                >
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    {dayjs(date).format("ddd, DD MMM YYYY")}
                  </Typography>

                  {/* Breakfast block */}
                  {b ? (
                    <Box sx={{ mb: 1 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5 }}>
                        Breakfast
                      </Typography>
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                        <TextField
                          type="date"
                          label="Date"
                          value={b.date}
                          onChange={(e) => bIdx >= 0 && setDailyMeal("breakfast", bIdx, "date", e.target.value)}
                          InputLabelProps={{ shrink: true }}
                          size="small"
                          sx={{ width: { xs: "100%", sm: 180 } }}
                        />
                        <TextField
                          label="Start"
                          placeholder="07:15"
                          value={b.start || ""}
                          onChange={(e) => setDailyMeal("breakfast", bIdx, "start", e.target.value)}
                          size="small"
                        />
                        <TextField
                          label="End"
                          placeholder="08:45"
                          value={b.end || ""}
                          onChange={(e) => setDailyMeal("breakfast", bIdx, "end", e.target.value)}
                          size="small"
                        />
                        <MUIButton
                          color="error"
                          size="small"
                          onClick={() => removeDailyMeal("breakfast", bIdx)}
                          sx={{ alignSelf: { xs: "stretch", sm: "center" } }}
                        >
                          Delete
                        </MUIButton>
                      </Stack>
                    </Box>
                  ) : (
                    <MUIButton
                      size="small"
                      onClick={() => ensureDaily("breakfast", date)}
                      sx={{ mb: 1 }}
                    >
                      + Add Breakfast for this day
                    </MUIButton>
                  )}

                  {/* Dinner block */}
                  {d ? (
                    <Box>
                      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5 }}>
                        Dinner
                      </Typography>
                      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
                        <TextField
                          type="date"
                          label="Date"
                          value={d.date}
                          onChange={(e) => dIdx >= 0 && setDailyMeal("dinner", dIdx, "date", e.target.value)}
                          InputLabelProps={{ shrink: true }}
                          size="small"
                          sx={{ width: { xs: "100%", sm: 180 } }}
                        />
                        <TextField
                          label="Start"
                          placeholder="19:00"
                          value={d.start || ""}
                          onChange={(e) => setDailyMeal("dinner", dIdx, "start", e.target.value)}
                          size="small"
                        />
                        <TextField
                          label="End"
                          placeholder="20:30"
                          value={d.end || ""}
                          onChange={(e) => setDailyMeal("dinner", dIdx, "end", e.target.value)}
                          size="small"
                        />
                        <MUIButton
                          color="error"
                          size="small"
                          onClick={() => removeDailyMeal("dinner", dIdx)}
                          sx={{ alignSelf: { xs: "stretch", sm: "center" } }}
                        >
                          Delete
                        </MUIButton>
                      </Stack>
                    </Box>
                  ) : (
                    <MUIButton size="small" onClick={() => ensureDaily("dinner", date)}>
                      + Add Dinner for this day
                    </MUIButton>
                  )}
                </Box>
              );
            })}
        </Stack>

        {/* Activities */}
        <Box display="flex" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
          <Typography variant="overline" color="text.secondary">Activities (per day)</Typography>
          <Stack direction="row" spacing={1}>
            <Tooltip title="Add rows for every day between start/end">
              <MUIButton size="small" variant="outlined" onClick={fillActivitiesForStay}>
                Auto-add days
              </MUIButton>
            </Tooltip>
            <Tooltip title="Add one empty activity row">
              <MUIButton
                size="small"
                onClick={() =>
                  setForm(f => ({
                    ...f,
                    activityTimes: [
                      ...f.activityTimes,
                      { date: fmt(form.startDate), start: "", end: "", label: "" }
                    ]
                  }))
                }
              >
                + Row
              </MUIButton>
            </Tooltip>
          </Stack>
        </Box>

        <Stack spacing={2}>
          {form.activityTimes
            .sort((a, b) => a.date.localeCompare(b.date))
            .map((row, idx) => (
              <Box
                key={`${row.date}-${idx}`}
                sx={{
                  border: "1px solid #ddd",
                  borderRadius: 1,
                  p: 2,
                  backgroundColor: "#fafafa"
                }}
              >
                <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                  <TextField
                    type="date"
                    label="Date"
                    value={row.date}
                    onChange={(e) => setActivityField(idx, "date", e.target.value)}
                    fullWidth
                    InputLabelProps={{ shrink: true }}
                    size="small"
                  />
                  <TextField
                    label="Start"
                    placeholder="09:30"
                    value={row.start || ""}
                    onChange={(e) => setActivityField(idx, "start", e.target.value)}
                    fullWidth
                    size="small"
                  />
                  <TextField
                    label="End"
                    placeholder="12:00"
                    value={row.end || ""}
                    onChange={(e) => setActivityField(idx, "end", e.target.value)}
                    fullWidth
                    size="small"
                  />
                  <TextField
                    label="Label (optional)"
                    placeholder="Tour / Archery / Campfire…"
                    value={row.label || ""}
                    onChange={(e) => setActivityField(idx, "label", e.target.value)}
                    fullWidth
                    size="small"
                  />
                  <MUIButton
                    color="error"
                    size="small"
                    onClick={() => removeActivityRow(idx)}
                  >
                    Delete
                  </MUIButton>
                </Stack>
              </Box>
            ))}
        </Stack>

        <Divider sx={{ my: 2 }} />

        {/* Notes */}
        <Typography variant="overline" color="text.secondary">Notes</Typography>
        <TextField
          placeholder="Dietary info, transport, special requests…"
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
          fullWidth
          multiline
          minRows={3}
          sx={{ mb: 4 }}
        />

        {/* Quick chips */}
        <Stack direction="row" spacing={1}>
          <Chip label="Set Breakfast 07:15-08:45" onClick={() => setForm(f => ({ ...f, breakfastTime: "07:15-08:45" }))} />
          <Chip label="Set Dinner 19:00-20:30" onClick={() => setForm(f => ({ ...f, dinnerTime: "19:00-20:30" }))} />
          <Chip label="Fill activities for all days" onClick={fillActivitiesForStay} />
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

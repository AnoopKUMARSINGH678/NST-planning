// Updated MUI-based WeeklyPlanner component with draggable, editable shifts
// Includes Time, Task, and custom entry popover

import React, { useState, useRef, useEffect } from "react";
import { DndContext, useDraggable, useDroppable } from "@dnd-kit/core";
import {
  Box,
  Paper,
  TextField,
  Select,
  MenuItem,
  Typography,
  Button,
} from "@mui/material";
import { calculateMinutes, formatMinutesToHM } from "../utils/timeUtils";
import { timeOptions } from "../utils/timeOptions";

const MONTHLY_LIMIT_MINUTES = 151.67 * 60; // ~9100 minutes

const weekDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const shiftNames = ["Morning", "Afternoon1", "Afternoon2", "Evening"];

const initialShifts = weekDays.map(() =>
  shiftNames.map(() => [
    { start: "", end: "", task: "" },
    { start: "", end: "", task: "" },
  ])
);

const defaultEmployees = [
  { name: "Anoop", type: "permanent", shifts: JSON.parse(JSON.stringify(initialShifts)) },
  { name: "Sophie", type: "temporary", shifts: JSON.parse(JSON.stringify(initialShifts)) },
];

const taskColors = {
  Kitchen: "#FFD6D6",
  Cleaning: "#D6F5D6",
  Office: "#D6E0FF",
  Transport: "#FFF5CC",
  "": "#e0e0e0",
};

const ShiftCell = ({ empIdx, dayIdx, shiftIdx, shift, onChange }) => {
  const id = `emp-${empIdx}-day-${dayIdx}-shift-${shiftIdx}`;
  const [openIndex, setOpenIndex] = useState(null);
  const popoverRefs = [useRef(), useRef()];
  const [customTimes, setCustomTimes] = useState([{ start: "", end: "" }, { start: "", end: "" }]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!popoverRefs.some(ref => ref.current && ref.current.contains(e.target))) {
        setOpenIndex(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const { setNodeRef: dragRef, listeners, attributes } = useDraggable({
    id,
    data: { empIdx, dayIdx, shiftIdx, shift },
  });

  const { setNodeRef: dropRef, isOver } = useDroppable({ id });

  return (
    <td
      ref={dropRef}
      className={`relative border min-w-[60px] align-top text-center p-1 ${isOver ? "bg-green-100" : ""}`}
    >
      <Box ref={dragRef} {...listeners} {...attributes}>
        {shift.map((row, rowIdx) => (
          <Box key={rowIdx} sx={{ mb: 0.5 }}>
            <Paper
              elevation={1}
              sx={{
                bgcolor: taskColors[row.task] || "#e0e0e0",
                p: 1,
                cursor: "pointer",
                textAlign: "center",
              }}
              onClick={() => setOpenIndex(prev => (prev === rowIdx ? null : rowIdx))}
            >
              <Typography fontSize={11} fontWeight="bold">
                {row.start === "OFF" ? "OFF" : row.start && row.end ? `${row.start} – ${row.end}` : "—"}
              </Typography>
              <Typography fontSize={10} fontStyle="italic" color="text.secondary">
                {row.task || "No Task"}
              </Typography>
            </Paper>

            {openIndex === rowIdx && (
              <Paper
                ref={popoverRefs[rowIdx]}
                elevation={4}
                sx={{
                  position: "absolute",
                  zIndex: 10,
                  top: "100%",
                  left: "50%",
                  transform: "translateX(-50%)",
                  mt: 1,
                  p: 1,
                  width: 180,
                }}
              >
                {timeOptions.map((opt, i) => (
                  <Box
                    key={i}
                    onClick={() => {
                      onChange(empIdx, dayIdx, shiftIdx, rowIdx, "start", opt.start);
                      onChange(empIdx, dayIdx, shiftIdx, rowIdx, "end", opt.end);
                      onChange(empIdx, dayIdx, shiftIdx, rowIdx, "task", opt.task || "");
                      setOpenIndex(null);
                    }}
                    sx={{
                      fontSize: 11,
                      py: 0.5,
                      px: 1,
                      cursor: "pointer",
                      '&:hover': { backgroundColor: '#e3f2fd' },
                    }}
                  >
                    {opt.label}
                  </Box>
                ))}

                <Box mt={1} borderTop={1} pt={1}>
                  <Typography fontSize={11} mb={0.5} color="text.secondary">
                    Custom Time
                  </Typography>
                  <Box display="flex" gap={1}>
                    <TextField
                      type="time"
                      size="small"
                      value={customTimes[rowIdx]?.start || ""}
                      onChange={(e) => {
                        const copy = [...customTimes];
                        copy[rowIdx].start = e.target.value;
                        setCustomTimes(copy);
                      }}
                      sx={{ width: "50%" }}
                      inputProps={{ style: { fontSize: 11 } }}
                    />
                    <TextField
                      type="time"
                      size="small"
                      value={customTimes[rowIdx]?.end || ""}
                      onChange={(e) => {
                        const copy = [...customTimes];
                        copy[rowIdx].end = e.target.value;
                        setCustomTimes(copy);
                      }}
                      sx={{ width: "50%" }}
                      inputProps={{ style: { fontSize: 11 } }}
                    />
                  </Box>
                  <TextField
                    fullWidth
                    size="small"
                    placeholder="Task (optional)"
                    value={row.task || ""}
                    onChange={(e) => onChange(empIdx, dayIdx, shiftIdx, rowIdx, "task", e.target.value)}
                    sx={{ mt: 1 }}
                    inputProps={{ style: { fontSize: 11 } }}
                  />
                  <Button
                    fullWidth
                    size="small"
                    variant="contained"
                    sx={{ mt: 1, fontSize: 11 }}
                    onClick={() => {
                      onChange(empIdx, dayIdx, shiftIdx, rowIdx, "start", customTimes[rowIdx].start);
                      onChange(empIdx, dayIdx, shiftIdx, rowIdx, "end", customTimes[rowIdx].end);
                      setOpenIndex(null);
                    }}
                  >
                    Save
                  </Button>
                </Box>
              </Paper>
            )}
          </Box>
        ))}
      </Box>
    </td>
  );
};

export const WeeklyPlanner = () => {
  const [staff, setStaff] = useState(defaultEmployees);
  const [taskFilter, setTaskFilter] = useState("all");

  const handleChange = (empIdx, dayIdx, shiftIdx, rowIdx, type, value) => {
    const updated = [...staff];
    updated[empIdx].shifts[dayIdx][shiftIdx][rowIdx][type] = value;
    setStaff(updated);
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const from = active.data.current;
    const [toEmpIdx, toDayIdx, toShiftIdx] = over.id
      .split("-")
      .filter((v) => /^\d+$/.test(v))
      .map(Number);

    const newStaff = [...staff];
    newStaff[toEmpIdx].shifts[toDayIdx][toShiftIdx] = JSON.parse(
      JSON.stringify(from.shift)
    );
    newStaff[from.empIdx].shifts[from.dayIdx][from.shiftIdx] = [
      { start: "", end: "", task: "" },
      { start: "", end: "", task: "" },
    ];
    setStaff(newStaff);
  };

  return (
    <div className="overflow-x-auto">
      <DndContext onDragEnd={handleDragEnd}>
        <div className="overflow-x-auto max-w-full">
          <Box display="flex" alignItems="center" gap={2} mb={2}>
            <Typography fontSize={14}>Filter by Task:</Typography>
            <Select
              size="small"
              value={taskFilter}
              onChange={(e) => setTaskFilter(e.target.value)}
              sx={{ width: 150 }}
            >
              <MenuItem value="all">Show All</MenuItem>
              <MenuItem value="Kitchen">Kitchen</MenuItem>
              <MenuItem value="Cleaning">Cleaning</MenuItem>
              <MenuItem value="Meal Duty">Meal Duty</MenuItem>
              <MenuItem value="Office">Office</MenuItem>
              <MenuItem value="Activity Escort">Activity Escort</MenuItem>
              <MenuItem value="Changeover">Changeover</MenuItem>
            </Select>
          </Box>

          <table className="table-auto w-full border border-gray-300 text-xs">
            <thead className="bg-gray-100">
              <tr>
                <th className="p-2 border" rowSpan="2">Employee</th>
                {weekDays.map((day, i) => (
                  <th key={i} className="p-2 border text-center whitespace-nowrap" colSpan={shiftNames.length}>
                    {day}
                  </th>
                ))}
                <th className="p-2 border" rowSpan="2">Total</th>
              </tr>
              <tr>
                {weekDays.map(() =>
                  shiftNames.map((label, j) => (
                    <th key={j} className="p-1 border text-[10px] text-center whitespace-nowrap min-w-[60px]">
                      {label}
                    </th>
                  ))
                )}
              </tr>
            </thead>
            <tbody>
              {staff.filter(emp => {
                if (taskFilter === "all") return true;
                return emp.shifts.some(day =>
                  day.some(shift =>
                    shift.some(slot => slot.task === taskFilter)
                  )
                );
              }).map((emp, empIdx) => (
                <tr key={`${emp.type}-${empIdx}`}>
                  <td className={`border font-semibold ${emp.type === "temporary" ? "bg-yellow-50" : "bg-green-50"}`}>{emp.name}</td>
                  {emp.shifts.map((day, dayIdx) =>
                    day.map((shift, shiftIdx) => (
                      <ShiftCell
                        key={`${empIdx}-${dayIdx}-${shiftIdx}`}
                        empIdx={empIdx}
                        dayIdx={dayIdx}
                        shiftIdx={shiftIdx}
                        shift={shift}
                        onChange={handleChange}
                      />
                    ))
                  )}
                  {(() => {
                    const total = emp.shifts.reduce((total, day) =>
                      total + day.reduce(
                        (dayTotal, shift) =>
                          dayTotal + shift.reduce((sum, t) => sum + calculateMinutes(t.start, t.end), 0),
                        0
                      ), 0
                    );
                    const isOver = emp.type === "temporary" && total > MONTHLY_LIMIT_MINUTES;

                    return (
                      <td className={`border text-center font-medium ${isOver ? "text-red-600 font-bold" : ""}`}>
                        {formatMinutesToHM(total)}
                        {isOver && (
                          <div className="text-[10px] font-normal text-red-500">Limit Exceeded</div>
                        )}
                      </td>
                    );
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DndContext>
    </div>
  );
};

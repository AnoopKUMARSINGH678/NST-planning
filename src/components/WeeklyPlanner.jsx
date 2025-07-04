// ✅ src/components/WeeklyPlanner.jsx (refactored with fixed color dropdown)
import React, { useState } from "react";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Plus, Download, Search } from "lucide-react";
import WeeklySummary from "./WeeklySummary";
import {
  calculateMinutes,
  formatTime,
  formatHourMinute,
  getBreakBetweenShifts,
  getNextDayGap,
  isBreakSufficient,
  isRestSufficient,
  isReposDay,
  countReposDaysBetween
} from "../utils/timeUtils";
import { getEligibleDutyStaff } from "../utils/dutyUtils";
import { exportMasterPlanner } from "../lib/exportMasterPlanner";
import { generateWeekDates } from "../utils/timeUtils";
import { getGapBetweenWorkedShifts } from "@/utils/timeUtils";






const fixedColors = [
  "#FFB6C1", "#FFC0CB", "#DC143C", "#FF69B4", "#FF1493",
  "#DB7093", "#C71585", "#E6E6FA", "#D8BFD8", "#DDA0DD",
  "#DA70D6", "#EE82EE", "#FF00FF", "#BA55D3", "#9370DB",
  "#8A2BE2", "#9400D3", "#9932CC", "#8B008B", "#800080",
  "#4B0082", "#6A5ACD", "#483D8B", "#7B68EE", "#ADFF2F","#FFFFFF","#FFFF00"
];

const weekDays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const defaultShift = () => ({ start: "", end: "", task: "", color: "#FFFFFF" });
const defaultDay = () => ({
  morning: defaultShift(),
  afternoon1: defaultShift(),
  afternoon2: defaultShift(),
  evening: defaultShift(),
});
const defaultEmployee = (name = "", color = "#FFD6E8") => ({
  name,
  color,
  week: weekDays.map(defaultDay),
  isCollapsed: false,
  canDoDuty:false,
});

function ColorDropdown({ value, onChange, colors }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <div
        className="w-6 h-6 rounded border cursor-pointer"
        style={{ backgroundColor: value }}
        onClick={() => setOpen(!open)}
        title={value}
      />
      {open && (
        <div className="absolute z-10 mt-1 p-4 grid grid-cols-5 gap-4 bg-white border rounded shadow">
          {colors.map((c) => (
            <div
              key={c}
              className="w-7 h-7 rounded cursor-pointer border"
              style={{ backgroundColor: c }}
              onClick={() => {
                onChange(c);
                setOpen(false);
              }}
              title={c}
            />
          ))}
        </div>
      )}
    </div>
  );
}



export default function WeeklyPlanner({ employees, setEmployees,accommodationData,startDate }) {
  const [searchQuery, setSearchQuery] = useState("");

  const handleChange = (empIndex, dayIdx, shift, field, value) => {
    const updated = [...employees];
    updated[empIndex].week[dayIdx][shift][field] = value;
    setEmployees(updated,"Shift updated");
  };

  const handleNameChange = (index, value) => {
    const updated = [...employees];
    updated[index].name = value;
    setEmployees(updated,"Shift updated");
  };

  const handleColorChange = (index, value) => {
    const updated = [...employees];
    updated[index].color = value;
    setEmployees(updated,"Shift updated");
  };

  const toggleCollapse = (index) => {
    const updated = [...employees];
    updated[index].isCollapsed = !updated[index].isCollapsed;
    setEmployees(updated,"Shift updated");
  };

  const addEmployee = () => {
    setEmployees([...employees, defaultEmployee(`Employee ${employees.length + 1}`)],"Employee added");
  };

  const exportToExcel = async () => {
    const ExcelJS = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Weekly Plan");
  
    const shiftLabels = ["morning", "afternoon1", "afternoon2", "evening"];
    const headers = ["Name"];
  
    // Generate column headers
    weekDays.forEach(day => {
      shiftLabels.forEach(label => {
        headers.push(`${day} ${label}`);
      });
    });
  
    headers.push("Total");
    worksheet.addRow(headers).font = { bold: true };
  
    // Data rows for employees
    employees.forEach(emp => {
      const row = [emp.name];
      let totalMinutes = 0;
  
      emp.week.forEach(day => {
        shiftLabels.forEach(label => {
          const shift = day[label];
          const text = shift.start && shift.end
            ? `${shift.start}–${shift.end}${shift.task ? ` (${shift.task})` : ""}`
            : "";
          row.push(text);
          totalMinutes += calculateMinutes(shift.start, shift.end);
        });
      });
  
      row.push(formatTime(totalMinutes));
      worksheet.addRow(row);
    });
  
    // Row for total minutes per shift slot
    const totalRow = ["Total"];
    for (let i = 1; i < headers.length - 1; i++) {
      let sum = 0;
      worksheet.eachRow((row, rowIndex) => {
        if (rowIndex === 1 || rowIndex === worksheet.rowCount) return;
        const cell = row.getCell(i + 1).value;
        if (cell && typeof cell === "string") {
          const [timeRange] = cell.split("(");
          const [start, end] = timeRange.trim().split("–");
          if (start && end) {
            sum += calculateMinutes(start, end);
          }
        }
      });
      totalRow.push(formatTime(sum));
    }
    totalRow.push(""); // empty for final "Total" column
    worksheet.addRow(totalRow).font = { italic: true };
  
    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer]), "weekly_schedule.xlsx");
  };
  
  const filteredEmployees = employees.filter((emp) =>
    emp.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const findNextStartTime = (shiftsArray, fromIdx) => {
    for (let i = fromIdx + 1; i < shiftsArray.length; i++) {
      if (shiftsArray[i]?.start) return shiftsArray[i].start;
    }
    return null;
  };


  const handleExportMasterPlanner = () => {
    // ✅ remove the hardcoded version
    // use the prop: accommodationData (already passed from App.jsx)
  
    const staffData = employees.map((emp) => ({
      name: emp.name,
      contract: "(Contract Hr)",
      shifts: emp.week.map((day) => ({
        morning: { ...day.morning },        // ✅ includes start, end, task, color
        afternoon1: { ...day.afternoon1 },
        afternoon2: { ...day.afternoon2 },
        evening: { ...day.evening },
      })),
    }));
   

    
    const weekDates = generateWeekDates(startDate); // ✅ this is already dynamic
    exportMasterPlanner(accommodationData, staffData, weekDates); // ✅ live data
  };
  
  

  return (
    <div className="border rounded-xl shadow-lg bg-white p-6 my-6 overflow-x-auto">
      <div className="min-w-[900px]">
        <div className="sticky top-0 bg-white shadow p-4 flex flex-wrap gap-2 justify-between items-center">
          <div className="flex items-center gap-2">
            <img src="/logo-weekly-planner.png" alt="Weekly Planner Logo" className="w-8 h-8" />
            <h1 className="text-2xl font-bold">Weekly Planner</h1>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
  {/* Group 1: Search */}
  <div className="relative">
    <Search className="absolute left-2 top-2 w-4 h-4 text-gray-400" />
    <Input
      className="pl-8"
      placeholder="Search..."
      value={searchQuery}
      onChange={(e) => setSearchQuery(e.target.value)}
    />
  </div>

  {/* Group 2: Actions */}
  <div className="flex gap-2">
      <Button onClick={addEmployee}>
        <Plus className="mr-1" /> Add
      </Button>

      <Button
        onClick={() => {
          const dutyEligibleNames = employees
            .filter((e) => e.canDoDuty)
            .map((e) => e.name);

          const results = weekDays.map((_, dayIndex) => {
            const eligible = getEligibleDutyStaff(employees, dayIndex, dutyEligibleNames);
            return {
              day: weekDays[dayIndex],
              suggestion: eligible[0]?.name || "None"
            };
          });

          alert(
            results
              .map((r) => `${r.day}: ${r.suggestion}`)
              .join("\n")
          );
        }}
        className="bg-blue-600 hover:bg-blue-700 text-white"
      >
        📌 Suggest Duty
      </Button>

<Button
  onClick={handleExportMasterPlanner}
  className="bg-purple-600 hover:bg-purple-700 text-white"
>
  📤 Export Master Excel
</Button>

</div>

</div>

        </div>

        <table className="mt-4 w-full border-collapse text-xs">
          <thead className="bg-gray-200">
            <tr>
              <th className="border p-2">Name</th>
              {weekDays.map((day) => (
                <th key={day} className="border p-2">{day}</th>
              ))}
              <th className="border p-2">Total</th>
            </tr>
          </thead>
          <tbody>
            {filteredEmployees.map((emp, empIndex) => {
              const totalMinutes = emp.week.reduce((sum, day) => (
                sum + ["morning", "afternoon1", "afternoon2", "evening"].reduce((subSum, shift) => (
                  subSum + calculateMinutes(day[shift].start, day[shift].end)
                ), 0)
              ), 0);

              return (
                <React.Fragment key={empIndex}>
                  <tr onClick={() => toggleCollapse(empIndex)} className="cursor-pointer">
                    <td className="border p-2" style={{ backgroundColor: emp.color }}>
                      <input
                        value={emp.name}
                        onChange={(e) => handleNameChange(empIndex, e.target.value)}
                        className="w-full p-2 border rounded text-sm font-semibold"
                        style={{ fontSize: "14px", minWidth: "100px" }} // 👈 you can adjust this
                      />
                      <ColorDropdown
                        value={emp.color}
                        onChange={(color) => handleColorChange(empIndex, color)}
                        colors={fixedColors}
                      />
                      <div className="mt-2 text-xs flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={emp.canDoDuty}
                          onChange={(e) => {
                            const updated = [...employees];
                            updated[empIndex].canDoDuty = e.target.checked;
                            setEmployees(updated,"Duty eligibility changed");
                          }}
                        />
                        <label>Can do Duty</label>
                      </div>
                      </td>
                    
                      {emp.week.map((day, dayIdx) => {
                        if (dayIdx === 0) {
                          console.log("👀 Monday (raw shift data):", emp.week[0]);
                          console.log("🧪 IsReposDay(Monday)?", isReposDay(emp.week[0]));
                        }

                        const isOff = isReposDay(day);
                      return (
                        <td key={dayIdx} className={`border p-2 ${isOff ? "bg-yellow-200 text-center font-semibold text-gray-700" : ""}`}>
                          {isOff
                            ? "OFF"
                            : ["morning", "afternoon1", "afternoon2", "evening"].map((shift) => (
                                <div key={shift}>{day[shift].start}-{day[shift].end}</div>
                              ))}
                        </td>
                      );
                    })}
                    <td className="border p-2">{formatTime(totalMinutes)}</td>
                  </tr>

                  {!emp.isCollapsed && (
                    <tr>
                      <td className="border p-2" />
                      {emp.week.map((day, dayIdx) => (
                        <td key={dayIdx} className="border border-gray-200 p-2 align-top text-xs">
                          <div className="flex flex-col gap-2">
                            {["morning", "afternoon1", "afternoon2", "evening"].map((shift, idx, arr) => {
                              const shiftEnd = day[shift].end;
                              const nextStart = findNextStartTime(arr.map(k => day[k]), idx);
                              const breakDuration = getBreakBetweenShifts(shiftEnd, nextStart);

                              return (
                                <div key={shift} className="flex flex-wrap items-center gap-2">
                                  <div className="flex items-center gap-1">
                                    <Input
                                      type="time"
                                      value={formatHourMinute(day[shift].start)}
                                      onChange={(e) => handleChange(empIndex, dayIdx, shift, "start", e.target.value)}
                                      className="min-w-[80px] border rounded p-1 text-xs"
                                    />
                                    <span>–</span>
                                    <Input
                                      type="time"
                                      value={formatHourMinute(day[shift].end)}
                                      onChange={(e) => handleChange(empIndex, dayIdx, shift, "end", e.target.value)}
                                      className="w-[75px] border rounded p-1 text-xs"
                                    />
                                  </div>
                                  <div className="text-[10px] text-gray-500 text-center">
                                    {calculateMinutes(day[shift].start, day[shift].end) > 0 ? formatTime(calculateMinutes(day[shift].start, day[shift].end)) : ""}
                                  </div>
                                  <div className="flex items-center gap-2 w-full mt-1">
                                    <Input
                                      type="text"
                                      value={day[shift].task}
                                      onChange={(e) => handleChange(empIndex, dayIdx, shift, "task", e.target.value)}
                                      className="flex-1 border rounded p-1 text-center text-[11px]"
                                      style={{ backgroundColor: day[shift].color }}
                                      placeholder={`${shift.charAt(0).toUpperCase() + shift.slice(1)} Task`}
                                    />
                                    <ColorDropdown
                                      value={day[shift].color}
                                      onChange={(color) => handleChange(empIndex, dayIdx, shift, "color", color)}
                                      colors={fixedColors}
                                    />
                                  </div>
                                  {idx < arr.length - 1 && breakDuration > 0 && (
                                    <div className={`text-[10px] font-semibold ${isBreakSufficient(breakDuration) ? "text-green-600" : "text-red-600"}`}>
                                      ⏳ Break: {formatTime(breakDuration)}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <div className="text-[10px] mt-2 font-semibold">
                                
                                  {(() => {

const currentDay = emp.week[dayIdx];
if (isReposDay(currentDay)) return null;

const nextGapInfo = getGapBetweenWorkedShifts(emp.week, dayIdx);
if (!nextGapInfo) return null;

const { gapMinutes, nextWorkingDayIndex } = nextGapInfo;
const reposBetween = countReposDaysBetween(emp.week, dayIdx, nextWorkingDayIndex);

let requiredGap = 0;
let label = "";
let color = "text-green-600";

if (reposBetween === 1) {
  requiredGap = 35 * 60;
  label = `🧭 1 Day Off Gap: ${formatTime(gapMinutes)} (1 day off)`;
  if (gapMinutes < requiredGap) color = "text-red-600";
} else if (reposBetween >= 2) {
  label = `🟢 ${reposBetween} Days Off: ${formatTime(gapMinutes)}`;
  color = "text-green-600";
} else {
  requiredGap = 11 * 60;
  label = `🌙 Next Day Gap: ${formatTime(gapMinutes)}`;
  if (gapMinutes < requiredGap) color = "text-red-600";
}

return <p className={`text-[10px] font-semibold ${color}`}>{label}</p>;


                                  })()}
                                  
                              </div>


                        </td>
                      ))}
                      <td className="border p-2" />
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            <WeeklySummary employees={filteredEmployees} />
          </tbody>
        </table>
      </div>
    </div>
  );
}
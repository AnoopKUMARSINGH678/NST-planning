// src/components/PDFExportPlanner.jsx
import React from "react";
import { formatTime } from "../utils/timeUtils";
import { getShiftTableData } from "../utils/shiftUtils";



export default function PDFExportPlanner({ employees, weekDays }) {
  const { head, body } = getShiftTableData(employees, weekDays);
console.log("🔍 PDF Table Data:", head, body);
  return (
    <div className="bg-white p-4 border rounded shadow text-sm">
      <h2 className="text-xl font-semibold mb-4">Shift Planning</h2>
      <table className="w-full border-collapse text-center text-xs">
        <thead>
          <tr className="bg-gray-200">
            <th className="border p-2 w-32">Name</th>
            {weekDays.map((day) => (
              <th key={day} className="border p-2">{day}</th>
            ))}
            <th className="border p-2">Total</th>
          </tr>
        </thead>
        <tbody>
          {employees.map((emp, empIndex) => {
            const totalMinutes = emp.week.reduce((sum, day) => {
              return sum + ["morning", "afternoon1", "afternoon2", "evening"].reduce((acc, shift) => {
                const s = day[shift].start;
                const e = day[shift].end;
                if (!s || !e) return acc;
                const [sh, sm] = s.split(":"), [eh, em] = e.split(":");
                const start = new Date(2020, 0, 1, +sh, +sm);
                const end = new Date(2020, 0, 1, +eh, +em);
                return acc + (end - start) / (1000 * 60);
              }, 0);
            }, 0);

            return (
              <React.Fragment key={empIndex}>
                <tr className="text-center">
                  <td rowSpan={5} className="border p-2 font-medium align-top" style={{ backgroundColor: emp.color }}>
                    {emp.name}
                  </td>
                  {weekDays.map((_, idx) => (
                    <td key={`m-${idx}`} className="border p-2">
                      {emp.week[idx].morning.start || emp.week[idx].morning.end ? `${emp.week[idx].morning.start}-${emp.week[idx].morning.end}` : "-"}
                    </td>
                  ))}
                  <td rowSpan={5} className="border p-2 font-semibold align-top">
                    {formatTime(totalMinutes)}
                  </td>
                </tr>
                <tr>
                  {weekDays.map((_, idx) => (
                    <td key={`a1-${idx}`} className="border p-2">
                      {emp.week[idx].afternoon1.start || emp.week[idx].afternoon1.end ? `${emp.week[idx].afternoon1.start}-${emp.week[idx].afternoon1.end}` : "-"}
                    </td>
                  ))}
                </tr>
                <tr>
                  {weekDays.map((_, idx) => (
                    <td key={`a2-${idx}`} className="border p-2">
                      {emp.week[idx].afternoon2.start || emp.week[idx].afternoon2.end ? `${emp.week[idx].afternoon2.start}-${emp.week[idx].afternoon2.end}` : "-"}
                    </td>
                  ))}
                </tr>
                <tr>
                  {weekDays.map((_, idx) => (
                    <td key={`e-${idx}`} className="border p-2">
                      {emp.week[idx].evening.start || emp.week[idx].evening.end ? `${emp.week[idx].evening.start}-${emp.week[idx].evening.end}` : "-"}
                    </td>
                  ))}
                </tr>
                <tr>
                  {weekDays.map((_, idx) => (
                    <td key={`line-${idx}`} className="border p-1 text-gray-300">—</td>
                  ))}
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// src/utils/shiftUtils.js
export const getShiftTableData = (employees, weekDays) => {
  return {
    head: ["Name", ...weekDays, "Total"],
    body: employees.map(emp => {
      const row = [emp.name];
      let totalMin = 0;

      weekDays.forEach((_, i) => {
        const shifts = emp.week[i];
        const allShifts = ["morning", "afternoon1", "afternoon2", "evening"];
        const text = allShifts
          .map(s => {
            const start = shifts[s].start || "--";
            const end = shifts[s].end || "--";
            return `${start}-${end}`;
          })
          .join("\n");
        row.push(text);
      });

      row.push("0h 0m");
      return row;
    })
  };
};

import dayjs from "dayjs";

export function generateAutoSchedule(employees, shiftTemplatesGrouped, weekDates) {
  const allTemplates = Object.values(shiftTemplatesGrouped).flat();

  const updated = [...employees];

  updated.forEach((emp) => {
    let totalMinutes = 0;

    const empSkills = emp.skills?.map((s) => s.toLowerCase()) || [];

    console.log(`🔍 Checking: ${emp.name}`);
    console.log("    Skills:", empSkills);

    weekDates.forEach((date, i) => {
      const dayName = dayjs(date).format("ddd");

      if (!emp.availability?.[dayName]) {
        console.log(`    ❌ Not available on ${dayName}`);
        return;
      }

      const matchingTemplates = allTemplates.filter((template) =>
        empSkills.includes(template.task.toLowerCase())
      );

      console.log(`    ✅ Available on ${dayName}`);
      console.log("    Matching Templates:", matchingTemplates.map(t => t.task));

      for (let template of matchingTemplates) {
        const shiftMinutes = getShiftMinutes(template);

        if (totalMinutes + shiftMinutes > (emp.preferences?.maxHoursPerWeek || 35) * 60) {
          console.log("    ⛔ Exceeds weekly limit");
          break;
        }

        if (!emp.shifts[dayName]) emp.shifts[dayName] = [];

        emp.shifts[dayName].push({
          ...template,
          generatedByAI: true,
        });

        totalMinutes += shiftMinutes;
        console.log(`    ✅ Assigned shift: ${template.task} on ${dayName}`);
        break; // one shift per day
      }
    });
  });

  console.log("🧠 AutoSchedule Result:");
  updated.forEach((emp) => {
    const count = Object.values(emp.shifts).reduce((sum, arr) => sum + arr.length, 0);
    console.log(`${emp.name}: ${count} shifts`);
  });

  return updated;
}


function getShiftMinutes(shift) {
  const [startH, startM] = shift.start.split(":").map(Number);
  const [endH, endM] = shift.end.split(":").map(Number);
  return endH * 60 + endM - (startH * 60 + startM);
}

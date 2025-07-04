import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat";
dayjs.extend(customParseFormat);

const capitalize = (str) => str.charAt(0).toUpperCase() + str.slice(1);

export const exportMasterPlanner = async (accommodationData, staffData, weekDates) => {
  const weekDatesParsed = weekDates.map(dateStr => dayjs(dateStr, "DD/MM/YYYY").format("YYYY-MM-DD"));

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Master Planner");

  const shiftLabels = ["Morning", "Afternoon 1", "Afternoon 2", "Evening"];
  const dayColSpan = shiftLabels.length;
  const weekDays = weekDates.map(date => dayjs(date, "DD/MM/YYYY").format("dddd"));

  // 1. Main Title Row
  sheet.mergeCells(1, 1, 1, 1 + weekDates.length * dayColSpan);
  const mainTitleCell = sheet.getCell(1, 1);
  mainTitleCell.value = "📅 Weekly Accommodation & Staff Planner";
  mainTitleCell.font = { bold: true, size: 16 };
  mainTitleCell.alignment = { horizontal: "center", vertical: "middle" };

  // 2. Accommodation Title
  sheet.mergeCells(2, 2, 2, 1 + weekDates.length * dayColSpan);
  const accomTitleCell = sheet.getCell(2, 2);
  accomTitleCell.value = "🏨 Accommodation Plan";
  accomTitleCell.font = { bold: true, size: 14 };
  accomTitleCell.alignment = { horizontal: "center" };

  // 3. Date + Day Rows
  const dateRow = sheet.addRow(["", ...weekDates.flatMap(() => Array(4).fill(""))]);
  const dayRow = sheet.addRow(["", ...weekDates.flatMap(() => Array(4).fill(""))]);

  weekDates.forEach((date, i) => {
    const colStart = 2 + i * 4;
    const colEnd = colStart + 3;

    sheet.mergeCells(dateRow.number, colStart, dateRow.number, colEnd);
    sheet.mergeCells(dayRow.number, colStart, dayRow.number, colEnd);

    const dateCell = sheet.getCell(dateRow.number, colStart);
    const dayCell = sheet.getCell(dayRow.number, colStart);

    dateCell.value = date;
    dayCell.value = dayjs(date, "DD/MM/YYYY").format("dddd");

    dateCell.alignment = dayCell.alignment = { horizontal: "center" };

    dateCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "DDEBF7" },
    };
    dayCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "F0F0F0" },
    };

    dateCell.font = dayCell.font = { bold: true };
  });


// 4. Accommodation Rows
accommodationData.forEach((building) => {
  const row = sheet.addRow([building.building]);
  row.height = 28; // adjust as needed for spacing

  row.getCell(1).font = {
    name: "Calibri",
    size: 14,
    bold: true,
    color: { argb: "FF000000" }
  };
  row.getCell(1).alignment = {
    vertical: "middle",
    horizontal: "left"
  };

  building.bookings?.forEach((booking) => {
    let startIdx = weekDatesParsed.findIndex(d => d === booking.startDate);
    let endIdx = weekDatesParsed.findIndex(d => d === booking.endDate);
    if (startIdx === -1) startIdx = 0;
    if (endIdx === -1) endIdx = weekDatesParsed.length - 1;

    const colStart = 2 + startIdx * 4;
    const colEnd = 2 + endIdx * 4 + 3;

    sheet.mergeCells(row.number, colStart, row.number, colEnd);
    const cell = sheet.getCell(row.number, colStart);
    cell.value = `${booking.school}\n(${booking.number}) ${booking.pax}`;
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: booking.color?.replace("#", "") || "D3D3D3" },
    };
    cell.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
    cell.font = { color: { argb: "FFFFFF" }, bold: true };

    // ✅ ADD THIS: Apply thick grid borders per day
    for (let col = colStart; col <= colEnd; col++) {
      const acCell = sheet.getCell(row.number, col);

      const isDayEnd = (col - 2) % 4 === 3; // after every day (4 shifts)
      const isLastCol = col === colEnd;

      acCell.border = {
        top: { style: "thin", color: { argb: "FF000000" } },
        bottom: { style: "thin", color: { argb: "FF000000" } },
        left: { style: "thin", color: { argb: "FF000000" } },
        right: {
          style: isDayEnd || isLastCol ? "medium" : "thin",
          color: { argb: "FF000000" }
        }
      };
    }
  });
});


  // 5. Staff Planner Title
  sheet.addRow([]);
  const staffTitleRow = sheet.addRow(["👥 Staff Weekly Planner"]);
  sheet.mergeCells(staffTitleRow.number, 1, staffTitleRow.number, 1 + weekDates.length * 4);
  const staffTitleCell = sheet.getCell(staffTitleRow.number, 1);
  staffTitleCell.font = { bold: true, size: 14 };
  staffTitleCell.alignment = { horizontal: "center" };

  // 6. Shift Labels Row
  const shiftLabelRow = sheet.addRow(["", ...weekDates.flatMap(() => shiftLabels)]);
  shiftLabelRow.eachCell((cell, colIdx) => {
    cell.font = { bold: true, color: { argb: "FFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "4472C4" },
    };
    cell.alignment = { horizontal: "center" };
  });

  // 7. Staff Rows
  staffData.forEach((emp,empIndex) => {
    const rowData = [emp.name];
    let totalMinutes = 0;
    

    emp.shifts.forEach(day => {
      ["morning", "afternoon1", "afternoon2", "evening"].forEach(key => {
        const shift = day[key];
        if (!shift || /repos|off/i.test(shift.task)) {
          rowData.push({ value: "Repos", fillColor: "FFFF00" });
        } else {
          const content = `${shift.task}\n${shift.start} – ${shift.end}`;
          rowData.push({ value: content, fillColor: shift.color?.replace("#", "") || null });
          if (shift.start && shift.end) {
            const [sh, sm] = shift.start.split(":").map(Number);
            const [eh, em] = shift.end.split(":").map(Number);
            totalMinutes += (eh * 60 + em) - (sh * 60 + sm);
          }
        }
      });
    });

    rowData.push({ value: `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m` });

    const newRow = sheet.addRow(rowData.map(c => c.value ?? c));
    newRow.height = 60;
    newRow.getCell(1).font = { bold: true, size:20};
    
    // 🎨 Add zebra striping: even rows white, odd rows gray
    const isEven = empIndex % 2 === 0;
    const bgColor = isEven ? "FFFFFFFF" : "FFB7DEE8"; // white and light gray
    
    newRow.eachCell((cell, colIdx) => {
      const original = rowData[colIdx - 1];
      cell.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
      cell.font = { size: 9, bold: colIdx === 1 };
    
      // 🟢 Zebra background color
      const fillColor = bgColor;
    
      // Apply task color if any
      if (original?.fillColor) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: original.fillColor }
        };
      } else {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: fillColor }
        };
      }
    
      // 🧱 Border logic
      const isShiftCell = colIdx > 1 && colIdx <= 1 + weekDates.length * 4;
      const isShiftEnd = isShiftCell && (colIdx - 2) % 4 === 3;
      const isFirstCol = colIdx === 1;
      const isLastCol = colIdx === rowData.length;
    
      cell.border = {
        top:    { style: "thin", color: { argb: "FF000000" } },
        left:   { style: isFirstCol ? "medium" : "thin", color: { argb: "FF000000" } },
        bottom: { style: "thin", color: { argb: "FF000000" } },
        right:  {
          style: isShiftEnd || isLastCol ? "medium" : "thin",
          color: { argb: "FF000000" }
        }
      };
    });    
  });

  // 8. Column Width
  sheet.columns.forEach((col, idx) => {
    col.width = idx === 0 ? 18 : 14;
  });

  // 9. Freeze Header Rows (top 6 rows)
  sheet.views = [
    {
      state: "frozen",
      xSplit: 0,
      ySplit: 12 // freezes top 9 rows (above staff title)
    }
  ];
  // Save File
  const buffer = await workbook.xlsx.writeBuffer();
  saveAs(new Blob([buffer]), "MasterPlanner_Weekly_Export.xlsx");
};

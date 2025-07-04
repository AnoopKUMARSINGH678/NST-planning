// src/components/MasterPlanner.jsx
import React, { useRef } from "react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import PDFExportPlanner from "./PDFExportPlanner";
import { Button } from "@/components/ui/button";
import { exportMasterPlanner } from "../lib/exportMasterPlanner";
import { getCurrentWeekDates } from "../utils/timeUtils";

export default function MasterPlanner({ employees, weekDays, accommodationData }) {
  const pdfRef = useRef();

  // ✅ Generate current week dates
  const weekDates = getCurrentWeekDates();

  // ✅ Convert employee shifts
  const staffData = employees.map((emp) => ({
    name: emp.name,
    contract: "(Contract Hr)",
    shifts: emp.week.map((day) => ({
      morning: { start: day.morning.start, end: day.morning.end, task: day.morning.task },
      afternoon: { start: day.afternoon1.start, end: day.afternoon1.end, task: day.afternoon1.task },
    })),
  }));

  const handleExport = async () => {
    const input = pdfRef.current;
    const canvas = await html2canvas(input, {
      backgroundColor: "#ffffff",
      scale: 1.5,
      useCORS: true,
    });

    const imgData = canvas.toDataURL("image/jpeg", 0.85);
    const pdf = new jsPDF("l", "pt", "a4");
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const imgWidth = pageWidth;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, "JPEG", 0, 0, imgWidth, imgHeight > pageHeight ? pageHeight : imgHeight);
    heightLeft -= pageHeight;

    while (heightLeft > 0) {
      position = heightLeft - imgHeight;
      pdf.addPage();
      pdf.addImage(imgData, "PNG", 0, position, imgWidth, imgHeight);
      heightLeft -= pageHeight;
    }

    pdf.save("combined-planning.pdf");
  };

  return (
    <div className="p-6">
      <Button
        onClick={handleExport}
        className="mb-4 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white font-semibold px-5 py-2 rounded-lg shadow-md transition-all duration-300"
      >
        Export Full Planning to PDF
      </Button>

      <Button
        onClick={() => exportMasterPlanner(accommodationData, staffData, weekDates)}
        className="mb-4 bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white font-semibold px-5 py-2 rounded-lg shadow-md transition-all duration-300"
      >
        Export Master Planner to Excel
      </Button>

      <div
        ref={pdfRef}
        className="space-y-10 bg-white text-black p-8 border border-gray-200 rounded-xl shadow-lg print:p-0 print:border-0"
      >
        <div>
          <h2 className="text-2xl font-bold mb-4 text-green-800 border-b pb-2">Shift Planning</h2>
          <PDFExportPlanner employees={employees} weekDays={weekDays} />
        </div>
      </div>
    </div>
  );
}

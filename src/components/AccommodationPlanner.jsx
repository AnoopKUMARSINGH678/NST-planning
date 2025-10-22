import { TextField } from "@mui/material"; 
import { Select, MenuItem, FormControl, InputLabel } from "@mui/material";
import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import dayjs from "dayjs";
import isSameOrAfter from "dayjs/plugin/isSameOrAfter";
import isSameOrBefore from "dayjs/plugin/isSameOrBefore";
import { useStartDate } from "@/context/StartDateContext";
import AddGroupDialog from "./AddGroupDialog";
import { Button as MUIButton } from "@mui/material"; // optional, for a top toolbar button



dayjs.extend(isSameOrAfter);
dayjs.extend(isSameOrBefore);


const isLightColor = (hex) => {
  if (!hex || hex.length !== 7) return true;
  const r = parseInt(hex.substr(1, 2), 16);
  const g = parseInt(hex.substr(3, 2), 16);
  const b = parseInt(hex.substr(5, 2), 16);
  const brightness = 0.299 * r + 0.587 * g + 0.114 * b;
  return brightness > 186;
};


const buildingColorMap = {
  "Manoir": "#fde68a",    // Light Yellow
  "Auberge": "#dbeafe",   // Light Blue
  "Gareyne": "#d9f99d",   // Light Green
  "Caserne A": "#ffedd5", // Light Orange
  "Caserne B": "#ffedd5", // Light Orange
};



const buildingList = ["Manoir", "Auberge", "Gareyne", "Caserne A", "Caserne B"];

const generateWeekDates = (start, days = 7) => {
  return Array.from({ length: days }, (_, i) =>
    dayjs(start).add(i, "day").format("YYYY-MM-DD")
  );
};



export default function AccommodationPlanner({ accommodationData,
  setAccommodationData, showForm = true, startDate, setStartDate // <-- default true
  }) {

    const [showAdd, setShowAdd] = useState(false);
    const [editCtx, setEditCtx] = useState(null); // { bIndex, bookingIndex, booking }

    const handleSaveFromDialog = (booking) => {
  const updated = JSON.parse(JSON.stringify(accommodationData));

  // ensure building bucket exists
  let bIndex = updated.findIndex(b => b.building === booking.building);
  if (bIndex === -1) {
    updated.push({ building: booking.building, bookings: [] });
    bIndex = updated.length - 1;
  }

  if (editCtx) {
    // editing existing
    updated[editCtx.bIndex].bookings[editCtx.bookingIndex] = {
      ...updated[editCtx.bIndex].bookings[editCtx.bookingIndex],
      ...booking,
    };
  } else {
    // adding new
    updated[bIndex].bookings.push(booking);
  }

  setAccommodationData(updated);
  setShowAdd(false);
  setEditCtx(null);
};



  const [selectedBookingIndex, setSelectedBookingIndex] = useState(0);

  /*const { startDate, setStartDate } = useStartDate();
  */

  const [form, setForm] = useState({
    building: "Auberge",
    school: "",
    number: "",
    pax: "",
    startDate: "2025-06-23",
    endDate: "2025-06-24",
    color: buildingColorMap["Auberge"],
    editIdx: null,
    startShift: "Evening",   // ✅ new
    endShift: "Morning",
  });

  const weekDates = generateWeekDates(startDate);

  const handleBooking = () => {
    if (!form.school.trim()) {
      
      alert("Please enter a school name.");
      return;
    }

    const updated = JSON.parse(JSON.stringify(accommodationData));
    const target = updated.find((b) => b.building === form.building);

    if (!target) return;

    const booking = {
      school: form.school,
      number: form.number,
      pax: form.pax,
      startDate: form.startDate,
      endDate: form.endDate,
      color: form.color,
      startShift: form.startShift,   // ✅ save shift info
      endShift: form.endShift
    };
    

    if (form.editIdx !== null) {
      target.bookings[form.editIdx] = booking;
    } else {
      target.bookings.push(booking);
    }

    setAccommodationData(updated);
    setForm({
      building: form.building,
      school: "",
      number: "",
      pax: "",
      startDate: form.startDate,
      endDate: form.endDate,
      color: buildingColorMap[form.building],
      editIdx: null,
      startShift: "Evening",   
      endShift: "Morning"
    });    
  };

  const handleEdit = (bIndex, i) => {
    const entry = accommodationData[bIndex].bookings[i];
    setForm({ ...entry, building: accommodationData[bIndex].building, editIdx: i });
  };

  const handleDelete = (bIndex, i) => {
    const updated = [...accommodationData];
    updated[bIndex].bookings.splice(i, 1);
    setAccommodationData(updated);
  };

  

  return (
    <div className="overflow-auto p-4 text-sm">
      <h2 className="text-xl font-semibold mb-4">Accommodation Overview</h2>

      <div className="mb-4 flex gap-4 items-center">
        <label className="font-semibold">Start Date:</label>
        <Input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
        />
      </div>

    <div className="mb-4 flex gap-2">
      <MUIButton variant="contained" onClick={() => { setEditCtx(null); setShowAdd(true); }}>
        Add Booking
      </MUIButton>
     </div>

     <AddGroupDialog
      open={showAdd}
      onClose={() => { setShowAdd(false); setEditCtx(null); }}
      onSave={handleSaveFromDialog}
      defaultStartDate={startDate}
      initial={editCtx?.booking || null}
    />


      {/* Table with sticky header and scrollable content */}
      <div className="border rounded shadow overflow-hidden">
        <div className="max-h-[400px] overflow-auto">
          <table className="w-full border-collapse text-center min-w-[1000px]">
            <thead className="sticky top-0 z-10 bg-white shadow">
              <tr>
                <th className="border p-2 w-32 font-bold text-left bg-white">🏨 Building</th>
                {weekDates.map((date) => (
                  <th
                    key={date}
                    className="border p-2 font-semibold text-center bg-white"
                  >
                    {dayjs(date).format("DD/MM/YYYY")}
                  </th>
                ))}
              </tr>
            </thead>

      <tbody>
          {accommodationData.map((building, bIndex) => (
            <tr key={bIndex}>
              <td className="border px-2 py-1 font-bold text-left align-middle bg-white w-32">
                {building.building}
                {building.bookings.length > 0 && (
          <div className="flex flex-col gap-2 mt-2">
            {/*<select
              className="border rounded text-sm px-2 py-1"
              onChange={(e) => setSelectedBookingIndex(+e.target.value)}
            >
              {building.bookings.map((b, i) => (
                <option key={i} value={i}>
                  {b.school} ({b.number})
                </option>
              ))}
            </select>

            <div className="flex gap-2 mt-1">
              <Button size="sm" onClick={() => handleEdit(bIndex, selectedBookingIndex)}>Edit</Button>
              <Button size="sm" variant="destructive" onClick={() => handleDelete(bIndex, selectedBookingIndex)}>Delete</Button>
            </div>*/}
          </div>
        )}

      </td>

      {weekDates.map((date, colIndex) => {
        const bookings = building.bookings.filter(
          (b) =>
            dayjs(date).isSameOrAfter(b.startDate, "day") &&
            dayjs(date).isSameOrBefore(b.endDate, "day")
        );

        // Remove duplicates across date range
        const keySet = new Set();
        const uniqueBookings = bookings.filter((b) => {
          const key = `${b.school || b.group || b.groupName || b.name || "?"}::${b.number || ""}::${b.startDate}::${b.endDate}::${b.startShift || ""}::${b.endShift || ""}`;

          if (keySet.has(key)) return false;
          keySet.add(key);
          return true;
        });

        return (
          <td key={colIndex} className="border px-0 py-0 text-xs align-top">
            <div className="flex flex-wrap gap-5">
            {uniqueBookings.map((b, idx) => {
              const isStart = dayjs(date).isSame(b.startDate, "day");
              const isEnd = dayjs(date).isSame(b.endDate, "day");

              return (
                <div
  key={idx}
  className="relative group text-xs px-2 py-1 text-center truncate cursor-pointer"
  style={{
    backgroundColor: b.color,
    flex: "1 1 45%",
    minWidth: "80px",
    fontWeight: 500,
    color: "#000",
    borderRadius:
      isStart && isEnd
        ? "9999px"
        : isStart
        ? "9999px 0 0 9999px"
        : isEnd
        ? "0 9999px 9999px 0"
        : "0",
    borderRight: isEnd ? "1px solid #ccc" : "none",
    borderLeft: isStart ? "1px solid #ccc" : "none",
     /** ✅ Center vertically in cell **/
    marginTop: "6px",      // pushes it down from the top
    marginBottom: "6px",   // keeps space at bottom
  }}
>
  {/* School text */}
  {b.school} ({b.pax})

  
  {/* Hover buttons */}
 <div className="absolute inset-0 flex items-center   justify-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
    {(() => {
      // Find the global index of this booking in the building bucket
      const bookingIndex = building.bookings.findIndex(orig =>
        orig.school === b.school &&
        orig.number === b.number &&
        orig.startDate === b.startDate &&
        orig.endDate === b.endDate
      );

      return (
        <>
          <button
            onClick={() => {
              setEditCtx({ bIndex, bookingIndex, booking: { building: building.building, ...building.bookings[bookingIndex] } });
              setShowAdd(true);
            }}
            className="bg-white/80 hover:bg-white text-blue-600 rounded-full p-1 shadow"
            title="Edit"
          >
            ✏️
          </button>
          <button
            onClick={() => handleDelete(bIndex, bookingIndex)}
            className="bg-white/80 hover:bg-white text-red-600 rounded-full p-1 shadow"
            title="Delete"
          >
            🗑
          </button>
        </>
      );
    })()}
  </div>

</div>

              );
            })}
          </div>

          </td>
        );
      })}
    </tr>
  ))}
    </tbody>
      </table>
        </div>
      </div>
    </div>
  );
}

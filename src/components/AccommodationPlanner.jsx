import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import dayjs from "dayjs";
import isSameOrAfter from "dayjs/plugin/isSameOrAfter";
import isSameOrBefore from "dayjs/plugin/isSameOrBefore";

dayjs.extend(isSameOrAfter);
dayjs.extend(isSameOrBefore);

const buildingList = ["Manoir", "Auberge", "Gareyne", "Caserne A", "Caserne B"];

const generateWeekDates = (start, days = 7) => {
  return Array.from({ length: days }, (_, i) =>
    dayjs(start).add(i, "day").format("YYYY-MM-DD")
  );
};

export default function AccommodationPlanner({ accommodationData,
  setAccommodationData,
  startDate,
  setStartDate }) {

  const [form, setForm] = useState({
    building: "Auberge",
    school: "",
    number: "",
    pax: "",
    startDate: "2025-06-23",
    endDate: "2025-06-24",
    color: "#002b7f",
    editIdx: null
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
      color: form.color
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
      color: "#002b7f",
      editIdx: null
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

      {/* Booking Form */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <select
          value={form.building}
          onChange={(e) => setForm({ ...form, building: e.target.value })}
          className="border rounded p-1"
        >
          {buildingList.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <Input
          placeholder="School Name"
          value={form.school}
          onChange={(e) => setForm({ ...form, school: e.target.value })}
        />
        <Input
          placeholder="Booking #"
          value={form.number}
          onChange={(e) => setForm({ ...form, number: e.target.value })}
        />
        <Input
          placeholder="Pax"
          type="number"
          value={form.pax}
          onChange={(e) => setForm({ ...form, pax: e.target.value })}
        />
        <Input
          type="date"
          value={form.startDate}
          onChange={(e) => setForm({ ...form, startDate: e.target.value })}
        />
        <Input
          type="date"
          value={form.endDate}
          onChange={(e) => setForm({ ...form, endDate: e.target.value })}
        />
        <input
          type="color"
          value={form.color}
          onChange={(e) => setForm({ ...form, color: e.target.value })}
        />
        <Button onClick={handleBooking}>
          {form.editIdx !== null ? "Save" : "Add Booking"}
        </Button>
      </div>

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
                  <td className="border p-2 font-bold text-left align-top">
                    {building.building}
                    {building.bookings.map((_, i) => (
                      <div key={i} className="flex gap-2 mt-1">
                        <Button size="sm" onClick={() => handleEdit(bIndex, i)}>Edit</Button>
                        <Button size="sm" variant="destructive" onClick={() => handleDelete(bIndex, i)}>Delete</Button>
                      </div>
                    ))}
                  </td>

                  {/* Booking cells */}
                  {(() => {
                    const cells = [];
                    for (let i = 0; i < weekDates.length; ) {
                      const current = dayjs(weekDates[i]).format("YYYY-MM-DD");

                      const booking = building.bookings.find((b) => {
                        const start = dayjs(b.startDate).format("YYYY-MM-DD");
                        const end = dayjs(b.endDate).format("YYYY-MM-DD");
                        return current >= start && current <= end;
                      });

                      if (booking && current === dayjs(booking.startDate).format("YYYY-MM-DD")) {
                        const span =
                          dayjs(booking.endDate).diff(dayjs(booking.startDate), "day") + 1;

                        cells.push(
                          <td
                            key={i}
                            colSpan={span}
                            className="border p-1"
                            style={{
                              backgroundColor: booking.color,
                              color: "white",
                              fontWeight: "bold",
                              textAlign: "center",
                            }}
                          >
                            <div className="leading-tight">
                              {booking.school}
                              <br />
                              ({booking.number}) {booking.pax}
                            </div>
                          </td>
                        );
                        i += span;
                      } else if (booking) {
                        i++; // skip cells that are covered by colSpan
                      } else {
                        cells.push(<td key={i} className="border p-1" />);
                        i++;
                      }
                    }
                    return cells;
                  })()}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

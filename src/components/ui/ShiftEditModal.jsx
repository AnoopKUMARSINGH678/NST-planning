import React, { useState } from "react";
import classNames from "classnames";

const colorOptions = [
  "bg-yellow-100",
  "bg-blue-100",
  "bg-green-100",
  "bg-orange-100",
  ];


export default function ShiftEditModal({ shift, onClose, onSave }) {
  const [start, setStart] = useState(shift.start);
  const [end, setEnd] = useState(shift.end);
  const [task, setTask] = useState(shift.task);
  const [color, setColor] = useState(shift.color);

  const handleSubmit = () => {
    if (start >= end) {
      alert("Start time must be before end time");
      return;
    }

    onSave({ start, end, task, color });
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-40 z-50 flex justify-center items-center">
      <div className="bg-white p-6 rounded shadow-lg w-[320px]">
        <h2 className="text-lg font-bold mb-4">Edit Shift</h2>

        <label className="block text-sm mb-1">Start Time:</label>
        <input
          type="time"
          value={start || ""}
          onChange={(e) => setStart(e.target.value)}
          className="w-full border p-1 rounded mb-3"
        />

        <label className="block text-sm mb-1">End Time:</label>
        <input
          type="time"
          value={end || ""}
          onChange={(e) => setEnd(e.target.value)}
          className="w-full border p-1 rounded mb-3"
        />

        <label className="block text-sm mb-1">Task:</label>
        <input
          type="text"
          value={task || ""}
          onChange={(e) => setTask(e.target.value)}
          className="w-full border p-1 rounded mb-3"
        />

        <label className="block text-sm mb-1">Color:</label>
        <div className="flex gap-2 mb-4">
          {colorOptions.map((clr) => (
            <div
              key={clr || ""}
              className={classNames("w-6 h-6 rounded border cursor-pointer", clr, {
                "ring-2 ring-black": clr === color,
              })}
              onClick={() => setColor(clr)}
            />
          ))}
        </div>

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="bg-gray-300 px-3 py-1 rounded">Cancel</button>
          <button onClick={handleSubmit} className="bg-blue-600 text-white px-3 py-1 rounded">Save</button>
        </div>
      </div>
    </div>
  );
}

import React, { useState, useRef } from "react";
import { useDroppable } from "@dnd-kit/core";
import dayjs from "dayjs";

export default function ShiftDropZone({
  empIndex,
  day,
  children,
  onCreateShift // ✅ new callback for creating shifts
}) {
  const { setNodeRef } = useDroppable({ id: `${empIndex}-${day}` });
  const [creating, setCreating] = useState(false);
  const dragStartX = useRef(0);

  const handleMouseDown = (e) => {
    if (e.target !== e.currentTarget) return; // avoid triggering on existing shift
    setCreating(true);
    dragStartX.current = e.clientX;
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  };

  const handleMouseMove = (e) => {
    // Optional: Show a temporary visual box while dragging
  };

  const handleMouseUp = (e) => {
    if (!creating) return;
    setCreating(false);
    document.removeEventListener("mousemove", handleMouseMove);
    document.removeEventListener("mouseup", handleMouseUp);

    const diffMinutes = Math.max(
      30,
      Math.round((e.clientX - dragStartX.current) / 5) * 5
    ); // minimum 30 min
    const startMinutes = 9 * 60; // Default 09:00
    const start = dayjs().startOf("day").add(startMinutes, "minute").format("HH:mm");
    const end = dayjs()
      .startOf("day")
      .add(startMinutes + diffMinutes, "minute")
      .format("HH:mm");

    onCreateShift(empIndex, day, { start, end, task: "New Shift" });
  };

  return (
    <div
      ref={setNodeRef}
      onMouseDown={handleMouseDown}
      className="p-2 border-l min-h-[80px] flex flex-col gap-1 group"
    >
      {children}
    </div>
  );
}

import React from "react";
import { useDraggable } from "@dnd-kit/core";
import classNames from "classnames";
import { GripVertical, Trash2 } from "lucide-react";

export default function DraggableShiftCard({
  shift,
  empIndex,
  day,
  shiftIndex,
  onEdit,
  onDelete
}) {
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `${empIndex}-${day}-${shiftIndex}`,
    data: { type: "shift", empIndex, day, shiftIndex }
  });

  const bgColor = shift.color || "bg-white";
  const borderColor = shift.color
    ? shift.color.replace("bg-", "border-")
    : "border-gray-300";

  return (
    <div
      className={classNames(
        "flex items-center text-sm text-black rounded px-1 py-0.5 shadow-sm min-h-[38px] relative group",
        "border border-gray-300 border-l-4",
        bgColor,
        borderColor
      )}
    >
      {/* Drag Handle */}
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        className="cursor-grab pr-1 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        title="Drag"
      >
        <GripVertical size={14} />
      </div>

      {/* Shift Info */}
      <div
        title={shift?.meta?.building || shift.building || ""} 
        className="flex flex-col w-full cursor-pointer justify-center"
        onClick={(e) => {
          e.stopPropagation();
          onEdit();
        }}
      >
        <div className="font-semibold text-xs leading-tight whitespace-nowrap">
          {shift.start} – {shift.end}
        </div>
        <div className="text-[10px] text-gray-700 truncate leading-tight">
          {shift.task}
        </div>
      </div>

      {/* Delete Button (hidden until hover) */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        className="ml-2 text-red-500 hover:text-red-700 opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        title="Delete Shift"
      >
        <Trash2 size={12} />
      </button>
    </div>
  );
}

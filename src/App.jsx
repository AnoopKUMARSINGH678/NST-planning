// src/App.jsx (enhanced layout with sticky planner support)
import WeeklyPlanner from "./components/WeeklyPlanner";
import PDFExportPlanner from "./components/PDFExportPlanner";
import MasterPlanner from "./components/MasterPlanner";
import React, { useState, useEffect, useCallback } from "react";
import AccommodationPlanner from "./components/AccommodationPlanner";

const defaultShift = () => ({ start: "", end: "", task: "", color: "#FFFFFF" });
const defaultDay = () => ({
  morning: defaultShift(),
  afternoon1: defaultShift(),
  afternoon2: defaultShift(),
  evening: defaultShift(),
});
const defaultEmployee = (name = "", color = "#FFD6E8") => ({
  name,
  color,
  week: Array.from({ length: 7 }, defaultDay),
  isCollapsed: false,
});

export default function App() {
  const buildingList = ["Manoir", "Auberge", "Gareyne", "Caserne A", "Caserne B"];
  const [startDate, setStartDate] = useState("2025-06-23");

  const [accommodationData, setAccommodationData] = useState(() => {
    const saved = localStorage.getItem("accommodationData");
    if (saved) return JSON.parse(saved);
    return buildingList.map((b) => ({ building: b, bookings: [] }));
  });

  const [employees, setEmployees] = useState(() => {
    const saved = localStorage.getItem("plannerData");
    return saved
      ? JSON.parse(saved)
      : Array.from({ length: 5 }, (_, i) => defaultEmployee(`Employee ${i + 1}`));
  });

  const [history, setHistory] = useState([]);
  const [future, setFuture] = useState([]);
  const [lastAction, setLastAction] = useState(null);

  const clone = (data) => JSON.parse(JSON.stringify(data));

  const updateEmployees = (newEmployees, reason = "Update") => {
    setHistory((prev) => [...prev, clone(employees)]);
    setEmployees(clone(newEmployees));
    setFuture([]);
    setLastAction(reason);
  };

  const resetAll = () => {
    if (window.confirm("Are you sure you want to reset all planning data?")) {
      const initialEmployees = Array.from({ length: 5 }, (_, i) => defaultEmployee(`Employee ${i + 1}`));
      const initialAccommodation = buildingList.map((b) => ({ building: b, bookings: [] }));
      setEmployees(initialEmployees);
      setAccommodationData(initialAccommodation);
      setStartDate("2025-06-23"); // or dayjs().startOf("week").format("YYYY-MM-DD")
      setHistory([]);
      setFuture([]);
      setLastAction("Reset");
    }
  };
  

  const undo = useCallback(() => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setFuture((f) => [clone(employees), ...f]);
    setEmployees(previous);
    setLastAction("Undo");
  }, [employees, history]);

  const redo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture(future.slice(1));
    setHistory((h) => [...h, clone(employees)]);
    setEmployees(next);
    setLastAction("Redo");
  }, [employees, future]);

  useEffect(() => {
    localStorage.setItem("plannerData", JSON.stringify(employees));
  }, [employees]);

  useEffect(() => {
    localStorage.setItem("accommodationData", JSON.stringify(accommodationData));
  }, [accommodationData]);

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "z") {
        e.preventDefault();
        undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, redo]);

  const weekDays = [
    "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"
  ];

  return (
    <div className="h-screen overflow-hidden bg-white">
      <div className="h-full flex flex-col gap-4 p-4">
        {/* Toolbar */}
        <div className="flex gap-2 items-center">
          <button onClick={undo} disabled={history.length === 0} className="bg-gray-200 px-3 py-1 rounded">
            Undo (Ctrl+Z)
          </button>
          <button onClick={redo} disabled={future.length === 0} className="bg-gray-200 px-3 py-1 rounded">
            Redo (Ctrl+Y)
          </button>
          <button onClick={resetAll} className="bg-red-500 text-white px-3 py-1 rounded hover:bg-red-600">
            Reset
          </button>
          {lastAction && (
            <span className="ml-4 text-sm text-gray-600">Last: {lastAction}</span>
          )}
        </div>

        

        {/* Scrollable content */}
        <div className="flex-1 overflow-auto border rounded-xl shadow-lg bg-white p-4">
          <AccommodationPlanner
            accommodationData={accommodationData}
            setAccommodationData={setAccommodationData}
            startDate={startDate}
            setStartDate={setStartDate}
          />
          <WeeklyPlanner
            employees={employees}
            setEmployees={updateEmployees}
            accommodationData={accommodationData}
            startDate={startDate}
          />
          <MasterPlanner
            employees={employees}
            weekDays={weekDays}
            accommodationData={accommodationData}
          />
        </div>
      </div>
    </div>
  );
}

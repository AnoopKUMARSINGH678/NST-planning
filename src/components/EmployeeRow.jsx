export default function EmployeeRow({ employee, onColorChange, index }) {
  return (
    <tr style={{ backgroundColor: employee.color }}>
      <td className="p-2">
        <div className="flex flex-col items-center">
          <input
            type="text"
            value={employee.name}
            className="border rounded px-1 text-center"
          />
          <input
            type="color"
            value={employee.color}
            onChange={(e) => onColorChange(index, e.target.value)}
            className="mt-1"
          />
        </div>
      </td>
      {employee.week.map((day, i) => (
        <td key={i}>
          {Object.keys(day).map((shift) => (
            <div key={shift}>{shift}: {day[shift].start}–{day[shift].end}</div>
          ))}
        </td>
      ))}
      <td>0h 0m</td>
    </tr>
  );
}

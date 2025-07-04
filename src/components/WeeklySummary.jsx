export default function WeeklySummary({ employees }) {
  return (
    <tr className="bg-gray-200">
      <td>Summary</td>
      {Array(7).fill(null).map((_, i) => (
        <td key={i}>-</td>
      ))}
      <td>-</td>
    </tr>
  );
}

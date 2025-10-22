// src/utils/employeeUtils.js

import { calculateMinutes } from "./timeUtils";


export const enrichEmployeeContractInfo = (employee) => {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  
  const workedMinutes = days.reduce((sum, day) => {
    const shifts = employee.shifts?.[day] || [];
    return (
      sum +
      shifts.reduce((s, shift) => {
        if (!shift.start || !shift.end) return s;
        return s + calculateMinutes(shift.start, shift.end);
      }, 0)
    );
  }, 0);

  const weeklyContractMinutes = (employee.contractHours || 0) * 60;

  const totalContractMinutes = employee.role === "Temporary"
    ? weeklyContractMinutes * (employee.contractDuration || 1) * 4 // approx. weeks per month
    : weeklyContractMinutes * 4; // Monthly view for permanent

  const remaining = totalContractMinutes - workedMinutes;
  const exceeded = workedMinutes - totalContractMinutes;

  return {
    ...employee,
    workedMinutes,
    totalContractMinutes,
    contractRemaining: remaining > 0 ? remaining : 0,
    contractExceeded: exceeded > 0 ? exceeded : 0
  };
};

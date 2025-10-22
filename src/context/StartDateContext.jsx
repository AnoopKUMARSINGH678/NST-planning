import React, { createContext, useContext, useState } from "react";

const StartDateContext = createContext();

export const StartDateProvider = ({ children }) => {
  const [startDate, setStartDate] = useState(() => {
    const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
    return today;
  });

  return (
    <StartDateContext.Provider value={{ startDate, setStartDate }}>
      {children}
    </StartDateContext.Provider>
  );
};

export const useStartDate = () => useContext(StartDateContext);

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";
import CustomThemeProvider from "./context/ThemeContext"; // ✅ renamed

// ✅ MUI Setup
import { ThemeProvider, createTheme } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import { StartDateProvider } from "./context/StartDateContext";


// ✅ Optional: you can customize this theme
const theme = createTheme({
  palette: {
    mode: "light", // static mode, can enhance later to sync with Tailwind
    primary: {
      main: "#1976d2",
    },
    secondary: {
      main: "#9c27b0",
    },
  },
});

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <CustomThemeProvider>
        <StartDateProvider> {/* ✅ Add this wrapper here */}
          <App />
        </StartDateProvider>
      </CustomThemeProvider>
    </ThemeProvider>
  </React.StrictMode>
);


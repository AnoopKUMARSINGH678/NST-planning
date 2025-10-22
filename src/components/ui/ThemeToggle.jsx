import { useContext } from "react";
import { ThemeContext } from "../../context/ThemeContext";
import { Brightness4, Brightness7 } from "@mui/icons-material";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";

export default function ThemeToggle() {
  const { darkMode, setDarkMode } = useContext(ThemeContext);

  return (
    <Tooltip title="Toggle Theme">
      <IconButton
        onClick={() => setDarkMode(!darkMode)}
        color="inherit"
        sx={{
          ml: 2,
          border: "1px solid rgba(255,255,255,0.2)",
          borderRadius: "50%",
        }}
      >
        {darkMode ? <Brightness7 /> : <Brightness4 />}
      </IconButton>
    </Tooltip>
  );
}

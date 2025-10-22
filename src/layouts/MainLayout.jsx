// src/layouts/MainLayout.jsx
import ThemeToggle from "../components/ui/ThemeToggle";
import React from "react";
import {
  AppBar,
  Toolbar,
  Typography,
  Box,
  Button,
  Menu,
  MenuItem,
  IconButton
} from "@mui/material";
import MenuIcon from "@mui/icons-material/Menu";


const sections = [
  "Accommodation",
  "Deputy View",
  "Settings"
];

export default function MainLayout({ activeSection, setActiveSection, children }) {
  const [anchorEl, setAnchorEl] = React.useState(null);

  const handleMenuClick = (event) => {
    setAnchorEl(event.currentTarget);
  };

  const handleMenuClose = (section) => {
    setAnchorEl(null);
    if (section) setActiveSection(section);
  };

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <AppBar position="static" color="primary" sx={{ px: 2 }}>
        <Toolbar sx={{ display: "flex", justifyContent: "space-between" }}>
          {/* Left side: App title */}
          <Typography variant="h6">Weekly Staff Planner</Typography>

          {/* Right side: Desktop Navigation */}
          <Box sx={{ display: { xs: "none", md: "flex" }, gap: 1, alignItems: "center" }}>
            {sections.map((section) => (
              <Button
                key={section}
                onClick={() => setActiveSection(section)}
                sx={{
                  borderRadius: "9999px",
                  textTransform: "none",
                  fontWeight: 500,
                  px: 2.5,
                  py: 1,
                  bgcolor: activeSection === section ? "white" : "transparent",
                  color: activeSection === section ? "primary.main" : "#e0e0e0",
                  boxShadow: activeSection === section ? 2 : "none",
                  "&:hover": {
                    bgcolor: activeSection === section ? "white" : "rgba(255, 255, 255, 0.1)",
                  },
                }}
              >
                {section}
              </Button>
            ))}

            {/* Theme Toggle */}
            <ThemeToggle />

          </Box>

          {/* Mobile Menu */}
          <Box sx={{ display: { xs: "block", md: "none" } }}>
            <IconButton color="inherit" onClick={handleMenuClick}>
              <MenuIcon />
            </IconButton>
            <Menu
              anchorEl={anchorEl}
              open={Boolean(anchorEl)}
              onClose={() => handleMenuClose(null)}
            >
              {sections.map((section) => (
                <MenuItem key={section} onClick={() => handleMenuClose(section)}>
                  {section}
                </MenuItem>
              ))}
        
            </Menu>
          </Box>
        </Toolbar>
      </AppBar>

      {/* Main content area */}
      <Box
        sx={{ flexGrow: 1, p: 3 }}
        className="bg-background text-foreground transition-colors"
      >
        {children}
      </Box>
    </Box>
  );
}

// src/components/ShiftTemplateDialog.jsx
import React, { useState } from "react";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Tabs,
  Tab,
  Box,
  Typography,
} from "@mui/material";
import { shiftTemplates } from "../../constants/shiftTemplates";
import { buildingColorMap } from "../../constants/buildingColors";




function TabPanel({ children, value, index }) {
  return (
    <div hidden={value !== index}>
      {value === index && <Box p={2}>{children}</Box>}
    </div>
  );
}

export default function ShiftTemplateDialog({ open, onClose, onSelectTemplate }) {
  const [tabIndex, setTabIndex] = useState(0);

  const [customShifts, setCustomShifts] = useState(() => {
    const saved = localStorage.getItem("customShifts");
    return saved ? JSON.parse(saved) : [];
  });

  const [customStart, setCustomStart] = useState("09:00");
  const [customEnd, setCustomEnd] = useState("17:00");
  const [customTask, setCustomTask] = useState("");
  const [customColor, setCustomColor] = useState("bg-muted");

  const colorOptions = Array.from(
    new Set(
      Object.values(buildingColorMap).map((entry) => entry.tailwind)
    )
  );
  
  const categories = [...Object.keys(shiftTemplates), "Custom"];

      return (
      <Dialog
        open={open}
        onClose={onClose}
        maxWidth="xs" // ✅ narrower
        PaperProps={{
          style: {
            borderRadius: 12,
            padding: "4px 8px", // ✅ reduces padding
          },
        }}
      >

      <DialogTitle>Select a Shift</DialogTitle>
      <DialogContent dividers>
        <Tabs value={tabIndex} onChange={(e, i) => setTabIndex(i)} variant="scrollable">
          {categories.map((cat) => (
            <Tab label={cat} key={cat} />
          ))}
        </Tabs>

        {categories.map((cat, i) => (
          <TabPanel key={cat} value={tabIndex} index={i}>
            {cat === "Custom" ? (
              <>
                {/* Existing saved custom shifts */}
                {customShifts.map((template, idx) => (
                <Box
                  key={idx}
                  p={1}
                  m={0.5}
                  bgcolor="grey.100"
                  borderRadius={1}
                  display="flex"
                  justifyContent="space-between"
                  alignItems="center"
                >
                  <Box
                    sx={{ cursor: "pointer", flex: 1 }}
                    onClick={() => onSelectTemplate(template)}
                  >
                    <Typography fontWeight="bold">{template.label}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {template.task}
                    </Typography>
                  </Box>
                  <Button
                    color="error"
                    size="small"
                    onClick={() => {
                      const updated = customShifts.filter((_, i) => i !== idx);
                      setCustomShifts(updated);
                      localStorage.setItem("customShifts", JSON.stringify(updated));
                    }}
                  >
                    Delete
                  </Button>
                </Box>
              ))}


                {/* New shift form */}
                <Box mt={2} display="flex" flexDirection="column" gap={2}>
                  <input type="time" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
                  <input type="time" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
                  <input
                    type="text"
                    placeholder="Task (e.g. Cleaning)"
                    value={customTask}
                    onChange={(e) => setCustomTask(e.target.value)}
                  />
                 <div className="flex gap-2 flex-wrap mt-1 mb-2">
                  {colorOptions.map((color) => (
                    <div
                      key={color}
                      className={`w-8 h-8 rounded cursor-pointer border-2 ${
                        customColor === color ? "border-black" : "border-transparent"
                      } ${color}`}
                      onClick={() => setCustomColor(color)}
                      title={color}
                    />
                  ))}
                </div>

                <Button
                  variant="contained"
                  onClick={() => {
                    // Auto-detect category
                    let category = "Custom";
                    if (/changeover/i.test(customTask)) category = "Changeover";
                    else if (/dinner/i.test(customTask)) category = "Dinner";
                    else if (/escort/i.test(customTask)) category = "Tour";

                    const newShift = {
                      label: `${customStart}–${customEnd} ${customTask}`,
                      start: customStart,
                      end: customEnd,
                      task: customTask,
                      color: customColor,
                      category
                    };

                    const updated = [...customShifts, newShift];
                    setCustomShifts(updated);
                    localStorage.setItem("customShifts", JSON.stringify(updated));

                    onSelectTemplate(newShift); // instantly apply
                  }}
                >
                  Add and Use Shift
                </Button>

                </Box>
              </>
            ) : (
              shiftTemplates[cat].map((template) => (
                <Box
                  key={template.label}
                  p={0.5}
                  m={0.5}
                  bgcolor="grey.100"
                  borderRadius={1}
                  onClick={() => onSelectTemplate(template)}
                  sx={{ cursor: "pointer", "&:hover": { backgroundColor: "grey.200" } }}
                >
                  <Typography fontWeight="bold">{template.label}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {template.task}
                  </Typography>
                </Box>
              ))
            )}
          </TabPanel>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
      </DialogActions>
    </Dialog>
  );
}

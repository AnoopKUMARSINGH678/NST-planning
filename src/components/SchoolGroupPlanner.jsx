import React, { useState } from "react";
import {
  Box,
  Button,
  TextField,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Paper,
  Typography,
  MenuItem,
  Select
} from "@mui/material";
import { Delete, Add } from "@mui/icons-material";

const initialGroup = {
  schoolName: "",
  arrival: "",
  departure: "",
  visit: "",
  meals: { breakfast: "", dinner: "" },
  stayDates: { start: "", end: "" },
  building: ""
};

const buildingOptions = ["Manoir", "Auberge", "Gareyne", "Caserne A", "Caserne B"];

const SchoolGroupPlanner = ({ schoolGroups, setSchoolGroups }) => {
  const handleChange = (index, field, value) => {
    const updated = [...schoolGroups];
    updated[index][field] = value;
    setSchoolGroups(updated);
  };

  const handleMealChange = (index, meal, value) => {
    const updated = [...schoolGroups];
    updated[index].meals[meal] = value;
    setSchoolGroups(updated);
  };

  const handleStayDateChange = (index, type, value) => {
    const updated = [...schoolGroups];
    updated[index].stayDates[type] = value;
    setSchoolGroups(updated);
  };

  const addGroup = () => {
    setSchoolGroups([...schoolGroups, { ...initialGroup }]);
  };

  const deleteGroup = (index) => {
    const updated = [...schoolGroups];
    updated.splice(index, 1);
    setSchoolGroups(updated);
  };

  return (
    <Box component={Paper} p={2} mt={2}>
      <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
        <Typography variant="h6">🏫 School Group Planner</Typography>
        <Button variant="contained" startIcon={<Add />} onClick={addGroup}>
          Add Group
        </Button>
      </Box>

      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>School</TableCell>
            <TableCell>Building</TableCell>
            <TableCell>Arrival</TableCell>
            <TableCell>Departure</TableCell>
            <TableCell>Breakfast</TableCell>
            <TableCell>Dinner</TableCell>
            <TableCell>Visit</TableCell>
            <TableCell>Start Date</TableCell>
            <TableCell>End Date</TableCell>
            <TableCell></TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {schoolGroups.map((group, idx) => (
            <TableRow key={idx}>
              <TableCell>
                <TextField
                  size="small"
                  value={group.schoolName}
                  onChange={(e) => handleChange(idx, "schoolName", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <Select
                  size="small"
                  value={group.building}
                  onChange={(e) => handleChange(idx, "building", e.target.value)}
                  displayEmpty
                >
                  <MenuItem value="">Select</MenuItem>
                  {buildingOptions.map((b) => (
                    <MenuItem key={b} value={b}>
                      {b}
                    </MenuItem>
                  ))}
                </Select>
              </TableCell>
              <TableCell>
                <TextField
                  type="time"
                  size="small"
                  value={group.arrival}
                  onChange={(e) => handleChange(idx, "arrival", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <TextField
                  type="time"
                  size="small"
                  value={group.departure}
                  onChange={(e) => handleChange(idx, "departure", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <TextField
                  type="time"
                  size="small"
                  value={group.meals.breakfast}
                  onChange={(e) => handleMealChange(idx, "breakfast", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <TextField
                  type="time"
                  size="small"
                  value={group.meals.dinner}
                  onChange={(e) => handleMealChange(idx, "dinner", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <TextField
                  size="small"
                  value={group.visit}
                  onChange={(e) => handleChange(idx, "visit", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <TextField
                  type="date"
                  size="small"
                  value={group.stayDates.start}
                  onChange={(e) => handleStayDateChange(idx, "start", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <TextField
                  type="date"
                  size="small"
                  value={group.stayDates.end}
                  onChange={(e) => handleStayDateChange(idx, "end", e.target.value)}
                />
              </TableCell>
              <TableCell>
                <IconButton onClick={() => deleteGroup(idx)} color="error">
                  <Delete />
                </IconButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
};

export default SchoolGroupPlanner;

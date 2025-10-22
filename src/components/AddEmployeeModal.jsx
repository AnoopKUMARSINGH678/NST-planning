import React, { useEffect, useState } from "react";
import {
  Dialog, DialogTitle, DialogContent, DialogActions,
  Button, TextField, MenuItem
} from "@mui/material";
import { PhotoCamera } from "@mui/icons-material";

export default function AddEmployeeModal({
  open,
  onClose,
  onSave,
  mode = "add",                 // "add" | "edit"
  initialEmployee = null        // when editing
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("Permanent");
  const [contractHours, setContractHours] = useState(35);
  const [contractDuration, setContractDuration] = useState(1);
  const [avatarFile, setAvatarFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [uploading, setUploading] = useState(false);

  // Pre-fill on edit; reset on add
  useEffect(() => {
    if (!open) return;
    if (mode === "edit" && initialEmployee) {
      setName(initialEmployee.name || "");
      setRole(initialEmployee.role || "Permanent");
      setContractHours(
        Number(
          initialEmployee.contractWeeklyHours ??
          initialEmployee.contractHours ??
          35
        )
      );
      setContractDuration(initialEmployee.contractDuration || 1);
      setPreview(initialEmployee.avatar || null);
      setAvatarFile(null);
    } else {
      // add-mode defaults
      setName("");
      setRole("Permanent");
      setContractHours(35);
      setContractDuration(1);
      setPreview(null);
      setAvatarFile(null);
    }
  }, [open, mode, initialEmployee]);

  const handleSave = () => {
    if (!name.trim()) return alert("Please enter a name");

    const payload = {
      // return the mutable fields
      name: name.trim(),
      role,
      avatar: preview || initialEmployee?.avatar || "",
      contractWeeklyHours: Number(contractHours),
      contractHours: Number(contractHours),
      contractDuration: Number(contractDuration),
    };

    // helpful for callers that match by id
    if (mode === "edit" && initialEmployee?.id) {
      payload.id = initialEmployee.id;
    }

    onSave(payload);

    if (mode === "add") {
      // reset only after successful add
      setName("");
      setRole("Permanent");
      setContractHours(35);
      setContractDuration(1);
      setAvatarFile(null);
      setPreview(null);
    }
    onClose();
  };

  const handleAvatarChange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    setUploading(true);
    const dataUrl = await fileToDataUrl(file);
    setAvatarFile(file);
    setPreview(dataUrl); // ✅ persists in localStorage
  } finally {
    setUploading(false);
  }
  };


  const fileToDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);   // base64 data URL
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });


  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{mode === "edit" ? "Edit Employee" : "Add New Employee"}</DialogTitle>
      <DialogContent>
        <TextField
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          fullWidth
          margin="normal"
        />

        <TextField
          label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          select
          fullWidth
          margin="normal"
        >
          <MenuItem value="Permanent">Permanent</MenuItem>
          <MenuItem value="Temporary">Temporary</MenuItem>
        </TextField>

        <TextField
          label="Weekly Contract Hours"
          type="number"
          value={contractHours}
          onChange={(e) => setContractHours(e.target.value)}
          fullWidth
          margin="normal"
          inputProps={{ min: 0, step: 1 }}
        />

        {role === "Temporary" && (
          <TextField
            label="Contract Duration (months)"
            type="number"
            value={contractDuration}
            onChange={(e) => setContractDuration(e.target.value)}
            fullWidth
            margin="normal"
            inputProps={{ min: 1, step: 1 }}
          />
        )}

        {/* Avatar Upload */}
        <div className="mt-4">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            {mode === "edit" ? "Change Avatar" : "Upload Avatar"}
          </label>

          <input
            accept="image/*"
            style={{ display: "none" }}
            id="avatar-upload"
            type="file"
            onChange={handleAvatarChange}
          />

          <label htmlFor="avatar-upload">
            <Button
              variant="outlined"
              color="primary"
              component="span"
              startIcon={<PhotoCamera />}
            >
              Choose File
            </Button>
          </label>

          {preview && (
            <img
              src={preview}
              alt="Preview"
              className="mt-2 w-16 h-16 rounded-full object-cover border"
            />
          )}
        </div>
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button onClick={handleSave} variant="contained" disabled={uploading}>
          {mode === "edit" ? "Save changes" : (uploading ? "Uploading..." : "Add")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

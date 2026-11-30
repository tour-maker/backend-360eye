import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import mongoose from "mongoose";
import CareerRole from "../models/careerRoleModel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, "../../public/uploads/careers-jd");
const OWN = /^\/uploads\/careers-jd\/[\w.-]+$/;

const removeOld = (u) => { if (u && OWN.test(u)) fs.unlink(path.join(DIR, path.basename(u)), () => {}); };
const findRole = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) { res.status(400).json({ success: false, message: "Invalid role" }); return null; }
  const role = await CareerRole.findById(req.params.id);
  if (!role) { res.status(404).json({ success: false, message: "Role not found" }); return null; }
  return role;
};

// PUT /admin/careers/roles/:id/jd  { jdUrl: "https://..." | "" }
export const setRoleJdLink = async (req, res) => {
  try {
    const role = await findRole(req, res);
    if (!role) return undefined;
    let v = String(req.body?.jdUrl ?? "").trim();
    if (v && !OWN.test(v)) {
      if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
      let u;
      try { u = new URL(v); } catch (_e) { u = null; }
      if (!u || !/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return res.status(400).json({ success: false, message: "Enter a valid link starting with https://" });
      v = u.href;
    }
    const old = role.jdUrl;
    role.jdUrl = v;
    await role.save();
    if (old !== v) removeOld(old);
    return res.json({ success: true, role });
  } catch (e) {
    console.error("[CAREERS] jd link failed:", e.message);
    return res.status(500).json({ success: false, message: "Could not save the JD" });
  }
};

// POST /admin/careers/roles/:id/jd  (form field "file", PDF up to 20 MB)
export const uploadRoleJd = (req, res) => {
  fs.mkdirSync(DIR, { recursive: true });
  multer({
    storage: multer.diskStorage({
      destination: (_r, _f, cb) => cb(null, DIR),
      filename: (_r, _f, cb) => cb(null, `jd-${req.params.id}-${Date.now()}.pdf`),
    }),
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
    fileFilter: (_r, file, cb) => {
      const ok = /\.pdf$/i.test(file.originalname) && (/pdf/i.test(file.mimetype) || file.mimetype === "application/octet-stream");
      cb(ok ? null : new Error("Please upload a PDF"), ok);
    },
  }).single("file")(req, res, async (err) => {
    if (err) return res.status(400).json({ success: false, message: err.code === "LIMIT_FILE_SIZE" ? "PDF is too large (max 20 MB)" : err.message });
    if (!req.file) return res.status(400).json({ success: false, message: "Please upload a PDF" });
    try {
      const role = await findRole(req, res);
      if (!role) { fs.unlink(req.file.path, () => {}); return undefined; }
      const old = role.jdUrl;
      role.jdUrl = `/uploads/careers-jd/${req.file.filename}`;
      await role.save();
      removeOld(old);
      return res.json({ success: true, role });
    } catch (e) {
      fs.unlink(req.file.path, () => {});
      console.error("[CAREERS] jd upload failed:", e.message);
      return res.status(500).json({ success: false, message: "Could not save the JD" });
    }
  });
};

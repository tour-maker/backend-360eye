import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import mongoose from "mongoose";
import StreetView from "../models/streetViewModel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, "../../public/uploads/streetview");
const OWN = /^\/uploads\/streetview\/[\w.-]+$/;

const ok = (res, data, code = 200) => res.status(code).json({ success: true, data });
const bad = (res, message, code = 400) => res.status(code).json({ success: false, message });
const removeFile = (u) => { if (u && OWN.test(u)) fs.unlink(path.join(DIR, path.basename(u)), () => {}); };

const cleanLink = (raw) => {
  let v = String(raw == null ? "" : raw).trim();
  if (!v) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = `https://${v}`;
  try {
    const u = new URL(v);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || u.username || u.password) return null;
    return u.href;
  } catch (_e) {
    return null;
  }
};

const upload = multer({
  storage: multer.diskStorage({
    destination: (_r, _f, cb) => { fs.mkdirSync(DIR, { recursive: true }); cb(null, DIR); },
    filename: (_r, file, cb) => cb(null, `sv-${Date.now()}-${Math.round(Math.random() * 1e6)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_r, file, cb) => {
    const good = /\.(jpe?g|png|webp)$/i.test(file.originalname) && /^image\//i.test(file.mimetype);
    cb(good ? null : new Error("Thumbnail must be a JPG, PNG or WebP image"), good);
  },
}).single("thumbnail");

// multipart (with optional "thumbnail" file) or JSON
export const withThumbnail = (req, res, next) =>
  upload(req, res, (err) => {
    if (err) return bad(res, err.code === "LIMIT_FILE_SIZE" ? "Thumbnail is too large (max 8 MB)" : err.message);
    return next();
  });

const shape = (d) => ({
  id: String(d._id), name: d.name, area: d.area || "", type: d.type || "", link: d.link, thumbnail: d.thumbnail || "",
  order: d.order || 0, active: d.active !== false, createdAt: d.createdAt,
});

/* public */
export const listPublicStreetViews = async (_req, res) => {
  try {
    const rows = await StreetView.find({ active: true }).sort({ order: 1, createdAt: -1 }).lean();
    res.set("Cache-Control", "public, max-age=60");
    return ok(res, rows.map(shape));
  } catch (e) {
    console.error("[STREETVIEW] public list failed:", e.message);
    return bad(res, "Could not load", 500);
  }
};

/* admin */
export const listStreetViews = async (_req, res) => {
  try {
    const rows = await StreetView.find().sort({ order: 1, createdAt: -1 }).lean();
    return ok(res, rows.map(shape));
  } catch (e) {
    return bad(res, "Could not load", 500);
  }
};

const fieldsFrom = (b, isNew) => {
  const set = {};
  if (isNew || b.name !== undefined) {
    const name = String(b.name || "").trim().slice(0, 120);
    if (!name) return { error: "Name is required" };
    set.name = name;
  }
  if (b.area !== undefined) set.area = String(b.area || "").trim().slice(0, 120);
  if (b.type !== undefined) set.type = String(b.type || "").trim().slice(0, 60);
  if (isNew || b.link !== undefined) {
    const link = cleanLink(b.link);
    if (!link) return { error: "Enter a valid Street View link (https://...)" };
    set.link = link;
  }
  if (b.order !== undefined && b.order !== "") set.order = Number(b.order) || 0;
  if (b.active !== undefined) set.active = b.active === true || b.active === "true";
  if (b.thumbnailUrl !== undefined && String(b.thumbnailUrl).trim()) {
    const t = cleanLink(b.thumbnailUrl);
    if (!t) return { error: "Thumbnail link is not valid" };
    set.thumbnail = t;
  }
  return { set };
};

export const createStreetView = async (req, res) => {
  const { set, error } = fieldsFrom(req.body || {}, true);
  if (error) { if (req.file) fs.unlink(req.file.path, () => {}); return bad(res, error); }
  if (req.file) set.thumbnail = `/uploads/streetview/${req.file.filename}`;
  try {
    const row = await StreetView.create(set);
    return ok(res, shape(row.toObject()), 201);
  } catch (e) {
    if (req.file) fs.unlink(req.file.path, () => {});
    console.error("[STREETVIEW] create failed:", e.message);
    return bad(res, "Could not save", 500);
  }
};

export const updateStreetView = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Invalid id");
  const { set, error } = fieldsFrom(req.body || {}, false);
  if (error) { if (req.file) fs.unlink(req.file.path, () => {}); return bad(res, error); }
  if (req.file) set.thumbnail = `/uploads/streetview/${req.file.filename}`;
  try {
    const old = await StreetView.findById(req.params.id).lean();
    if (!old) { if (req.file) fs.unlink(req.file.path, () => {}); return bad(res, "Not found", 404); }
    const row = await StreetView.findByIdAndUpdate(req.params.id, { $set: set }, { new: true }).lean();
    if (set.thumbnail && set.thumbnail !== old.thumbnail) removeFile(old.thumbnail);
    return ok(res, shape(row));
  } catch (e) {
    console.error("[STREETVIEW] update failed:", e.message);
    return bad(res, "Could not save", 500);
  }
};

export const deleteStreetView = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Invalid id");
  try {
    const old = await StreetView.findByIdAndDelete(req.params.id).lean();
    if (old) removeFile(old.thumbnail);
    return ok(res, {});
  } catch (e) {
    return bad(res, "Could not delete", 500);
  }
};

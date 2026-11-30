import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import SiteSetting from "../models/siteSettingModel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.resolve(__dirname, "../../public/uploads/site");
const FIELDS = ["aboutVideoUrl", "presentationUrl", "presentationLabel", "googleMapsKey"];
const KINDS = {
  video: { field: "aboutVideoUrl", ext: /^\.(mp4|webm|mov|m4v)$/i, mime: /^video\//i, max: 500 * 1024 * 1024, label: "an MP4/WebM video" },
  presentation: { field: "presentationUrl", ext: /^\.pdf$/i, mime: /pdf/i, max: 150 * 1024 * 1024, label: "a PDF" },
};

const ok = (res, data, code = 200) => res.status(code).json({ success: true, data });
const bad = (res, message, code = 400) => res.status(code).json({ success: false, message });

const get = async () => (await SiteSetting.findById("site").lean()) || { aboutVideoUrl: "", presentationUrl: "", presentationLabel: "View Detailed Presentation", googleMapsKey: "" };
const shape = (s) => ({
  aboutVideoUrl: s.aboutVideoUrl || "",
  presentationUrl: s.presentationUrl || "",
  presentationLabel: s.presentationLabel || "View Detailed Presentation",
  googleMapsKey: s.googleMapsKey || "",
  updatedAt: s.updatedAt || null,
});

// Accepts https://... links and files we uploaded ourselves (/uploads/site/...).
const cleanLink = (raw) => {
  const v = String(raw == null ? "" : raw).trim();
  if (!v) return "";
  if (/^\/uploads\/site\/[\w.-]+$/.test(v)) return v;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || u.username || u.password) return null;
    return u.href;
  } catch (_e) {
    return null;
  }
};

const removeOldUpload = (oldUrl, newUrl) => {
  if (!oldUrl || oldUrl === newUrl || !/^\/uploads\/site\/[\w.-]+$/.test(oldUrl)) return;
  fs.unlink(path.join(UPLOAD_DIR, path.basename(oldUrl)), () => {});
};

/* public */
export const getPublicSiteSettings = async (_req, res) => {
  try {
    res.set("Cache-Control", "public, max-age=60");
    return ok(res, shape(await get()));
  } catch (e) {
    console.error("[SITESETTINGS] public get failed:", e.message);
    return bad(res, "Could not load settings", 500);
  }
};

/* admin */
export const getSiteSettings = async (_req, res) => {
  try {
    return ok(res, shape(await get()));
  } catch (e) {
    return bad(res, "Could not load settings", 500);
  }
};

export const updateSiteSettings = async (req, res) => {
  try {
    const cur = await get();
    const set = {};
    for (const f of FIELDS) {
      if (req.body?.[f] === undefined) continue;
      if (f === "presentationLabel") { set[f] = String(req.body[f] || "").trim().slice(0, 60) || "View Detailed Presentation"; continue; }
      if (f === "googleMapsKey") {
        const k = String(req.body[f] || "").trim();
        if (k && !/^[A-Za-z0-9_-]{20,100}$/.test(k)) return bad(res, "That doesn't look like a Google Maps key");
        set[f] = k;
        continue;
      }
      const v = cleanLink(req.body[f]);
      if (v === null) return bad(res, "Enter a valid link starting with https://");
      set[f] = v;
    }
    const doc = await SiteSetting.findByIdAndUpdate("site", { $set: set }, { new: true, upsert: true, setDefaultsOnInsert: true }).lean();
    for (const f of ["aboutVideoUrl", "presentationUrl"]) if (set[f] !== undefined) removeOldUpload(cur[f], set[f]);
    return ok(res, shape(doc));
  } catch (e) {
    console.error("[SITESETTINGS] update failed:", e.message);
    return bad(res, "Could not save settings", 500);
  }
};

// POST /admin/site-settings/upload/:kind  (kind = video | presentation), form field "file"
export const uploadSiteFile = (req, res) => {
  const kind = KINDS[req.params.kind];
  if (!kind) return bad(res, "Unknown upload type", 404);
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_r, _f, cb) => cb(null, UPLOAD_DIR),
      filename: (_r, file, cb) => cb(null, `${req.params.kind}-${Date.now()}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: kind.max, files: 1 },
    fileFilter: (_r, file, cb) => {
      const good = kind.ext.test(path.extname(file.originalname)) && (kind.mime.test(file.mimetype) || file.mimetype === "application/octet-stream");
      cb(good ? null : new Error(`Please upload ${kind.label}`), good);
    },
  }).single("file");
  upload(req, res, async (err) => {
    if (err) return bad(res, err.code === "LIMIT_FILE_SIZE" ? `File is too large (max ${Math.round(kind.max / 1048576)} MB)` : err.message);
    if (!req.file) return bad(res, `Please upload ${kind.label}`);
    try {
      const cur = await get();
      const url = `/uploads/site/${req.file.filename}`;
      const doc = await SiteSetting.findByIdAndUpdate("site", { $set: { [kind.field]: url } }, { new: true, upsert: true, setDefaultsOnInsert: true }).lean();
      removeOldUpload(cur[kind.field], url);
      return ok(res, shape(doc));
    } catch (e) {
      fs.unlink(req.file.path, () => {});
      console.error("[SITESETTINGS] upload save failed:", e.message);
      return bad(res, "Could not save the upload", 500);
    }
  });
};

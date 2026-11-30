import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import mongoose from "mongoose";
import TourPin from "../models/tourPinModel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_DIR = path.resolve(__dirname, "../../public/uploads/tourlogos");
const OWN_LOGO = /^\/uploads\/tourlogos\/[\w.-]+$/;

// ---- project logos: own upload > client logo (Home page "Our Clients" sliders) > none ----
const STOP = new Set(["group", "realty", "developers", "developer", "india", "limited", "ltd", "corp", "properties", "home", "happy", "the"]);
const pathOf = (u) => String(u || "").replace(/^https?:\/\/[^/]+/i, "").replace(/\/wwwroot/i, "").replace(/\/index\.html?$/i, "").replace(/\/+$/, "").toLowerCase();
let clientCache = { at: 0, list: [] };
const clientLogos = async () => {
  if (Date.now() - clientCache.at < 10 * 60 * 1000) return clientCache.list;
  let list = [];
  try {
    const Slider = mongoose.models.Slider || (await import("../models/sliderModel.js")).default;
    const rows = await Slider.find({ sliderStatus: { $ne: "No" } }).select("title sliderLink clientLogo").lean();
    list = rows.filter((r) => r.clientLogo).map((r) => {
      const toks = String(r.title || "").toLowerCase().match(/[a-z0-9]+/g) || [];
      const word = toks.find((t) => t.length >= 3 && !STOP.has(t)) || "";
      return { path: pathOf(r.sliderLink), word, logo: /^(https?:)?\//.test(r.clientLogo) ? r.clientLogo : `/uploads/sliders/${r.clientLogo}` };
    });
  } catch (e) {
    console.error("[TOURMAP] client logos:", e.message);
  }
  clientCache = { at: Date.now(), list };
  return list;
};
// builder name must start the project name or follow "by" / "-" (so "Iscon Infinity" is not "Infinity Group")
const autoLogo = (pin, list) => {
  const own = pathOf(pin.tourUrl);
  const byUrl = own && list.find((c) => c.path && c.path === own);
  if (byUrl) return byUrl.logo;
  const name = String(pin.name || "").toLowerCase();
  const hit = list.find((c) => c.word && new RegExp(`(^|\\bby\\s+|-\\s*)${c.word}\\b`).test(name));
  return hit ? hit.logo : "";
};

const logoUpload = multer({
  storage: multer.diskStorage({
    destination: (_r, _f, cb) => { fs.mkdirSync(LOGO_DIR, { recursive: true }); cb(null, LOGO_DIR); },
    filename: (_r, file, cb) => cb(null, `logo-${Date.now()}-${Math.round(Math.random() * 1e6)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_r, file, cb) => {
    const good = /\.(jpe?g|png|webp)$/i.test(file.originalname) && /^image\//i.test(file.mimetype);
    cb(good ? null : new Error("Logo must be a PNG, JPG or WebP image"), good);
  },
}).single("logo");
export const withLogo = (req, res, next) =>
  logoUpload(req, res, (err) => (err ? bad(res, err.code === "LIMIT_FILE_SIZE" ? "Logo is too large (max 3 MB)" : err.message) : next()));

const ok = (res, data) => res.json({ success: true, data });
const bad = (res, message, code = 400) => res.status(code).json({ success: false, message });
const PUBLIC_FIELDS = "name area tourUrl thumbnail logo propertyType propertyStatus bhk tags order lat lng accuracy";

// "https://www.google.com/maps/place/.../@21.14,72.77,17z/...!3d21.1402!4d72.7701" / "?q=21.1,72.7" / "21.1, 72.7"
export const coordsFrom = (raw) => {
  const s = decodeURIComponent(String(raw || "").trim());
  const pick = (a, b) => {
    const lat = Number(a), lng = Number(b);
    return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null;
  };
  let m = s.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (m) return pick(m[1], m[2]);
  m = s.match(/[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (m) return pick(m[1], m[2]);
  m = s.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (m) return pick(m[1], m[2]);
  m = s.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (m) return pick(m[1], m[2]);
  return null;
};

// Short share links (maps.app.goo.gl/..., goo.gl/maps/...) have no coordinates: follow them to the full link.
const expandShortLink = async (raw) => {
  let url = String(raw || "").trim();
  if (!/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(url)) return null;
  for (let i = 0; i < 4; i++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    try {
      const r = await fetch(url, { redirect: "manual", signal: ctl.signal });
      const loc = r.headers.get("location");
      if (!loc) return url;
      url = new URL(loc, url).href;
      if (coordsFrom(url)) return url;
    } catch (_e) {
      return null;
    } finally {
      clearTimeout(t);
    }
  }
  return url;
};

export const getPublicTourMap = async (_req, res) => {
  try {
    const pins = await TourPin.find({ hidden: { $ne: true }, lat: { $type: "number" }, lng: { $type: "number" } }).select(PUBLIC_FIELDS).sort({ order: 1, name: 1 }).lean();
    const list = await clientLogos();
    res.set("Cache-Control", "public, max-age=120");
    return ok(res, pins.map(({ _id, ...p }) => ({ id: String(_id), ...p, logo: p.logo || autoLogo(p, list) })));
  } catch (e) {
    console.error("[TOURMAP] public failed:", e.message);
    return bad(res, "Could not load the map", 500);
  }
};

export const getAdminTourMap = async (_req, res) => {
  try {
    const pins = await TourPin.find().sort({ accuracy: 1, name: 1 }).lean();
    const list = await clientLogos();
    return ok(res, pins.map(({ _id, ...p }) => ({ id: String(_id), ...p, autoLogo: autoLogo(p, list) })));
  } catch (e) {
    return bad(res, "Could not load", 500);
  }
};

// PUT /admin/tour-map/:id  { location: "<Google Maps link or lat,lng>" } and/or { hidden: true|false }
export const updateTourPin = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, "Invalid id");
    const set = {};
    if (req.body?.location !== undefined) {
      let c = coordsFrom(req.body.location);
      if (!c) { const full = await expandShortLink(req.body.location); if (full) c = coordsFrom(full); }
      if (!c) { if (req.file) fs.unlink(req.file.path, () => {}); return bad(res, "Paste a Google Maps link with coordinates (open the place, copy the address bar) or type lat, lng"); }
      Object.assign(set, c, { accuracy: "manual" });
    }
    if (req.body?.hidden !== undefined) set.hidden = req.body.hidden === true || req.body.hidden === "true";
    if (req.file) set.logo = `/uploads/tourlogos/${req.file.filename}`;
    else if (req.body?.logo !== undefined) {
      const v = String(req.body.logo || "").trim();
      if (v && !/^https:\/\/[^\s"'<>]+$/i.test(v) && !OWN_LOGO.test(v)) return bad(res, "Logo link must start with https://");
      set.logo = v;
    }
    if (!Object.keys(set).length) return bad(res, "Nothing to change");
    const old = await TourPin.findById(req.params.id).lean();
    if (!old) { if (req.file) fs.unlink(req.file.path, () => {}); return bad(res, "Not found", 404); }
    const pin = await TourPin.findByIdAndUpdate(req.params.id, { $set: set }, { new: true }).lean();
    if (set.logo !== undefined && old.logo && old.logo !== set.logo && OWN_LOGO.test(old.logo)) fs.unlink(path.join(LOGO_DIR, path.basename(old.logo)), () => {});
    const { _id, ...p } = pin;
    return ok(res, { id: String(_id), ...p, autoLogo: autoLogo(p, await clientLogos()) });
  } catch (e) {
    console.error("[TOURMAP] update failed:", e.message);
    return bad(res, "Could not save", 500);
  }
};

// ---- small pin images for the 360 Map: 112px webp made once, then served from disk ----
// GET /public/tour-map/pin?u=<image url>&fit=cover|contain   (only 360eye images)
const PIN_DIR = path.resolve(__dirname, "../../public/uploads/pinthumbs");
const PUBLIC_DIR = path.resolve(__dirname, "../../public");
const making = new Map();
const pinSource = async (raw) => {
  let u;
  try { u = new URL(String(raw || ""), "https://api.360eye.in"); } catch (_e) { return null; }
  if (!/^https?:$/.test(u.protocol) || !/(^|\.)360eye\.in$/i.test(u.hostname)) return null;
  const rel = decodeURIComponent(u.pathname);
  // same file already on this server? read it from disk
  if (/^\/uploads\/[\w./ -]+$/.test(rel) && !rel.includes("..")) {
    const local = path.join(PUBLIC_DIR, rel);
    if (local.startsWith(PUBLIC_DIR) && fs.existsSync(local)) return fs.promises.readFile(local);
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(u.toString(), { redirect: "error", signal: ctl.signal });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length > 25 * 1024 * 1024 ? null : buf;
  } catch (_e) { return null; } finally { clearTimeout(t); }
};
export const pinThumb = async (req, res) => {
  try {
    const raw = String(req.query.u || "").slice(0, 600);
    const fit = req.query.fit === "contain" ? "contain" : "cover";
    if (!raw) return res.status(400).end();
    const name = `${(await import("crypto")).createHash("sha1").update(`${fit}|${raw}`).digest("hex")}.webp`;
    const file = path.join(PIN_DIR, name);
    if (!fs.existsSync(file)) {
      if (!making.has(name)) {
        making.set(name, (async () => {
          const src = await pinSource(raw);
          if (!src) return false;
          const sharp = (await import("sharp")).default;
          fs.mkdirSync(PIN_DIR, { recursive: true });
          const img = sharp(src, { failOn: "none" }).rotate();
          await (fit === "contain"
            ? img.resize(112, 112, { fit: "contain", background: "#ffffff" }).flatten({ background: "#ffffff" })
            : img.resize(112, 112, { fit: "cover" })
          ).webp({ quality: 72 }).toFile(`${file}.tmp`);
          fs.renameSync(`${file}.tmp`, file);
          return true;
        })().catch((e) => { console.error("[TOURMAP] pin image failed:", e.message); return false; }).finally(() => making.delete(name)));
      }
      if (!(await making.get(name)) && !fs.existsSync(file)) return res.status(404).end();
    }
    res.set("Cache-Control", "public, max-age=2592000, immutable");
    res.type("image/webp");
    return res.sendFile(file);
  } catch (e) {
    console.error("[TOURMAP] pin image error:", e.message);
    return res.status(500).end();
  }
};

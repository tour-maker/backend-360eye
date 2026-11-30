// 3D ArchViz: add many images to an album at once - files from the PC and/or image links.
// Links may redirect (short links, Google Drive / Dropbox share links); the image is downloaded and stored here.
import fs from "fs";
import path from "path";
import dns from "dns/promises";
import net from "net";
import { fileURLToPath } from "url";
import multer from "multer";
import Album from "../models/albumModel.js";
import Image from "../models/imageModel.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, "../../public/uploads/images");
const MAX_FILES = 100;
const MAX_BYTES = 25 * 1024 * 1024;
const EXT = { "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/avif": ".avif" };

let seq = 0;
const newName = (ext) => `image-${Date.now()}-${String(++seq % 1000).padStart(3, "0")}-${Math.round(Math.random() * 1e6)}${ext}`;

const upload = multer({
  storage: multer.diskStorage({
    destination: (_r, _f, cb) => { fs.mkdirSync(DIR, { recursive: true }); cb(null, DIR); },
    filename: (_r, file, cb) => cb(null, newName(EXT[file.mimetype] || path.extname(file.originalname).toLowerCase() || ".jpg")),
  }),
  limits: { fileSize: MAX_BYTES, files: MAX_FILES },
  fileFilter: (_r, file, cb) => cb(null, Boolean(EXT[file.mimetype])),
}).array("photos", MAX_FILES);

export const withPhotos = (req, res, next) =>
  upload(req, res, (err) => {
    if (!err) return next();
    const msg = err.code === "LIMIT_FILE_SIZE" ? "One of the images is larger than 25 MB"
      : err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE" ? `Up to ${MAX_FILES} images at a time` : err.message;
    return res.status(400).json({ success: false, message: msg });
  });

// share-page links -> direct image links
const directLink = (raw) => {
  let u;
  try { u = new URL(String(raw).trim()); } catch (_e) { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const drive = u.hostname.endsWith("drive.google.com") && (u.pathname.match(/\/file\/d\/([^/]+)/) || [])[1];
  const driveId = drive || (u.hostname.endsWith("drive.google.com") && u.searchParams.get("id"));
  if (driveId) return `https://drive.google.com/uc?export=download&id=${driveId}`;
  if (/(^|\.)dropbox\.com$/.test(u.hostname)) { u.searchParams.set("dl", "1"); return u.toString(); }
  return u.toString();
};

const privateIp = (ip) => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
};
const safeHost = async (url) => {
  const { hostname } = new URL(url);
  const addrs = await dns.lookup(hostname, { all: true });
  return addrs.length > 0 && !addrs.some((a) => privateIp(a.address));
};

// follow up to 6 redirects ourselves so every hop is checked
const download = async (raw) => {
  let url = directLink(raw);
  if (!url) throw new Error("Not a valid http(s) link");
  for (let hop = 0; hop < 7; hop++) {
    if (!(await safeHost(url))) throw new Error("Link points to a private address");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25000);
    let r;
    try {
      r = await fetch(url, { redirect: "manual", signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (360eye image import)", Accept: "image/*,*/*;q=0.5" } });
    } catch (e) { clearTimeout(timer); throw new Error(e.name === "AbortError" ? "Link took too long" : "Could not reach the link"); }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      clearTimeout(timer);
      url = new URL(r.headers.get("location"), url).toString();
      continue;
    }
    if (!r.ok) { clearTimeout(timer); throw new Error(`Link answered ${r.status}`); }
    const type = String(r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!EXT[type]) { clearTimeout(timer); throw new Error(type.startsWith("text/html") ? "Link opens a web page, not an image" : `Not an image (${type || "unknown type"})`); }
    if (Number(r.headers.get("content-length") || 0) > MAX_BYTES) { clearTimeout(timer); throw new Error("Image is larger than 25 MB"); }
    const chunks = []; let size = 0;
    for await (const c of r.body) {
      size += c.length;
      if (size > MAX_BYTES) { ctl.abort(); clearTimeout(timer); throw new Error("Image is larger than 25 MB"); }
      chunks.push(c);
    }
    clearTimeout(timer);
    fs.mkdirSync(DIR, { recursive: true });
    const name = newName(EXT[type]);
    fs.writeFileSync(path.join(DIR, name), Buffer.concat(chunks));
    return name;
  }
  throw new Error("Too many redirects");
};

// POST /admin/album-images/bulk  (multipart: album, imageStatus, startOrder, imageDescription, urls, photos[])
export const addAlbumImages = async (req, res) => {
  const files = req.files || [];
  const cleanup = () => files.forEach((f) => fs.unlink(f.path, () => {}));
  try {
    const album = await Album.findById(String(req.body.album || "")).lean().catch(() => null);
    if (!album) { cleanup(); return res.status(400).json({ success: false, message: "Choose an album" }); }
    const urls = String(req.body.urls || "").split(/[\r\n]+/).map((u) => u.trim()).filter(Boolean).slice(0, MAX_FILES);
    if (!files.length && !urls.length) return res.status(400).json({ success: false, message: "Add at least one image or link" });
    const status = req.body.imageStatus === "No" ? "No" : "Yes";
    const description = String(req.body.imageDescription || "").slice(0, 1000);
    let order = Number.isFinite(Number(req.body.startOrder)) && String(req.body.startOrder).trim() !== "" ? Number(req.body.startOrder) : null;
    if (order === null) {
      const last = await Image.findOne({ albumName: album._id }).sort({ imageOrder: -1 }).select("imageOrder").lean();
      order = (last && Number(last.imageOrder)) ? Number(last.imageOrder) + 1 : 1;
    }
    const saved = [], failed = [];
    const make = (file, label) => {
      const p = `/uploads/images/${file}`;
      saved.push({ doc: { albumName: album._id, imageStatus: status, imageOrder: order++, thumbPhoto: p, desktopPhoto: p, tabletPhoto: p, mobilePhoto: p, imageDescription: description, projectname: album.albumName || "" }, label });
    };
    files.forEach((f) => make(f.filename, f.originalname));
    for (const u of urls) {
      try { make(await download(u), u); } catch (e) { failed.push({ item: u, reason: e.message }); }
    }
    if (saved.length) await Image.insertMany(saved.map((s) => s.doc));
    return res.json({ success: true, added: saved.length, failed, message: `${saved.length} image${saved.length === 1 ? "" : "s"} added to ${album.albumName}` });
  } catch (e) {
    console.error("[ALBUM-IMAGES]", e);
    cleanup();
    return res.status(500).json({ success: false, message: "Could not add the images" });
  }
};

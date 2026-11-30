import fs from "fs";
import path from "path";
import net from "net";
import dns from "dns/promises";
import crypto from "crypto";
import { fileURLToPath } from "url";
import jwt from "jsonwebtoken";
import multer from "multer";
import mongoose from "mongoose";
import { OAuth2Client } from "google-auth-library";
import { BoardItem, BoardAccess } from "../models/boardModels.js";
import Product from "../models/productModel.js";
import { decryptTourPassword } from "../utils/tourPasswordCrypto.js";

// Link Board - Google sign-in only (no passwords). Only emails on the Board Access list (admin panel) get in.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.resolve(__dirname, "../../public/uploads/board");
const AUD = "360eye-board";
const ok = (res, data, code = 200) => res.status(code).json({ success: true, ...data });
const bad = (res, message, code = 400) => res.status(code).json({ success: false, message });
const isId = (v) => mongoose.Types.ObjectId.isValid(String(v || ""));

// ---------- sign in ----------
export const boardConfig = (_req, res) => ok(res, { clientId: process.env.GOOGLE_CLIENT_ID || null });

export const boardLogin = async (req, res) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) return bad(res, "Google sign-in is not set up on the server", 503);
    const credential = req.body && req.body.credential;
    if (!credential || typeof credential !== "string") return bad(res, "Missing Google sign-in");
    let p;
    try { p = (await new OAuth2Client(clientId).verifyIdToken({ idToken: credential, audience: clientId })).getPayload(); }
    catch (_e) { return bad(res, "Google sign-in could not be verified", 401); }
    if (!p || !p.email || p.email_verified !== true) return bad(res, "Your Google email is not verified", 401);
    const email = String(p.email).toLowerCase();
    const allowed = await BoardAccess.findOne({ email });
    if (!allowed) return bad(res, `${email} does not have access. Ask the admin to add you under Board Access.`, 403);
    await BoardAccess.updateOne({ _id: allowed._id }, { $set: { lastLoginAt: new Date() } });
    const token = jwt.sign({ email, name: p.name || "", picture: p.picture || "" }, process.env.JWT_SECRET, { audience: AUD, expiresIn: "12h" });
    return ok(res, { token, user: { email, name: p.name || "", picture: p.picture || "" } });
  } catch (e) {
    console.error("[BOARD] login failed:", e.message);
    return bad(res, "Sign-in failed", 500);
  }
};

// every board request: valid board token AND the email is still on the list (removing someone locks them out at once)
export const boardAuth = async (req, res, next) => {
  try {
    const h = req.headers.authorization || "";
    if (!h.startsWith("Bearer ")) return bad(res, "Please sign in", 401);
    let d;
    try { d = jwt.verify(h.slice(7), process.env.JWT_SECRET, { audience: AUD }); } catch (_e) { return bad(res, "Please sign in again", 401); }
    if (!(await BoardAccess.exists({ email: d.email }))) return bad(res, "Your access was removed", 403);
    req.boardUser = d;
    return next();
  } catch (e) { return bad(res, "Sign-in check failed", 500); }
};
export const boardMe = (req, res) => ok(res, { user: { email: req.boardUser.email, name: req.boardUser.name, picture: req.boardUser.picture } });

// ---------- tour passwords: only for people signed in on the website (Board Access list) ----------
export const tourPasswords = async (_req, res) => {
  try {
    const rows = await Product.find({ tourPasswordEnabled: true }).select("+tourPasswordEnc _id").lean();
    const passwords = {};
    for (const r of rows) { const pw = r.tourPasswordEnc ? decryptTourPassword(r.tourPasswordEnc) : null; passwords[String(r._id)] = pw || ""; } // "" = protected, but no readable copy (set it again in admin)
    res.set("Cache-Control", "no-store");
    return ok(res, { passwords });
  } catch (e) { console.error("[BOARD] tour passwords:", e.message); return bad(res, "Could not load passwords", 500); }
};

// ---------- link preview (title + thumbnail), with private-address protection on every hop ----------
const privateIp = (ip) => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.") || v.startsWith("::ffff:169.254.");
};
const safeFetch = async (raw, { max = 3 * 1024 * 1024, accept = "text/html,image/*;q=0.9,*/*;q=0.5", ms = 12000 } = {}) => {
  let url = raw;
  for (let hop = 0; hop < 6; hop++) {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) throw new Error("bad protocol");
    const addrs = await dns.lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error("private address");
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    let r;
    try {
      r = await fetch(url, { redirect: "manual", signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 (compatible; 360eyeBoard/1.0; +https://360eye.in)", Accept: accept, "Accept-Language": "en" } });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), url).toString(); continue; }
      if (!r.ok) throw new Error(`status ${r.status}`);
      const reader = r.body.getReader(); const parts = []; let n = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > max) { ctl.abort(); break; } parts.push(value); }
      return { url, type: String(r.headers.get("content-type") || ""), buf: Buffer.concat(parts.map((x) => Buffer.from(x))) };
    } finally { clearTimeout(t); }
  }
  throw new Error("too many redirects");
};
const decode = (s) => String(s || "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_m, d) => String.fromCharCode(+d)).replace(/\s+/g, " ").trim();
const meta = (html, names) => {
  for (const n of names) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*content=["']([^"']+)["']`, "i");
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${n}["']`, "i");
    const m = html.match(re1) || html.match(re2);
    if (m) return decode(m[1]);
  }
  return "";
};
const normUrl = (raw) => {
  let s = String(raw || "").trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && u.hostname.includes(".") ? u.toString() : null; } catch (_e) { return null; }
};
const saveThumb = async (buf) => {
  const sharp = (await import("sharp")).default;
  fs.mkdirSync(DIR, { recursive: true });
  const name = `${Date.now()}-${crypto.randomBytes(5).toString("hex")}.webp`;
  await sharp(buf, { failOn: "none" }).rotate().resize(640, 400, { fit: "cover" }).webp({ quality: 78 }).toFile(path.join(DIR, name));
  return `/uploads/board/${name}`;
};
const thumbFrom = async (imgUrl) => {
  try {
    const r = await safeFetch(imgUrl, { max: 12 * 1024 * 1024, accept: "image/*" });
    if (!/^image\//i.test(r.type) && r.buf.length < 200) return "";
    return await saveThumb(r.buf);
  } catch (_e) { return ""; }
};
// name + thumbnail for a link. Never throws: worst case the name is the web address and the board draws a name tile.
export const preview = async (raw) => {
  const url = normUrl(raw);
  if (!url) return null;
  const u = new URL(url);
  const site = u.hostname.replace(/^www\./, "");
  const fallbackName = decodeURIComponent((u.pathname.split("/").filter(Boolean).pop() || site).replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_+]+/g, " ")).slice(0, 120) || site;
  const out = { url, site, name: fallbackName, thumb: "" };
  // YouTube: fixed thumbnail address
  const yt = (u.hostname.includes("youtube.com") && u.searchParams.get("v")) || (u.hostname === "youtu.be" && u.pathname.slice(1)) || (u.pathname.match(/\/shorts\/([\w-]{6,})/) || [])[1];
  // Google Drive: public files have a thumbnail endpoint
  const drive = u.hostname.endsWith("drive.google.com") && ((u.pathname.match(/\/d\/([\w-]{10,})/) || [])[1] || u.searchParams.get("id"));
  try {
    const r = await safeFetch(url);
    if (/^image\//i.test(r.type)) { out.thumb = await saveThumb(r.buf); return out; }
    const html = r.buf.toString("utf8");
    const title = meta(html, ["og:title", "twitter:title"]) || decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    if (title) out.name = title.slice(0, 200);
    const img = meta(html, ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]);
    if (img) out.thumb = await thumbFrom(new URL(img, r.url).toString());
  } catch (_e) { /* page blocked us: keep the fallback name */ }
  if (!out.thumb && yt) out.thumb = await thumbFrom(`https://i.ytimg.com/vi/${yt}/hqdefault.jpg`);
  if (!out.thumb && drive) out.thumb = await thumbFrom(`https://drive.google.com/thumbnail?id=${drive}&sz=w640`);
  return out;
};

// ---------- items ----------
const shape = (d) => ({ id: String(d._id), kind: d.kind, name: d.name, url: d.url, thumb: d.thumb, site: d.site, parent: d.parent ? String(d.parent) : null, createdAt: d.createdAt });
const pathTo = async (id) => {
  const trail = [];
  let cur = isId(id) ? await BoardItem.findOne({ _id: id, kind: "folder" }).lean() : null;
  for (let i = 0; cur && i < 20; i++) { trail.unshift({ id: String(cur._id), name: cur.name }); cur = cur.parent ? await BoardItem.findById(cur.parent).lean() : null; }
  return trail;
};
export const listItems = async (req, res) => {
  try {
    const parent = isId(req.query.parent) ? new mongoose.Types.ObjectId(String(req.query.parent)) : null;
    const q = String(req.query.q || "").trim();
    const find = q ? { name: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } } : { parent };
    const rows = await BoardItem.find(find).sort({ kind: -1, createdAt: -1 }).limit(1000).lean();
    // folder cards: how many inside + up to 4 thumbnails for the cover
    const folders = rows.filter((r) => r.kind === "folder").map((r) => r._id);
    const inside = folders.length ? await BoardItem.aggregate([
      { $match: { parent: { $in: folders } } }, { $sort: { createdAt: -1 } },
      { $group: { _id: "$parent", count: { $sum: 1 }, thumbs: { $push: "$thumb" } } },
    ]) : [];
    const by = Object.fromEntries(inside.map((x) => [String(x._id), x]));
    const items = rows.map((r) => ({ ...shape(r), ...(r.kind === "folder" ? { count: by[String(r._id)]?.count || 0, covers: (by[String(r._id)]?.thumbs || []).filter(Boolean).slice(0, 4) } : {}) }));
    return ok(res, { items, path: parent ? await pathTo(parent) : [] });
  } catch (e) { console.error("[BOARD] list:", e.message); return bad(res, "Could not load the board", 500); }
};
export const listFolders = async (_req, res) => {
  const rows = await BoardItem.find({ kind: "folder" }).select("name parent").sort({ name: 1 }).lean();
  return ok(res, { folders: rows.map((r) => ({ id: String(r._id), name: r.name, parent: r.parent ? String(r.parent) : null })) });
};
const parentOk = async (p) => (p == null || p === "" ? null : (isId(p) && (await BoardItem.exists({ _id: p, kind: "folder" })) ? p : undefined));
export const addFolder = async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 200);
  if (!name) return bad(res, "Give the folder a name");
  const parent = await parentOk(req.body?.parent);
  if (parent === undefined) return bad(res, "That folder no longer exists");
  const d = await BoardItem.create({ kind: "folder", name, parent, createdBy: req.boardUser.email });
  return ok(res, { item: { ...shape(d.toObject()), count: 0, covers: [] } }, 201);
};
// paste many links at once (one per line / space / comma)
export const addLinks = async (req, res) => {
  try {
    const raw = Array.isArray(req.body?.urls) ? req.body.urls.join("\n") : String(req.body?.urls || "");
    const urls = [...new Set(raw.split(/[\s,]+/).map(normUrl).filter(Boolean))].slice(0, 40);
    if (!urls.length) return bad(res, "Paste at least one web link");
    const parent = await parentOk(req.body?.parent);
    if (parent === undefined) return bad(res, "That folder no longer exists");
    const made = [], failed = [];
    for (let i = 0; i < urls.length; i += 4) {
      const got = await Promise.all(urls.slice(i, i + 4).map((u) => preview(u).catch(() => null)));
      for (let j = 0; j < got.length; j++) {
        const p = got[j];
        if (!p) { failed.push(urls[i + j]); continue; }
        const d = await BoardItem.create({ kind: "link", name: p.name, url: p.url, thumb: p.thumb, site: p.site, parent, createdBy: req.boardUser.email });
        made.push(shape(d.toObject()));
      }
    }
    return ok(res, { items: made, failed }, 201);
  } catch (e) { console.error("[BOARD] add links:", e.message); return bad(res, "Could not add the links", 500); }
};
const descendants = async (id) => {
  const all = [id]; let frontier = [id];
  for (let i = 0; i < 20 && frontier.length; i++) {
    const kids = await BoardItem.find({ parent: { $in: frontier } }).select("_id kind").lean();
    frontier = kids.filter((k) => k.kind === "folder").map((k) => k._id);
    all.push(...kids.map((k) => k._id));
  }
  return all;
};
export const updateItem = async (req, res) => {
  try {
    if (!isId(req.params.id)) return bad(res, "Not found", 404);
    const d = await BoardItem.findById(req.params.id);
    if (!d) return bad(res, "Not found", 404);
    if (req.body?.name !== undefined) { const n = String(req.body.name).trim().slice(0, 200); if (!n) return bad(res, "Name can't be empty"); d.name = n; }
    if (req.body?.parent !== undefined) {
      const p = await parentOk(req.body.parent);
      if (p === undefined) return bad(res, "That folder no longer exists");
      if (p && d.kind === "folder" && (await descendants(d._id)).some((x) => String(x) === String(p))) return bad(res, "A folder can't go inside itself");
      d.parent = p;
    }
    if (req.body?.url !== undefined && d.kind === "link") { const u = normUrl(req.body.url); if (!u) return bad(res, "Not a valid web link"); d.url = u; d.site = new URL(u).hostname.replace(/^www\./, ""); }
    if (req.body?.clearThumb) d.thumb = "";
    await d.save();
    return ok(res, { item: shape(d.toObject()) });
  } catch (e) { console.error("[BOARD] update:", e.message); return bad(res, "Could not save", 500); }
};
export const refreshItem = async (req, res) => {
  if (!isId(req.params.id)) return bad(res, "Not found", 404);
  const d = await BoardItem.findById(req.params.id);
  if (!d || d.kind !== "link") return bad(res, "Not found", 404);
  const p = await preview(d.url);
  if (p) { d.name = p.name || d.name; if (p.thumb) d.thumb = p.thumb; d.site = p.site; await d.save(); }
  return ok(res, { item: shape(d.toObject()) });
};
export const deleteItem = async (req, res) => {
  if (!isId(req.params.id)) return bad(res, "Not found", 404);
  const ids = await descendants(new mongoose.Types.ObjectId(req.params.id));
  const r = await BoardItem.deleteMany({ _id: { $in: ids } });
  return ok(res, { deleted: r.deletedCount });
};
// own thumbnail / cover picture (image file from the PC)
const up = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 }, fileFilter: (_r, f, cb) => cb(null, /^image\//.test(f.mimetype)) }).single("image");
export const uploadThumb = (req, res) => up(req, res, async (err) => {
  try {
    if (err) return bad(res, err.code === "LIMIT_FILE_SIZE" ? "Image is over 15 MB" : "Upload failed");
    if (!req.file) return bad(res, "Choose an image");
    if (!isId(req.params.id)) return bad(res, "Not found", 404);
    const d = await BoardItem.findById(req.params.id);
    if (!d) return bad(res, "Not found", 404);
    d.thumb = await saveThumb(req.file.buffer);
    await d.save();
    return ok(res, { item: shape(d.toObject()) });
  } catch (e) { console.error("[BOARD] thumb:", e.message); return bad(res, "That image could not be read", 400); }
});
// upload pictures and PDFs straight onto the board (each becomes a card that opens the file)
const isPdf = (f) => f.mimetype === "application/pdf" || /\.pdf$/i.test(f.originalname || "");
const upMany = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024, files: 50 }, fileFilter: (_r, f, cb) => cb(null, /^image\//.test(f.mimetype) || isPdf(f)) }).array("images", 50);
export const uploadImages = (req, res) => upMany(req, res, async (err) => {
  try {
    if (err) return bad(res, err.code === "LIMIT_FILE_SIZE" ? "A file is over 40 MB" : "Upload failed");
    const parent = await parentOk(req.body?.parent);
    if (parent === undefined) return bad(res, "That folder no longer exists");
    const sharp = (await import("sharp")).default;
    fs.mkdirSync(DIR, { recursive: true });
    const made = [];
    for (const f of req.files || []) {
      const base = `${Date.now()}-${crypto.randomBytes(5).toString("hex")}`;
      if (isPdf(f)) {
        if (f.buffer.slice(0, 5).toString() !== "%PDF-") continue; // not really a PDF
        fs.writeFileSync(path.join(DIR, `${base}.pdf`), f.buffer);
        const name = String(f.originalname || "Document").replace(/\.pdf$/i, "").slice(0, 200);
        const d = await BoardItem.create({ kind: "link", name, url: `/uploads/board/${base}.pdf`, thumb: "", site: "pdf", parent, createdBy: req.boardUser.email });
        made.push(shape(d.toObject()));
        continue;
      }
      await sharp(f.buffer, { failOn: "none" }).rotate().resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toFile(path.join(DIR, `${base}-full.webp`));
      const thumb = await saveThumb(f.buffer);
      const name = String(f.originalname || "Image").replace(/\.[a-z0-9]{2,5}$/i, "").slice(0, 200);
      const d = await BoardItem.create({ kind: "link", name, url: `/uploads/board/${base}-full.webp`, thumb, site: "uploaded", parent, createdBy: req.boardUser.email });
      made.push(shape(d.toObject()));
    }
    return ok(res, { items: made }, 201);
  } catch (e) { console.error("[BOARD] files:", e.message); return bad(res, "Some files could not be read", 400); }
});

// ---------- admin panel: who may sign in (Super Admin only) ----------
export const listAccess = async (_req, res) => ok(res, { list: await BoardAccess.find().sort({ createdAt: -1 }).lean() });
export const addAccess = async (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, "Enter a valid email");
  const d = await BoardAccess.findOneAndUpdate({ email }, { $set: { note: String(req.body?.note || "").slice(0, 120) }, $setOnInsert: { email, addedBy: req.user?.email || "" } }, { upsert: true, new: true });
  return ok(res, { item: d }, 201);
};
export const removeAccess = async (req, res) => {
  if (!isId(req.params.id)) return bad(res, "Not found", 404);
  await BoardAccess.deleteOne({ _id: req.params.id });
  return ok(res, {});
};

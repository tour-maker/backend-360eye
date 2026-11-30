import mongoose from "mongoose";
import CustomLink from "../models/customLinkModel.js";
import ShortLink, { ShortLinkCounter } from "../models/shortLinkModel.js";
import { siteBase } from "./shortLinkController.js";
import Product from "../models/productModel.js";
import SEO from "../models/seoModel.js";
import { buildQrSvg, qrAvailable } from "../services/qrSvg.js";
import { microQrSvg } from "../services/microQr.js";
import { fetchPreview, previewHtml } from "../services/linkPreview.js";
import { numberHasRule } from "../middlewares/pageRedirect.js";

// Custom codes share ONE number pool with the tour short links, so 360eye.in/57 can never mean two things.
const PREVIEW_BOT_RE =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|facebot|whatsapp|telegram|slack|discord|embedly|pinterest|linkedin|twitter|skype|vkshare|applebot|headless|lighthouse/i;

const parseCode = (raw) => {
  const c = String(raw == null ? "" : raw).trim().replace(/\/+$/, "");
  return /^[0-9]{1,9}$/.test(c) ? String(Number(c)) : null; // "007" -> "7"
};

// Returns a clean absolute http(s) address, or null when it is not acceptable.
export const cleanDestination = (raw) => {
  let v = String(raw == null ? "" : raw).trim();
  if (!v || v.length > 2000) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) {
    if (!/^https?:\/\//i.test(v)) return null; // ftp://, file:// ...
  } else if (/^(javascript|data|mailto|tel|file|ftp|vbscript|blob):/i.test(v)) {
    return null;
  } else {
    v = `https://${v.replace(/^\/+/, "")}`; // "example.com/x" -> https://example.com/x
  }
  let u;
  try {
    u = new URL(v);
  } catch (_e) {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  if (!u.hostname.includes(".")) return null; // no localhost / bare hosts
  // Pointing at one of our own short links would loop forever.
  let own = "";
  try {
    own = new URL(siteBase()).hostname.toLowerCase();
  } catch (_e) {
    /* ignore */
  }
  const h = u.hostname.toLowerCase();
  if ((h === own || h === "360eye.in" || h === "www.360eye.in") && /^\/(\d+|s\/[^/]*)\/?$/.test(u.pathname)) return null;
  return u.href;
};

// Destination inside one of our tours (e.g. 360eye.in/gallery/commercial/zenithicon/files/brochure.pdf):
// use that tour's own name, description and thumbnail from the database.
const escRe = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const absUrl = (v) => (!v ? "" : /^https?:\/\//i.test(v) ? v : `${siteBase()}${String(v).startsWith("/") ? "" : "/"}${v}`);
const isOwnGallery = (url) => {
  try {
    const u = new URL(url);
    const h = u.hostname.toLowerCase();
    return (h === "360eye.in" || h.endsWith(".360eye.in")) && /^\/gallery(\/|$)/i.test(u.pathname);
  } catch (_e) {
    return false;
  }
};
export const tourPreviewFor = async (url) => {
  let u;
  try { u = new URL(url); } catch (_e) { return null; }
  let own = "360eye.in";
  try { own = new URL(siteBase()).hostname; } catch (_e) { /* keep */ }
  const h = u.hostname.toLowerCase();
  if (!(h === own || h === "360eye.in" || h.endsWith(".360eye.in"))) return null;
  let parts;
  try { parts = decodeURIComponent(u.pathname).split("/").filter(Boolean); } catch (_e) { return null; }
  const g = parts.indexOf("gallery");
  if (g < 0 || !parts[g + 1]) return null;
  const file = parts[parts.length - 1];
  const isFile = /\.[a-z0-9]{2,5}$/i.test(file) && !/\.html?$/i.test(file);
  // gallery/<category>/<project>/...: match the project folder (never the category alone, which would
  // pick a random tour of that category). A tour stored directly under gallery/<project>/ is matched too.
  const depth = parts.length - g - 1;
  const minN = depth >= 2 && !/\.[a-z0-9]{2,5}$/i.test(parts[g + 2] || "") ? 2 : 1;
  for (let n = Math.min(depth, 3); n >= minN; n--) {
    const rel = parts.slice(g + 1, g + 1 + n).join("/");
    if (/\.[a-z0-9]{2,5}$/i.test(rel)) continue;
    // one folder deep: only a tour that sits right there (gallery/<x>/index.html), not any tour of category <x>
    const re = n === 1 ? `gallery/${escRe(rel)}/?(index\\.html?)?([?#].*)?$` : `gallery/${escRe(rel)}(/|$)`;
    const tour = await Product.findOne({ tourURL: { $regex: re, $options: "i" } }).lean();
    if (!tour) continue;
    if (tour.productStatus === "No") return null; // hidden tour: never leak its name or picture
    let seo = null;
    try { seo = await SEO.findOne({ pageUrl: { $regex: escRe(rel), $options: "i" } }).lean(); } catch (_e) { seo = null; }
    const name = String(tour.tourName || tour.urlName || "360° Virtual Tour").trim();
    const desc = String((seo && seo.pageDescription) || tour.productSmallDetail || `Explore ${name} in an immersive 360° virtual tour by 360EYE.`).trim();
    const isPdf = /\.pdf$/i.test(file);
    return {
      title: isFile ? `${name} – ${isPdf ? "Brochure (PDF)" : file}` : String((seo && seo.pageTitle) || name).trim(),
      description: isFile ? `${isPdf ? "Download the brochure" : "Open the file"} for ${name}. ${desc}` : desc,
      image: absUrl((seo && seo.thumbnail) || tour.thumbImage) || "",
      siteName: "360EYE",
      type: "website",
      finalUrl: url,
    };
  }
  return null;
};

// Default preview (360eye.in home) and the main pages of our own site, whose HTML is the same for every page.
const DEFAULT_PREVIEW = {
  title: "360EYE | 360 Virtual Tours, 3D Rendering & Real Estate Branding – Surat, India",
  description: "360EYE creates 360° virtual tours, 3D architectural rendering, Google Street View tours and Virtual Reality property presentations that help real estate developers sell faster.",
  siteName: "360EYE",
  type: "website",
};
const OWN_PAGES = {
  "/showcase360": ["Showcase360 – Property Presentation Tool with 360° Virtual Tours & VR | 360EYE", "Interactive 360° virtual tours, VR mode, live floor plans and Google Street View for real estate."],
  "/gallery-showcase360": ["360° Virtual Tour Gallery – Real Estate Projects | 360EYE", "Explore 360° virtual tours of residential, commercial and plotting projects across Gujarat and India."],
  "/3darchvizrendering": ["3D Rendering & Architectural Visualization (Archviz) | 360EYE", "Photorealistic 3D renders, walkthroughs and 360° 3D tours for real estate."],
  "/commercialflims": ["Real Estate Films & Commercial Video Production | 360EYE", "Real estate films, drone shoots and commercial videos by 360EYE, Surat."],
  "/aboutus": ["About 360EYE – Real Estate Branding & 360 Virtual Tour Company, Surat", "Since 2016: 360° virtual tours, 3D rendering, Google Street View and VR for real estate."],
  "/contactus": ["Contact 360EYE – 360 Virtual Tours & 3D Rendering in Surat", "Talk to 360EYE about virtual tours, 3D rendering and real estate branding."],
  "/careers": ["Careers at 360EYE – 3D, Virtual Tour & VR Jobs in Surat", "Open roles in 360° virtual tours, 3D rendering and real estate marketing."],
};
export const previewFor = (url, pv) => {
  const base = siteBase();
  let own = null;
  try {
    const u = new URL(url);
    const host = new URL(base).hostname;
    if (u.hostname === host || u.hostname === "360eye.in" || u.hostname === "www.360eye.in") {
      own = OWN_PAGES[u.pathname.replace(/\/+$/, "") || "/"] || null;
    }
  } catch (_e) { /* ignore */ }
  const p = pv || {};
  return {
    title: (own && own[0]) || p.title || DEFAULT_PREVIEW.title,
    description: (own && own[1]) || p.description || DEFAULT_PREVIEW.description,
    image: p.image || `${base}/social-share.jpg`,
    imageAlt: p.imageAlt || "",
    siteName: p.siteName || DEFAULT_PREVIEW.siteName,
    type: p.type || DEFAULT_PREVIEW.type,
    finalUrl: p.finalUrl || url,
  };
};

/* ------------------------------------------------------------------ public */

// GET /s/:code - mounted BEFORE the tour handler; passes on (next) when the code is not a custom one.
export const openCustomLink = async (req, res, next) => {
  try {
    const code = parseCode(req.params.code);
    if (!code) return next();
    const link = await CustomLink.findOne({ code }).lean();
    if (!link) return next();
    if (!link.active) return res.redirect(302, siteBase());
    const ua = req.get("user-agent") || "";
    const isBot = !ua || PREVIEW_BOT_RE.test(ua);
    res.set("Cache-Control", "no-store"); // the destination can be changed later
    if (!isBot) {
      CustomLink.updateOne({ _id: link._id }, { $inc: { scans: 1 }, $set: { lastScanAt: new Date() } }).catch(() => {});
      return res.redirect(302, link.url);
    }
    // Link previews / search bots: show the DESTINATION page's own title, description and picture,
    // filling anything it lacks with 360EYE's defaults.
    const tp = await tourPreviewFor(link.url).catch(() => null);
    // Our own /gallery/ addresses are tours: if no visible tour matches, use the 360EYE default
    // (the tour viewer's own placeholder page says nothing useful).
    const pv = previewFor(link.url, tp || (isOwnGallery(link.url) ? null : await fetchPreview(link.url)));
    res.set("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(previewHtml(pv, `${siteBase()}/${link.code}`, pv.finalUrl || link.url));
  } catch (e) {
    console.error("[CUSTOMLINK] open failed:", e.message);
    return next();
  }
};

// GET /s/:code/qr.svg?mm=15&style=std|micro
export const customLinkQr = async (req, res, next) => {
  try {
    const code = parseCode(req.params.code);
    if (!code) return next();
    const link = await CustomLink.findOne({ code }).select("_id").lean();
    if (!link) return next();
    const mm = Math.min(200, Number(req.query.mm) || 0);
    const text = `${siteBase()}/${code}`;
    let out = null;
    if (String(req.query.style || "std").toLowerCase() === "micro") out = microQrSvg(text, { mm, level: "L", margin: 2 });
    if (!out) {
      if (!qrAvailable()) return res.status(503).send("QR generator not installed");
      out = buildQrSvg(text, { mm, ec: "L", margin: req.query.margin === undefined ? 2 : Number(req.query.margin) });
    }
    res.set({
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    return res.send(out.svg);
  } catch (e) {
    console.error("[CUSTOMLINK] qr failed:", e.message);
    return res.status(500).send("QR failed");
  }
};

/* ------------------------------------------------------------------- admin */

const ok = (res, data, code = 200) => res.status(code).json({ success: true, status: "success", data });
const bad = (res, message, code = 400) => res.status(code).json({ success: false, status: "error", message });
const BAD_URL = "Enter a valid web address, e.g. https://example.com/page";

const rowOf = (l) => ({
  id: String(l._id),
  name: l.name || "",
  url: l.url,
  code: l.code,
  shortUrl: `${siteBase()}/${l.code}`,
  active: l.active !== false,
  scans: l.scans || 0,
  lastScanAt: l.lastScanAt || null,
  createdAt: l.createdAt,
});

const codeTaken = async (code, exceptId = null) => {
  if (await ShortLink.exists({ code })) return true;
  if (await numberHasRule(code)) return true; // used by a URL Redirection rule like "/10"
  const hit = await CustomLink.findOne({ code }).select("_id").lean();
  return Boolean(hit && String(hit._id) !== String(exceptId));
};
const bumpCounterTo = (n) => ShortLinkCounter.updateOne({ _id: "code" }, { $max: { seq: n } }, { upsert: true });
const nextFreeCode = async () => {
  for (let i = 0; i < 50; i++) {
    const c = await ShortLinkCounter.findOneAndUpdate({ _id: "code" }, { $inc: { seq: 1 } }, { new: true, upsert: true });
    const code = String(c.seq);
    if (!(await codeTaken(code))) return code;
  }
  throw new Error("Could not allocate a code");
};

export const listCustomLinks = async (_req, res) => {
  try {
    const links = await CustomLink.find().sort({ createdAt: -1 }).lean();
    return ok(res, { base: siteBase(), qrReady: qrAvailable(), links: links.map(rowOf) });
  } catch (e) {
    console.error("[CUSTOMLINK] list failed:", e.message);
    return bad(res, "Could not load custom QR codes", 500);
  }
};

export const createCustomLink = async (req, res) => {
  try {
    const url = cleanDestination(req.body?.url);
    if (!url) return bad(res, BAD_URL);
    const name = String(req.body?.name || "").trim().slice(0, 120);
    let code = null;
    if (req.body?.code !== undefined && String(req.body.code).trim() !== "") {
      code = parseCode(req.body.code);
      if (!code || code === "0") return bad(res, "The number must be digits only, like 57");
      if (await codeTaken(code)) return bad(res, `Number ${code} is already used`, 409);
      await bumpCounterTo(Number(code));
    }
    for (let i = 0; i < 5; i++) {
      try {
        const link = await CustomLink.create({ code: code || (await nextFreeCode()), name, url });
        return ok(res, rowOf(link.toObject ? link.toObject() : link), 201);
      } catch (e) {
        if (e.code !== 11000) throw e;
        if (code) return bad(res, `Number ${code} is already used`, 409);
      }
    }
    return bad(res, "Could not allocate a number, please try again", 500);
  } catch (e) {
    console.error("[CUSTOMLINK] create failed:", e.message);
    return bad(res, "Could not create the QR", 500);
  }
};

export const updateCustomLink = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return bad(res, "Invalid id");
    const link = await CustomLink.findById(id).lean();
    if (!link) return bad(res, "Not found", 404);
    const set = {};
    if (req.body?.name !== undefined) set.name = String(req.body.name || "").trim().slice(0, 120);
    if (req.body?.active !== undefined) set.active = Boolean(req.body.active);
    if (req.body?.url !== undefined) {
      const url = cleanDestination(req.body.url);
      if (!url) return bad(res, BAD_URL);
      set.url = url;
    }
    if (req.body?.code !== undefined) {
      const code = parseCode(req.body.code);
      if (!code || code === "0") return bad(res, "The number must be digits only, like 57");
      if (code !== link.code) {
        if (await codeTaken(code, id)) return bad(res, `Number ${code} is already used`, 409);
        set.code = code;
        await bumpCounterTo(Number(code));
      }
    }
    if (Object.keys(set).length) await CustomLink.updateOne({ _id: link._id }, { $set: set });
    return ok(res, rowOf({ ...link, ...set }));
  } catch (e) {
    console.error("[CUSTOMLINK] update failed:", e.message);
    return bad(res, "Could not update", e.code === 11000 ? 409 : 500);
  }
};

export const deleteCustomLink = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return bad(res, "Invalid id");
    await CustomLink.deleteOne({ _id: id });
    return ok(res, {});
  } catch (e) {
    console.error("[CUSTOMLINK] delete failed:", e.message);
    return bad(res, "Could not delete", 500);
  }
};

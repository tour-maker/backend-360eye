import mongoose from "mongoose";
import Product from "../models/productModel.js";
import SEO from "../models/seoModel.js";
import ShortLink, { ShortLinkCounter } from "../models/shortLinkModel.js";
import { buildQrSvg, qrAvailable } from "../services/qrSvg.js";
import { microQrSvg } from "../services/microQr.js";

const isProdEnv = () => ["production", "prod"].includes(String(process.env.NODE_ENV || "").toLowerCase());
// Public address the short links live on (the website, not the API).
export const siteBase = () =>
  String(process.env.SHORT_LINK_BASE || (isProdEnv() ? "https://360eye.in" : "https://stagewebsite.360eye.in")).replace(/\/+$/, "");

const PREVIEW_BOT_RE =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|facebot|whatsapp|telegram|slack|discord|embedly|pinterest|linkedin|twitter|skype|vkshare|redditbot|applebot|google-structured|lighthouse|headless|mediapartners|bingpreview/i;

const esc = (v = "") =>
  String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const escRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const clean = (v) => (v == null ? "" : String(Array.isArray(v) ? v.join(", ") : v).trim());

const parseCode = (raw) => {
  const c = String(raw || "").replace(/\/+$/, "");
  return /^[0-9]{1,9}$/.test(c) ? String(Number(c)) : null; // "007" -> "7"
};

// Same public address the website uses for a tour: <site>/gallery/<path after "gallery/">
const galleryRelPath = (url) => {
  if (!url || typeof url !== "string") return null;
  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch (_e) {
    /* relative */
  }
  const parts = pathname.split("/").filter(Boolean);
  const i = parts.indexOf("gallery");
  return i !== -1 && parts[i + 1] ? parts.slice(i + 1).join("/") : null;
};

export const targetUrlOf = (tour) => {
  const rel = galleryRelPath(tour.tourURL);
  if (rel) return `${siteBase()}/gallery/${rel}`;
  const u = String(tour.tourURL || "");
  if (/^https?:\/\//i.test(u)) return u;
  return `${siteBase()}${u.startsWith("/") ? "" : "/"}${u}`;
};

// A custom redirect must be an http(s) address on our own site (360eye.in or a subdomain), so a printed QR can
// never be turned into an open redirect to somebody else's website. Returns "" (clear), a clean URL, or null (invalid).
export const safeCustomUrl = (raw) => {
  const v = String(raw == null ? "" : raw).trim();
  if (!v) return "";
  if (v.length > 2000) return null;
  let u;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v.replace(/^\/+/, "")}`);
  } catch (_e) {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  let own = "360eye.in";
  try {
    own = new URL(siteBase()).hostname;
  } catch (_e) {
    /* keep default */
  }
  const h = u.hostname.toLowerCase();
  if (!(h === "360eye.in" || h.endsWith(".360eye.in") || h === own)) return null;
  return u.href;
};

const absolute = (v) => {
  if (!v) return "";
  if (/^https?:\/\//i.test(v)) return v;
  return `${siteBase()}${v.startsWith("/") ? "" : "/"}${v}`;
};

/* ------------------------------------------------------------------ public */

const previewHtml = async (tour, target, code) => {
  const hidden = tour.productStatus === "No";
  // Hidden tours keep a generic preview so their name and picture never leak.
  let seo = null;
  if (!hidden) {
    try {
      const rel = galleryRelPath(tour.tourURL);
      const needle = (rel || "").replace(/\/?index\.html$/i, "").replace(/\.html$/i, "");
      if (needle) seo = await SEO.findOne({ pageUrl: { $regex: escRegex(needle), $options: "i" } }).lean();
    } catch (_e) {
      seo = null;
    }
  }
  const name = hidden ? "360° Virtual Tour" : clean(tour.tourName) || clean(tour.urlName) || "360° Virtual Tour";
  const title = hidden ? "360EYE – 360° Virtual Tour" : clean(seo?.pageTitle) || clean(tour.urlName) || name;
  const description = hidden
    ? "Explore this immersive 360° virtual tour by 360EYE."
    : clean(seo?.pageDescription) || clean(tour.productSmallDetail) || `Explore ${name} in an immersive 360° virtual tour by 360EYE.`;
  const keywords = hidden ? "" : clean(seo?.keyword) || clean(tour.productLocation);
  const image = absolute((!hidden && (clean(seo?.thumbnail) || clean(tour.thumbImage))) || "/social-share.jpg");
  const location = hidden ? "" : clean(tour.productLocation);

  const faq = [];
  if (!hidden) {
    faq.push({ q: `What is ${name}?`, a: description });
    if (location) faq.push({ q: `Where is ${name} located?`, a: `${name} is located in ${location}.` });
    faq.push({
      q: `How can I view ${name} in 360°?`,
      a: `Open ${target} on any phone, tablet or computer. It runs in the browser, with no app or download needed.`,
    });
  }
  const graph = [
    {
      "@type": "WebPage",
      "@id": `${target}#webpage`,
      url: target,
      name: title,
      description,
      image,
      inLanguage: "en-IN",
      isPartOf: { "@type": "WebSite", name: "360EYE", url: siteBase() },
      ...(location ? { about: { "@type": "Place", name, address: location } } : {}),
      primaryImageOfPage: { "@type": "ImageObject", url: image },
    },
  ];
  if (faq.length) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  const jsonLd = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
${keywords ? `  <meta name="keywords" content="${esc(keywords)}">\n` : ""}  <link rel="canonical" href="${esc(target)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${esc(target)}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(image)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:site_name" content="360EYE">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${esc(image)}">
  <meta http-equiv="refresh" content="0;url=${esc(target)}">
  <script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  <h1>${esc(title)}</h1>
  <p>${esc(description)}</p>
  <p><a href="${esc(target)}">Open the 360° virtual tour</a></p>
  <script>location.replace(${JSON.stringify(target)});</script>
</body>
</html>`;
};

// GET /s/:code  (360eye.in/12 is routed here by nginx)
export const openShortLink = async (req, res) => {
  const home = siteBase();
  try {
    const code = parseCode(req.params.code);
    if (!code) return res.redirect(302, home);
    const link = await ShortLink.findOne({ code }).lean();
    if (!link || !link.active) return res.redirect(302, home);
    const tour = await Product.findById(link.tourId).lean();
    if (!tour) return res.redirect(302, home);
    const target = link.customUrl || targetUrlOf(tour);
    const ua = req.get("user-agent") || "";

    if (!ua || PREVIEW_BOT_RE.test(ua)) {
      const html = await previewHtml(tour, target, code);
      res.status(200).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" });
      return res.send(html);
    }
    ShortLink.updateOne({ _id: link._id }, { $inc: { scans: 1 }, $set: { lastScanAt: new Date() } }).catch(() => {});
    res.set("Cache-Control", "no-store"); // so the code can be pointed at another tour later
    return res.redirect(302, target);
  } catch (e) {
    console.error("[SHORTLINK] open failed:", e.message);
    return res.redirect(302, home);
  }
};

// GET /s/:code/qr.svg?mm=15&ec=L&margin=2
export const shortLinkQr = async (req, res) => {
  try {
    const code = parseCode(req.params.code);
    if (!code) return res.status(404).send("Not found");
    const link = await ShortLink.findOne({ code }).select("_id").lean();
    if (!link) return res.status(404).send("Not found");
    const mm = Math.min(200, Number(req.query.mm) || 0);
    let out = null;
    // default: standard compact QR (every phone camera reads it). style=micro gives a true Micro QR,
    // which most phone cameras CANNOT read - only for special scanners.
    if (String(req.query.style || "std").toLowerCase() === "micro") {
      out = microQrSvg(`${siteBase()}/${code}`, { mm, level: "L", margin: 2 });
    }
    if (!out) {
      if (!qrAvailable()) return res.status(503).send("QR generator not installed");
      out = buildQrSvg(`${siteBase()}/${code}`, {
        mm,
        ec: String(req.query.ec || "L").toUpperCase(),
        margin: req.query.margin === undefined ? 2 : Number(req.query.margin),
      });
    }
    const { svg } = out;
    res.set({
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      "Access-Control-Allow-Origin": "*",
      "Cross-Origin-Resource-Policy": "cross-origin",
    });
    return res.send(svg);
  } catch (e) {
    console.error("[SHORTLINK] qr failed:", e.message);
    return res.status(500).send("QR failed");
  }
};

/* ------------------------------------------------------------------- admin */

const ok = (res, data, code = 200) => res.status(code).json({ success: true, status: "success", data });
const bad = (res, message, code = 400) => res.status(code).json({ success: false, status: "error", message });

const nextCode = async () => {
  const c = await ShortLinkCounter.findOneAndUpdate({ _id: "code" }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return String(c.seq);
};
const bumpCounterTo = (n) => ShortLinkCounter.updateOne({ _id: "code" }, { $max: { seq: n } }, { upsert: true });

const rowOf = (tour, link) => ({
  id: String(tour._id),
  name: tour.urlName || tour.tourName || "",
  tourName: tour.tourName || "",
  location: tour.productLocation || "",
  thumb: tour.thumbImage || "",
  status: tour.productStatus,
  passwordProtected: Boolean(tour.tourPasswordEnabled),
  createdAt: tour.createdAt,
  defaultUrl: targetUrlOf(tour),
  customUrl: link ? link.customUrl || "" : "",
  targetUrl: (link && link.customUrl) || targetUrlOf(tour),
  code: link ? link.code : null,
  active: link ? link.active : null,
  scans: link ? link.scans || 0 : 0,
  lastScanAt: link ? link.lastScanAt : null,
  shortUrl: link ? `${siteBase()}/${link.code}` : null,
});

export const listShortLinks = async (_req, res) => {
  try {
    const tours = await Product.find({ categoryType: "Virtual Tour" })
      .select("tourName urlName tourURL thumbImage productStatus tourPasswordEnabled productLocation createdAt")
      .sort({ createdAt: 1 })
      .lean();
    const links = await ShortLink.find().lean();
    const byTour = new Map(links.map((l) => [String(l.tourId), l]));
    const rows = tours.map((t) => rowOf(t, byTour.get(String(t._id))));
    return ok(res, { base: siteBase(), qrReady: qrAvailable(), tours: rows });
  } catch (e) {
    console.error("[SHORTLINK] list failed:", e.message);
    return bad(res, "Could not load short links", 500);
  }
};

const createFor = async (tourId, wantedCode) => {
  if (wantedCode) {
    await bumpCounterTo(Number(wantedCode));
    return ShortLink.create({ code: wantedCode, tourId });
  }
  for (let i = 0; i < 5; i++) {
    try {
      return await ShortLink.create({ code: await nextCode(), tourId });
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
  }
  throw new Error("Could not allocate a code");
};

export const createShortLink = async (req, res) => {
  try {
    const { productId } = req.body || {};
    if (!mongoose.isValidObjectId(productId)) return bad(res, "Invalid tour");
    const tour = await Product.findOne({ _id: productId, categoryType: "Virtual Tour" }).select("_id").lean();
    if (!tour) return bad(res, "Tour not found", 404);
    if (await ShortLink.exists({ tourId: productId })) return bad(res, "This tour already has a short code", 409);
    let wanted = null;
    if (req.body.code !== undefined && req.body.code !== "") {
      wanted = parseCode(req.body.code);
      if (!wanted || wanted === "0") return bad(res, "Code must be a number like 12");
      if (await ShortLink.exists({ code: wanted })) return bad(res, `Code ${wanted} is already used`, 409);
    }
    const link = await createFor(productId, wanted);
    return ok(res, { code: link.code }, 201);
  } catch (e) {
    console.error("[SHORTLINK] create failed:", e.message);
    return bad(res, e.code === 11000 ? "That code is already used" : "Could not create the code", e.code === 11000 ? 409 : 500);
  }
};

export const generateMissing = async (_req, res) => {
  try {
    const tours = await Product.find({ categoryType: "Virtual Tour" }).select("_id").sort({ createdAt: 1 }).lean();
    const have = new Set((await ShortLink.find().select("tourId").lean()).map((l) => String(l.tourId)));
    let created = 0;
    for (const t of tours) {
      if (have.has(String(t._id))) continue;
      await createFor(t._id, null);
      created++;
    }
    return ok(res, { created });
  } catch (e) {
    console.error("[SHORTLINK] generate failed:", e.message);
    return bad(res, "Could not create the codes", 500);
  }
};

export const updateShortLink = async (req, res) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) return bad(res, "Invalid tour");
    const link = await ShortLink.findOne({ tourId: productId });
    if (!link) return bad(res, "This tour has no short code yet", 404);
    const set = {};
    if (req.body.active !== undefined) set.active = Boolean(req.body.active);
    if (req.body.code !== undefined) {
      const c = parseCode(req.body.code);
      if (!c || c === "0") return bad(res, "Code must be a number like 12");
      if (c !== link.code) {
        if (await ShortLink.exists({ code: c })) return bad(res, `Code ${c} is already used`, 409);
        set.code = c;
        await bumpCounterTo(Number(c));
      }
    }
    if (req.body.customUrl !== undefined) {
      const cu = safeCustomUrl(req.body.customUrl);
      if (cu === null) return bad(res, "Redirect must be a 360eye link, e.g. https://360eye.in/gallery-showcase360?type=...");
      set.customUrl = cu;
    }
    if (Object.keys(set).length) await ShortLink.updateOne({ _id: link._id }, { $set: set });
    return ok(res, { code: set.code || link.code, customUrl: set.customUrl !== undefined ? set.customUrl : link.customUrl || "" });
  } catch (e) {
    console.error("[SHORTLINK] update failed:", e.message);
    return bad(res, "Could not update", 500);
  }
};

export const deleteShortLink = async (req, res) => {
  try {
    const { productId } = req.params;
    if (!mongoose.isValidObjectId(productId)) return bad(res, "Invalid tour");
    await ShortLink.deleteOne({ tourId: productId });
    return ok(res, {});
  } catch (e) {
    return bad(res, "Could not remove", 500);
  }
};

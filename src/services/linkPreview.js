import dns from "dns/promises";
import net from "net";

// Reads the public page a custom QR points to and returns its title / description / picture,
// so WhatsApp, Google, etc. show the DESTINATION's preview when the short link is shared.
const TTL_MS = 15 * 60 * 1000;
const MAX_BYTES = 600 * 1024;
const cache = new Map();

const isPrivateIp = (ip) => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb");
};

const assertPublic = async (u, allowPrivate) => {
  if (!/^https?:$/.test(u.protocol)) throw new Error("scheme");
  if (allowPrivate) return;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("private address");
};

const readLimited = async (res) => {
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  while (n < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
  }
  try { await reader.cancel(); } catch (_e) { /* ignore */ }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
};

const decode = (s) =>
  String(s || "")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();

export const parseHead = (html, baseUrl) => {
  const head = html.slice(0, MAX_BYTES);
  const meta = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const val = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
    if (key && val !== undefined && meta[key.toLowerCase()] === undefined) meta[key.toLowerCase()] = decode(val);
  }
  const title = decode((head.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  const abs = (v) => { try { return v ? new URL(v, baseUrl).href : ""; } catch (_e) { return ""; } };
  const out = {
    title: meta["og:title"] || meta["twitter:title"] || title,
    description: meta["og:description"] || meta["twitter:description"] || meta.description || "",
    image: abs(meta["og:image"] || meta["og:image:url"] || meta["twitter:image"] || meta["twitter:image:src"]),
    siteName: meta["og:site_name"] || "",
    type: meta["og:type"] || "website",
    imageAlt: meta["og:image:alt"] || meta["twitter:image:alt"] || "",
  };
  return out.title || out.description || out.image ? out : null;
};

// For a file (PDF, image ...) the preview comes from the folder's page, e.g. example.com/brochures/x.pdf -> example.com/brochures/
const parentOf = (href) => {
  try {
    const u = new URL(href);
    const segs = u.pathname.split("/").filter(Boolean);
    if (!segs.length) return null;
    segs.pop();
    u.pathname = `/${segs.join("/")}${segs.length ? "/" : ""}`;
    u.search = "";
    u.hash = "";
    return u.href;
  } catch (_e) {
    return null;
  }
};

export const fetchPreview = async (rawUrl, opts = {}, depth = 0) => {
  const val = await fetchOne(rawUrl, opts);
  if (val && val.html) return val.preview;
  if (val && val.notHtml && depth < 2) {
    const up = parentOf(val.finalUrl || rawUrl);
    if (up && up !== rawUrl) {
      const p = await fetchPreview(up, opts, depth + 1);
      if (p) return { ...p, finalUrl: rawUrl };
    }
  }
  return null;
};

const fetchOne = async (rawUrl, { allowPrivate = false } = {}) => {
  const hit = cache.get(rawUrl);
  if (hit && hit.exp > Date.now()) return hit.val;
  let val = null;
  try {
    let u = new URL(rawUrl);
    for (let hop = 0; hop < 4; hop++) {
      await assertPublic(u, allowPrivate);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 4500);
      let res;
      try {
        res = await fetch(u.href, {
          redirect: "manual",
          signal: ctl.signal,
          headers: { "User-Agent": "Mozilla/5.0 (compatible; 360eyeLinkPreview/1.0; +https://360eye.in)", Accept: "text/html,application/xhtml+xml" },
        });
        if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
          u = new URL(res.headers.get("location"), u);
          continue;
        }
        if (!res.ok) break;
        if (!/html/i.test(res.headers.get("content-type") || "")) {
          val = { notHtml: true, finalUrl: u.href };
          try { await res.body?.cancel(); } catch (_e) { /* ignore */ }
          break;
        }
        const html = await readLimited(res);
        const p = parseHead(html, u.href);
        val = { html: true, preview: p ? { ...p, finalUrl: u.href } : null };
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (_e) {
    val = null;
  }
  if (cache.size > 500) cache.clear();
  cache.set(rawUrl, { val, exp: Date.now() + (val ? TTL_MS : 2 * 60 * 1000) });
  return val;
};

const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// HTML a link-preview crawler reads. People never see it (they get the redirect).
// No meta refresh / canonical: crawlers would follow them to the destination (e.g. a PDF) and drop the preview.
export const previewHtml = (p, shortUrl, destination) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<meta property="og:type" content="${esc(p.type)}">
<meta property="og:url" content="${esc(shortUrl)}">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
${p.siteName ? `<meta property="og:site_name" content="${esc(p.siteName)}">\n` : ""}${p.image ? `<meta property="og:image" content="${esc(p.image)}">\n<meta property="og:image:alt" content="${esc(p.imageAlt || p.title)}">\n` : ""}<meta name="twitter:card" content="${p.image ? "summary_large_image" : "summary"}">
<meta name="twitter:title" content="${esc(p.title)}">
<meta name="twitter:description" content="${esc(p.description)}">
${p.image ? `<meta name="twitter:image" content="${esc(p.image)}">\n` : ""}</head><body><p><a href="${esc(destination)}">${esc(p.title || destination)}</a></p></body></html>`;

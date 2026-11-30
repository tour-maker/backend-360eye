import Redirect from "../models/redirectURLModel.js";

// Applies the admin panel's "URL Redirection" rules on the SERVER, before any page loads:
//   360eye.in/gallery/  ->  rule for "/gallery/"   (nginx proxies /gallery/* here)
//   360eye.in/10        ->  rule for "/10"         (nginx rewrites /10 to /s/10)
// Rules may be saved as "/10", "360eye.in/10" or "https://360eye.in/gallery/" - all match.
const TTL_MS = 20 * 1000;
let cache = null;
let cacheAt = 0;
let loading = null;

export const normPath = (raw) => {
  let v = String(raw == null ? "" : raw).trim();
  if (!v) return "";
  v = v.replace(/^https?:\/\/(?:[a-z0-9-]+\.)*360eye\.in(?::\d+)?/i, "").replace(/^(?:[a-z0-9-]+\.)*360eye\.in(?=\/|$|\?)/i, "");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return ""; // another site - not a path on ours
  if (!v.startsWith("/")) v = `/${v}`;
  const i = v.indexOf("?");
  const path = (i >= 0 ? v.slice(0, i) : v).replace(/\/+$/, "") || "/";
  const q = i >= 0 ? v.slice(i + 1) : "";
  return q ? `${path}?${q}` : path;
};

const rules = async () => {
  if (cache && Date.now() - cacheAt < TTL_MS) return cache;
  if (!loading) {
    loading = Redirect.find().select("oldUrl newUrl").lean()
      .then((list) => {
        const m = new Map();
        for (const r of list) { const k = normPath(r.oldUrl); if (k && r.newUrl && !m.has(k)) m.set(k, String(r.newUrl).trim()); }
        cache = m; cacheAt = Date.now();
        return m;
      })
      .catch((e) => { console.error("[REDIRECT] load failed:", e.message); return cache || new Map(); })
      .finally(() => { loading = null; });
  }
  return loading;
};

export const findRule = async (pathWithQuery) => {
  const m = await rules();
  if (!m.size) return null;
  const full = normPath(pathWithQuery);
  const bare = full.split("?")[0];
  const to = m.get(full) || m.get(bare);
  if (!to) return null;
  if (normPath(to) === full || normPath(to) === bare) return null; // never loop to itself
  return to;
};

// Is "/<code>" used by a URL Redirection rule? (so a Custom QR never takes that number)
export const numberHasRule = async (code) => Boolean(code && (await rules()).has(`/${code}`));

const send = (res, to) => {
  res.set("Cache-Control", "no-store");
  return res.redirect(302, /^https?:\/\//i.test(to) || to.startsWith("/") ? to : `https://${to}`);
};

// app.use(galleryRedirect) - only looks at GET/HEAD under /gallery
export const galleryRedirect = async (req, res, next) => {
  try {
    if ((req.method !== "GET" && req.method !== "HEAD") || !/^\/gallery(\/|$)/.test(req.path)) return next();
    const to = await findRule(req.originalUrl);
    return to ? send(res, to) : next();
  } catch (_e) {
    return next();
  }
};

// app.use("/s", numberRedirect) - between the Custom QR and the tour short-link handlers
export const numberRedirect = async (req, res, next) => {
  try {
    const m = req.path.match(/^\/(\d{1,9})\/?$/);
    if (!m || (req.method !== "GET" && req.method !== "HEAD")) return next();
    const to = await findRule(`/${String(Number(m[1]))}`) || await findRule(`/${m[1]}`);
    return to ? send(res, to) : next();
  } catch (_e) {
    return next();
  }
};

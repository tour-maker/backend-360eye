import crypto from "crypto";
import TourView from "../models/tourViewModel.js";

// Optional: country/city lookup from IP. Installed only when the server has spare memory.
let geo = null;
try {
  const m = await import("geoip-lite");
  geo = m.default || m;
} catch (_e) {
  geo = null;
}

const BOT_RE =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|slack|discord|embedly|pinterest|linkedin|twitter|headless|lighthouse|gtmetrix|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch|go-http|java\/|libwww|postman/i;

const recent = new Map(); // vid:tourId -> last counted time (ms), stops double counts on quick reloads

const clientIp = (req) => {
  const xff = (req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const ip = xff || req.headers["x-real-ip"] || req.ip || (req.socket && req.socket.remoteAddress) || "";
  return String(ip).replace(/^::ffff:/, "");
};

const deviceOf = (ua) => {
  if (/ipad|tablet|playbook|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return "tablet";
  if (/mobi|iphone|ipod|android/i.test(ua)) return "mobile";
  return "desktop";
};

const osOf = (ua) => {
  if (/windows/i.test(ua)) return "Windows";
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/mac os x|macintosh/i.test(ua)) return "macOS";
  if (/cros/i.test(ua)) return "ChromeOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Other";
};

const browserOf = (ua) => {
  if (/edg\//i.test(ua)) return "Edge";
  if (/opr\/|opera/i.test(ua)) return "Opera";
  if (/samsungbrowser/i.test(ua)) return "Samsung Internet";
  if (/chrome|crios/i.test(ua)) return "Chrome";
  if (/firefox|fxios/i.test(ua)) return "Firefox";
  if (/safari/i.test(ua)) return "Safari";
  return "Other";
};

const referrerOf = (req) => {
  const raw = req.get("referer") || req.get("referrer") || "";
  if (!raw) return "Direct";
  try {
    const h = new URL(raw).hostname.replace(/^www\./, "");
    return h || "Direct";
  } catch (_e) {
    return "Direct";
  }
};

const geoOf = (req, ip) => {
  const hdr = (req.get("cloudfront-viewer-country") || req.get("cf-ipcountry") || "").trim().toUpperCase();
  let country = hdr && hdr !== "XX" ? hdr : "";
  let region = "";
  let city = "";
  if (geo && ip) {
    try {
      const g = geo.lookup(ip);
      if (g) {
        if (!country) country = g.country || "";
        region = g.region || "";
        city = g.city || "";
      }
    } catch (_e) {
      /* ignore */
    }
  }
  return { country, region, city };
};

// Fire-and-forget. Never throws and never delays the tour page.
export function recordTourView(req, tour, hidden = false) {
  try {
    if (!tour || !tour._id) return;
    if (req.method && req.method !== "GET") return;
    const ua = req.get("user-agent") || "";
    const selftest = req.get("x-360eye-selftest") === "1";
    if (!selftest && (!ua || BOT_RE.test(ua))) return;

    const referrer = referrerOf(req);
    if (referrer === "adminpanel.360eye.in") return; // admin previews are not real views

    const ip = clientIp(req);
    const vid = crypto
      .createHash("sha256")
      .update(`${ip}|${ua}|${process.env.JWT_SECRET || "360eye"}`)
      .digest("hex")
      .slice(0, 24);

    if (!selftest) {
      const key = `${vid}:${tour._id}`;
      const now = Date.now();
      const prev = recent.get(key);
      if (prev && now - prev < 15000) return;
      recent.set(key, now);
      if (recent.size > 5000) {
        for (const [k, t] of recent) if (now - t > 60000) recent.delete(k);
      }
    }

    const g = geoOf(req, ip);
    TourView.create({
      tourId: tour._id,
      tourKind: (tour.constructor && tour.constructor.modelName) || "",
      tourName: String(tour.tourName || tour.name || tour.urlName || "").slice(0, 200),
      path: String(req.path || "").slice(0, 300),
      vid,
      device: deviceOf(ua),
      os: osOf(ua),
      browser: browserOf(ua),
      country: g.country,
      region: g.region,
      city: g.city,
      referrer: referrer.slice(0, 200),
      hidden: Boolean(hidden),
    })
      .then(async (d) => {
        if (selftest) {
          await TourView.deleteOne({ _id: d._id });
          console.log("[TOURVIEW] selftest ok");
        }
      })
      .catch((e) => console.error("[TOURVIEW] save failed:", e.message));
  } catch (e) {
    console.error("[TOURVIEW] error:", e.message);
  }
}

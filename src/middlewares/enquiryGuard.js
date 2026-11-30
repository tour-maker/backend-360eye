// Spam protection for the public contact form (POST /admin/enquiries).
// - real format problems -> 400 with a message the visitor can fix
// - spam -> pretend success (201) but save nothing and send no email, so bots learn nothing
const WINDOW_MS = 10 * 60 * 1000;
const PER_WINDOW = 3;
const PER_DAY = 10;
const hits = new Map(); // ip -> [timestamps]
const recent = new Map(); // email|message -> time
const DAY = 24 * 60 * 60 * 1000;

const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);
const caseFlips = (w) => {
  let n = 0;
  for (let i = 1; i < w.length; i++) {
    const a = w[i - 1], b = w[i];
    if (/[a-z]/.test(a) && /[A-Z]/.test(b)) n++;
    else if (/[A-Z]/.test(a) && /[a-z]/.test(b)) n++;
  }
  return n;
};
// "OXOttGiFAQVzacYEOPC" / "SVVtbJiYqrxRdMlQJZsjeQqs": long runs of letters that flip case again and again
export const looksRandom = (text) =>
  String(text || "").split(/[^A-Za-z]+/).some((w) => w.length >= 8 && caseFlips(w) >= 5);
const vowelPoor = (text) =>
  String(text || "").split(/[^A-Za-z]+/).some((w) => w.length >= 10 && (w.match(/[aeiouy]/gi) || []).length / w.length < 0.15);

export const spamScore = ({ name, email, message }) => {
  const reasons = [];
  if (looksRandom(name)) reasons.push("random name");
  if (looksRandom(message)) reasons.push("random message");
  if (!/\s/.test(message) && message.length >= 12) reasons.push("one-word message");
  if (vowelPoor(name) || vowelPoor(message)) reasons.push("no vowels");
  const [local = "", domain = ""] = email.toLowerCase().split("@");
  if (/^(gmail|googlemail)\.com$/.test(domain) && (local.match(/\./g) || []).length >= 3) reasons.push("dotted gmail");
  if ((message.match(/https?:\/\/|www\./gi) || []).length >= 2) reasons.push("links");
  if (/\b(viagra|casino|crypto|bitcoin|forex|loan offer|seo services|backlinks|porn)\b/i.test(message)) reasons.push("spam words");
  const weights = { "random name": 2, "random message": 2, "one-word message": 1, "no vowels": 1, "dotted gmail": 1, links: 2, "spam words": 2 };
  return { score: reasons.reduce((s, r) => s + weights[r], 0), reasons };
};

const ipOf = (req) => String(req.get("x-real-ip") || (req.get("x-forwarded-for") || "").split(",")[0] || req.ip || "").trim();

export default function enquiryGuard(req, res, next) {
  const b = req.body || {};
  const name = clean(b.name, 80);
  const phone = clean(b.phone, 20);
  const email = clean(b.email, 254).toLowerCase();
  const message = clean(b.message, 3000);

  // Hidden "website" field (honeypot) - people never fill it, bots often do.
  const trap = clean(b.website || b.company_website || b.url, 200);

  if (!name || !phone || !email || !message) return res.status(400).json({ message: "All fields are required" });
  if (name.length < 2 || !/^[\p{L}\p{M} .'-]+$/u.test(name)) return res.status(400).json({ message: "Please enter your real name" });
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return res.status(400).json({ message: "Please enter a valid email address" });
  const digits = phone.replace(/\D/g, "");
  if (!/^[+\d][\d\s()-]*$/.test(phone) || digits.length < 8 || digits.length > 15) return res.status(400).json({ message: "Please enter a valid phone number" });
  if (message.length < 3) return res.status(400).json({ message: "Please write a short message" });

  const ip = ipOf(req);
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < DAY);
  const fake = (why) => {
    console.warn(`[ENQUIRY] blocked (${why}) ip=${ip} name="${name}" email="${email}"`);
    return res.status(201).json({ message: "Enquiry submitted successfully", emailNotificationSent: true });
  };
  // Only rate-limit when nginx tells us the visitor's real address (otherwise everyone would share one limit).
  const realIp = Boolean(req.get("x-real-ip") || req.get("x-forwarded-for"));
  if (realIp && (list.filter((t) => now - t < WINDOW_MS).length >= PER_WINDOW || list.length >= PER_DAY)) return fake("too many from this ip");
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();

  if (trap) return fake("honeypot");
  const { score, reasons } = spamScore({ name, email, message });
  if (score >= 2) return fake(reasons.join(", "));
  const key = `${email}|${message.toLowerCase()}`;
  if (recent.has(key) && now - recent.get(key) < DAY) return fake("duplicate");
  recent.set(key, now);
  if (recent.size > 5000) recent.clear();

  // Emails only ever go to our own team - never to addresses sent by the browser.
  const own = (Array.isArray(b.recipients) ? b.recipients : String(b.recipients || "").split(/[,;]+/))
    .map((r) => String(r).trim().toLowerCase())
    .filter((r) => /^[a-z0-9._%+-]+@360eye\.in$/.test(r));
  req.body = { name, phone: phone.replace(/\s+/g, " "), email, message, ...(own.length ? { recipients: own } : {}) };
  return next();
}

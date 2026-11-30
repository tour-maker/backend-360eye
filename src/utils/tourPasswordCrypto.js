import crypto from "crypto";

// Reversible (AES-256-GCM) copy of a tour password so staff with the Password permission can read it
// back. The login check still uses the bcrypt hash. Key: TOUR_PW_KEY in .env (falls back to JWT_SECRET).
const key = () => {
  const raw = process.env.TOUR_PW_KEY || process.env.JWT_SECRET || "";
  if (!raw) throw new Error("TOUR_PW_KEY is not set");
  return crypto.createHash("sha256").update(raw).digest();
};

export const encryptTourPassword = (plain) => {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
};

export const decryptTourPassword = (stored) => {
  try {
    const [v, iv, tag, enc] = String(stored || "").split(":");
    if (v !== "v1") return null;
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(enc, "base64")), d.final()]).toString("utf8");
  } catch (_e) {
    return null;
  }
};

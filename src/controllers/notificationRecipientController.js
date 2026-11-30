import NotificationRecipient from "../models/notificationRecipientModel.js";
import { DEFAULT_RECIPIENTS, getNotificationRecipients } from "../services/notificationRecipientService.js";
import { sendEmail } from "../services/emailService.js";

const KEYS = Object.keys(DEFAULT_RECIPIENTS);
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export const getAllRecipients = async (_req, res) => {
  const recipients = {};
  for (const k of KEYS) recipients[k] = await getNotificationRecipients(k);
  res.status(200).json({ success: true, recipients });
};

export const updateRecipients = async (req, res) => {
  try {
    const { key } = req.params;
    if (!KEYS.includes(key)) return res.status(400).json({ success: false, message: "Unknown form" });
    const raw = Array.isArray(req.body.emails) ? req.body.emails : [];
    const emails = [...new Set(raw.map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
    if (!emails.length) return res.status(400).json({ success: false, message: "At least one email is required" });
    if (emails.length > 20) return res.status(400).json({ success: false, message: "Maximum 20 emails" });
    const bad = emails.filter((e) => !EMAIL_RE.test(e));
    if (bad.length) return res.status(400).json({ success: false, message: `Invalid email: ${bad.join(", ")}` });
    const doc = await NotificationRecipient.findOneAndUpdate(
      { key }, { $set: { emails } }, { new: true, upsert: true, runValidators: true }
    );
    res.status(200).json({ success: true, message: "Recipients updated", key, emails: doc.emails });
  } catch (err) {
    console.error("updateRecipients error:", err);
    res.status(500).json({ success: false, message: "Failed to update recipients" });
  }
};

export const sendTestEmail = async (req, res) => {
  const { key } = req.params;
  if (!KEYS.includes(key)) return res.status(400).json({ success: false, message: "Unknown form" });
  const to = await getNotificationRecipients(key);
  try {
    await sendEmail({
      to,
      subject: `Test notification (${key === "contact" ? "Contact form" : "Career page"})`,
      text: `This is a test email from the 360eye admin panel.\n\nIf you received it, notifications for the ${key === "contact" ? "contact form" : "career page"} are working.`,
    });
    res.status(200).json({ success: true, message: `Test email sent to ${to.join(", ")}` });
  } catch (err) {
    res.status(502).json({ success: false, message: `Could not send: ${err.message}` });
  }
};

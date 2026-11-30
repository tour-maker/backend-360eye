import NotificationRecipient from "../models/notificationRecipientModel.js";

export const DEFAULT_RECIPIENTS = {
  contact: ["connect@360eye.in", "dhaval@360eye.in", "viraj@360eye.in"],
  career: ["dhaval@360eye.in", "work@360eye.in"],
};

// Never throws: falls back to the defaults so a DB hiccup can't silence notifications.
export const getNotificationRecipients = async (key) => {
  try {
    const doc = await NotificationRecipient.findOne({ key }).lean();
    if (doc && Array.isArray(doc.emails) && doc.emails.length) return doc.emails;
  } catch (err) {
    console.error("Failed to load notification recipients:", err.message);
  }
  return DEFAULT_RECIPIENTS[key] || [];
};

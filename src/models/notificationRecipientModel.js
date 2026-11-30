import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, enum: ["contact", "career"] },
    emails: { type: [String], default: [] },
  },
  { timestamps: true, collection: "notificationRecipients" }
);

export default mongoose.models.NotificationRecipient || mongoose.model("NotificationRecipient", schema);

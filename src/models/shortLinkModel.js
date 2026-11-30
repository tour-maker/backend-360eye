import mongoose from "mongoose";

// One short numeric code per tour, e.g. 360eye.in/12 -> that tour.
const ShortLinkSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true, match: /^[0-9]{1,9}$/ },
    tourId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true, unique: true },
    active: { type: Boolean, default: true },
    // optional: send this code to a specific 360eye page instead of the tour (e.g. a gallery URL with filters)
    customUrl: { type: String, default: "", trim: true, maxlength: 2000 },
    scans: { type: Number, default: 0 },
    lastScanAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "shortlinks" }
);

// Hands out the next number. Numbers are never reused, so an old printed QR can never
// start pointing at a different tour by accident.
const CounterSchema = new mongoose.Schema(
  { _id: { type: String }, seq: { type: Number, default: 0 } },
  { collection: "shortlink_counters" }
);

export const ShortLinkCounter = mongoose.models.ShortLinkCounter || mongoose.model("ShortLinkCounter", CounterSchema);
const ShortLink = mongoose.models.ShortLink || mongoose.model("ShortLink", ShortLinkSchema);
export default ShortLink;

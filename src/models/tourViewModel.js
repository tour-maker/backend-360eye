import mongoose from "mongoose";

// One document per tour page view. No raw IP is stored: `vid` is a one-way hash
// of ip+user-agent, used only to count unique visitors.
const TourViewSchema = new mongoose.Schema(
  {
    tourId: { type: mongoose.Schema.Types.ObjectId, required: true },
    tourKind: { type: String, default: "" },
    tourName: { type: String, default: "" },
    path: { type: String, default: "" },
    ts: { type: Date, default: Date.now },
    vid: { type: String, default: "" },
    device: { type: String, default: "desktop" },
    os: { type: String, default: "" },
    browser: { type: String, default: "" },
    country: { type: String, default: "" },
    region: { type: String, default: "" },
    city: { type: String, default: "" },
    referrer: { type: String, default: "Direct" },
    hidden: { type: Boolean, default: false },
  },
  { collection: "tourviews", versionKey: false }
);

TourViewSchema.index({ tourId: 1, ts: -1 });
// Also expires raw view rows after 2 years.
TourViewSchema.index({ ts: 1 }, { expireAfterSeconds: 63072000 });

const TourView = mongoose.models.TourView || mongoose.model("TourView", TourViewSchema);

export default TourView;

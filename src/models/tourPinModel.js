import mongoose from "mongoose";

// Tour Map pins (one per Showcase360 tour). Built by tour-map-build.mjs; fixed by hand in admin > Tour Map.
const TourPinSchema = new mongoose.Schema(
  {
    path: { type: String, required: true, unique: true }, // gallery-relative tour path
    name: String, area: String, tourUrl: String, thumbnail: String,
    propertyType: String, propertyStatus: String, bhk: [String], tags: mongoose.Schema.Types.Mixed,
    order: { type: Number, default: 0 },
    lat: Number, lng: Number,
    accuracy: { type: String, default: "approx" }, // exact | approx | manual
    placeName: String, address: String,
    hidden: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "tourpins", strict: false }
);

const TourPin = mongoose.models.TourPin || mongoose.model("TourPin", TourPinSchema);
export default TourPin;

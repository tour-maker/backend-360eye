import mongoose from "mongoose";

// Gallery > Google Street View: tours published on Google Maps, shown as thumbnail cards on the website.
const StreetViewSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    area: { type: String, default: "", trim: true, maxlength: 120 },
    type: { type: String, default: "", trim: true, maxlength: 60 }, // e.g. Restaurant, Showroom - website filter
    link: { type: String, required: true, trim: true, maxlength: 2000 }, // Google Maps / Street View link
    thumbnail: { type: String, default: "", trim: true, maxlength: 500 }, // /uploads/streetview/... or https://...
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, collection: "streetviews" }
);

const StreetView = mongoose.models.StreetView || mongoose.model("StreetView", StreetViewSchema);
export default StreetView;

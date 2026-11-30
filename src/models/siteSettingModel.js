import mongoose from "mongoose";

// One document (_id "site") with website-wide settings edited from the admin panel.
const SiteSettingSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "site" },
    aboutVideoUrl: { type: String, default: "", trim: true, maxlength: 2000 }, // About Us - profile video
    presentationUrl: { type: String, default: "", trim: true, maxlength: 2000 }, // Showcase360 - Detailed Presentation
    presentationLabel: { type: String, default: "View Detailed Presentation", trim: true, maxlength: 60 },
    googleMapsKey: { type: String, default: "", trim: true, maxlength: 100 }, // browser key for the Tour Map (restrict it to 360eye.in in Google Cloud)
  },
  { timestamps: true, collection: "siteSettings", _id: false }
);

const SiteSetting = mongoose.models.SiteSetting || mongoose.model("SiteSetting", SiteSettingSchema);
export default SiteSetting;

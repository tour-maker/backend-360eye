import mongoose from "mongoose";

// A "custom QR": any web address gets its own short number (360eye.in/57) that can be pointed
// at another address later without reprinting the QR.
const CustomLinkSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, trim: true, match: /^[0-9]{1,9}$/ },
    name: { type: String, default: "", trim: true, maxlength: 120 },
    url: { type: String, required: true, trim: true, maxlength: 2000 },
    active: { type: Boolean, default: true },
    scans: { type: Number, default: 0 },
    lastScanAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "customlinks" }
);

const CustomLink = mongoose.models.CustomLink || mongoose.model("CustomLink", CustomLinkSchema);
export default CustomLink;

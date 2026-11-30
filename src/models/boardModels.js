import mongoose from "mongoose";

// Link Board: private board of links / images, sorted into folders (albums).
const BoardItemSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ["folder", "link"], required: true },
    name: { type: String, default: "", trim: true, maxlength: 200 },
    url: { type: String, default: "", trim: true, maxlength: 2000 },
    thumb: { type: String, default: "", trim: true, maxlength: 2000 }, // /uploads/board/... or "" (then a name tile is drawn)
    site: { type: String, default: "", trim: true, maxlength: 120 },
    parent: { type: mongoose.Schema.Types.ObjectId, ref: "BoardItem", default: null, index: true },
    createdBy: { type: String, default: "", lowercase: true, trim: true },
  },
  { timestamps: true, collection: "boardItems" }
);
export const BoardItem = mongoose.models.BoardItem || mongoose.model("BoardItem", BoardItemSchema);

// who may sign in (Google only), managed by the Super Admin in the admin panel
const BoardAccessSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 200 },
    note: { type: String, default: "", trim: true, maxlength: 120 },
    addedBy: { type: String, default: "" },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "boardAccess" }
);
export const BoardAccess = mongoose.models.BoardAccess || mongoose.model("BoardAccess", BoardAccessSchema);

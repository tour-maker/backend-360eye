import mongoose from "mongoose";
import Album from "../models/albumModel.js";

// PUT /admin/albums/:id/parent   body { parentId: "<album id>" | "" }
// "" = primary album (shown on the 3D Archviz page). One level only: a parent must itself be primary.
export const setAlbumParent = async (req, res) => {
  try {
    const { id } = req.params;
    const raw = String(req.body?.parentId ?? "").trim();
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid album id" });
    const album = await Album.findById(id);
    if (!album) return res.status(404).json({ success: false, message: "Album not found" });

    let parentId = null;
    if (raw) {
      if (!mongoose.isValidObjectId(raw)) return res.status(400).json({ success: false, message: "Invalid parent album" });
      if (raw === String(album._id)) return res.status(400).json({ success: false, message: "An album can't be inside itself" });
      const parent = await Album.findById(raw).lean();
      if (!parent) return res.status(404).json({ success: false, message: "Parent album not found" });
      if (parent.parentId) return res.status(400).json({ success: false, message: `"${parent.albumName}" is itself a sub-album. Pick a primary album.` });
      const kids = await Album.countDocuments({ parentId: album._id });
      if (kids) return res.status(400).json({ success: false, message: `"${album.albumName}" has ${kids} sub-album(s), so it must stay primary.` });
      parentId = parent._id;
    }
    album.parentId = parentId;
    await album.save();
    return res.json({ success: true, album });
  } catch (e) {
    console.error("[ALBUM] set parent failed:", e.message);
    return res.status(500).json({ success: false, message: "Could not change the category" });
  }
};

// PUT /admin/albums/:id/head   body { head: "still" | "video" | "showcase" | "" }
// The 3D ArchViz page has three head cards. "" = automatic (by album type).
export const HEADS = ["still", "video", "showcase"];
export const setAlbumHead = async (req, res) => {
  try {
    const { id } = req.params;
    const head = String(req.body?.head ?? "").trim();
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid album id" });
    if (head && !HEADS.includes(head)) return res.status(400).json({ success: false, message: "Unknown category" });
    const album = await Album.findByIdAndUpdate(id, { $set: { head } }, { new: true });
    if (!album) return res.status(404).json({ success: false, message: "Album not found" });
    return res.json({ success: true, album });
  } catch (e) {
    console.error("[ALBUM] set head failed:", e.message);
    return res.status(500).json({ success: false, message: "Could not change the category" });
  }
};

import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import { withPhotos, addAlbumImages } from "../../controllers/albumImagesController.js";

const router = express.Router();
router.post("/bulk", protect, withPhotos, addAlbumImages);
export default router;

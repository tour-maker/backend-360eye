import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import { listStreetViews, createStreetView, updateStreetView, deleteStreetView, withThumbnail } from "../../controllers/streetViewController.js";

const router = express.Router();
router.get("/", protect, listStreetViews);
router.post("/", protect, withThumbnail, createStreetView);
router.put("/:id", protect, withThumbnail, updateStreetView);
router.delete("/:id", protect, deleteStreetView);
export default router;

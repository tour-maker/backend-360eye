import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import {
  listShortLinks,
  createShortLink,
  generateMissing,
  updateShortLink,
  deleteShortLink,
} from "../../controllers/shortLinkController.js";

const router = express.Router();
router.get("/", protect, listShortLinks);
router.post("/generate-missing", protect, generateMissing);
router.post("/", protect, createShortLink);
router.put("/:productId", protect, updateShortLink);
router.delete("/:productId", protect, deleteShortLink);
export default router;

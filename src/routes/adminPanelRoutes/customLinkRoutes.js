import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import {
  listCustomLinks,
  createCustomLink,
  updateCustomLink,
  deleteCustomLink,
} from "../../controllers/customLinkController.js";

// Mounted at /admin/short-links/custom, so the existing "shortlinks" permission already protects it.
const router = express.Router();
router.get("/", protect, listCustomLinks);
router.post("/", protect, createCustomLink);
router.put("/:id", protect, updateCustomLink);
router.delete("/:id", protect, deleteCustomLink);
export default router;

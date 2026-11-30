import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import { getSiteSettings, updateSiteSettings, uploadSiteFile } from "../../controllers/siteSettingController.js";

const router = express.Router();
router.get("/", protect, getSiteSettings);
router.put("/", protect, updateSiteSettings);
router.post("/upload/:kind", protect, uploadSiteFile);
export default router;

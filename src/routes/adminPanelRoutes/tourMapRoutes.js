import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import { getAdminTourMap, updateTourPin, withLogo } from "../../controllers/tourMapController.js";

const router = express.Router();
router.get("/", protect, getAdminTourMap);
router.put("/:id", protect, withLogo, updateTourPin);
export default router;

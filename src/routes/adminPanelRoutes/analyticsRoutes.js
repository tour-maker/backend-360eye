import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import { getOverview, getTours, getLatest, getTourDetail } from "../../controllers/analyticsController.js";

const router = express.Router();

router.get("/overview", protect, getOverview);
router.get("/tours", protect, getTours);
router.get("/latest", protect, getLatest);
router.get("/tours/:id", protect, getTourDetail);

export default router;

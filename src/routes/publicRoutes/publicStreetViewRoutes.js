import express from "express";
import { listPublicStreetViews } from "../../controllers/streetViewController.js";

const router = express.Router();
router.get("/", listPublicStreetViews);
export default router;

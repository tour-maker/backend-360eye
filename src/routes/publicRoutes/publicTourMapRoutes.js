import express from "express";
import { getPublicTourMap, pinThumb } from "../../controllers/tourMapController.js";

const router = express.Router();
router.get("/", getPublicTourMap);
router.get("/pin", pinThumb); // small pin images (made once, then cached on disk)
export default router;

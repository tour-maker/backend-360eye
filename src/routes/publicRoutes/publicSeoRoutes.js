import express from "express";
import { getPublicSeo } from "../../controllers/publicSeoController.js";

const router = express.Router();
router.get("/", getPublicSeo);
export default router;

import express from "express";
import { openShortLink, shortLinkQr } from "../../controllers/shortLinkController.js";

const router = express.Router();
router.get("/:code/qr.svg", shortLinkQr);
router.get("/:code", openShortLink);
export default router;

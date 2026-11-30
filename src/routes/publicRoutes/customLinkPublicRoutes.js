import express from "express";
import { openCustomLink, customLinkQr } from "../../controllers/customLinkController.js";

// Mounted at /s BEFORE the tour short-link routes; unknown codes fall through to them.
const router = express.Router();
router.get("/:code/qr.svg", customLinkQr);
router.get("/:code", openCustomLink);
export default router;

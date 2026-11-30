import express from "express";
import { getAllRecipients, updateRecipients, sendTestEmail } from "../../controllers/notificationRecipientController.js";
import protect from "../../middlewares/authMiddleware.js";

const router = express.Router();
router.get("/", protect, getAllRecipients);
router.put("/:key", protect, updateRecipients);
router.post("/:key/test", protect, sendTestEmail);

export default router;

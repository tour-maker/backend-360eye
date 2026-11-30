import express from "express";
import { signup, login, updatePassword, me } from "../../controllers/adminController.js";
import { requireSuperAdmin } from "../../middlewares/rbac.js";
import { googleLogin, googleConfig } from "../../controllers/googleAuthController.js";
import protect from "../../middlewares/authMiddleware.js";

const router = express.Router();

router.post("/signup", protect, requireSuperAdmin, signup);
router.get("/me", protect, me);
router.post("/login", login);
router.post("/google", googleLogin);
router.get("/google-config", googleConfig);
// Protected Routes (require authentication)
router.post("/updatePassword", protect, updatePassword); // Add this route

export default router;

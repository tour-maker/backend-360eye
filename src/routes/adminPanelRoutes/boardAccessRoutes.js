import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import { requireSuperAdmin } from "../../middlewares/rbac.js";
import { listAccess, addAccess, removeAccess } from "../../controllers/boardController.js";

// who may sign in to the Link Board - Super Admin only
const router = express.Router();
router.get("/", protect, requireSuperAdmin, listAccess);
router.post("/", protect, requireSuperAdmin, addAccess);
router.delete("/:id", protect, requireSuperAdmin, removeAccess);
export default router;

import express from "express";
import { listUsers, createUser, updateUser, deleteUser } from "../../controllers/userManagementController.js";
import protect from "../../middlewares/authMiddleware.js";
import { requireUserManager } from "../../middlewares/rbac.js";

const router = express.Router();
router.use(protect, requireUserManager);
router.get("/", listUsers);
router.post("/", createUser);
router.put("/:id", updateUser);
router.delete("/:id", deleteUser);

export default router;

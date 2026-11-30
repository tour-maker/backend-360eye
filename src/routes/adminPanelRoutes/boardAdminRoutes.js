import express from "express";
import protect from "../../middlewares/authMiddleware.js";
import { requireSuperAdmin } from "../../middlewares/rbac.js";
import { listItems, listFolders, addFolder, addLinks, updateItem, refreshItem, deleteItem, uploadThumb, uploadImages } from "../../controllers/boardController.js";

// Team Board editing (admin panel > Team Board) - Super Admin only. The team only views it on the website.
const router = express.Router();
router.use(protect, requireSuperAdmin, (req, _res, next) => { req.boardUser = { email: String(req.user?.email || "").toLowerCase() }; next(); });
router.get("/items", listItems);
router.get("/folders", listFolders);
router.post("/folders", addFolder);
router.post("/links", addLinks);
router.post("/images", uploadImages);
router.patch("/items/:id", updateItem);
router.post("/items/:id/refresh", refreshItem);
router.post("/items/:id/thumb", uploadThumb);
router.delete("/items/:id", deleteItem);
export default router;

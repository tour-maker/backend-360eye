import express from "express";
import { boardConfig, boardLogin, boardAuth, boardMe, listItems, listFolders, tourPasswords } from "../../controllers/boardController.js";

// Team Board on the website (/board): Google sign-in only, then READ ONLY.
// Adding / editing happens in the admin panel (/admin/board, Super Admin).
const router = express.Router();
router.get("/config", boardConfig);
router.post("/login", boardLogin);
router.use(boardAuth);
router.get("/me", boardMe);
router.get("/items", listItems);
router.get("/folders", listFolders);
router.get("/tour-passwords", tourPasswords); // signed-in team only
export default router;

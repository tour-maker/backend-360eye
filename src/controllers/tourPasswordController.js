import Product from "../models/productModel.js";
import { decryptTourPassword } from "../utils/tourPasswordCrypto.js";

// Admin only (route is behind protect + the showcase360:password permission).
// Returns { <tourId>: <password> } for tours whose password was saved after this feature was installed.
export const getTourPasswords = async (_req, res) => {
  try {
    const rows = await Product.find({ tourPasswordEnabled: true, tourPasswordEnc: { $ne: null } })
      .select("+tourPasswordEnc")
      .lean();
    const passwords = {};
    for (const r of rows) {
      const p = decryptTourPassword(r.tourPasswordEnc);
      if (p) passwords[String(r._id)] = p;
    }
    res.set("Cache-Control", "no-store");
    res.json({ success: true, passwords });
  } catch (e) {
    console.error("[PASSWORDS] load failed:", e.message);
    res.status(500).json({ success: false, message: "Failed to load passwords" });
  }
};

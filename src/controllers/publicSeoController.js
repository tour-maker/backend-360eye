import SEO from "../models/seoModel.js";

// GET /public/seo - the SEO entries from the admin panel, read by the website on every page.
export const getPublicSeo = async (_req, res) => {
  try {
    const seos = await SEO.find().select("pageUrl pageTitle pageDescription keyword thumbnail -_id").lean();
    res.set("Cache-Control", "public, max-age=300");
    res.json({ success: true, seos });
  } catch (e) {
    console.error("[SEO] public list failed:", e.message);
    res.status(500).json({ success: false, message: "Could not load SEO" });
  }
};

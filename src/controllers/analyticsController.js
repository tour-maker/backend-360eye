import mongoose from "mongoose";
import Product from "../models/productModel.js";
import Product360 from "../models/product360Model.js";
import TourView from "../models/tourViewModel.js";

const TZ = "Asia/Kolkata";
const IST_MS = 5.5 * 3600 * 1000;
const DAY = 86400000;

// ---------- helpers ----------
const parseDays = (v, def = 30) => {
  if (String(v).toLowerCase() === "all") return 0; // 0 = all time
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < 1) return def;
  return Math.min(n, 3650);
};
const sinceDate = (days) => (days ? new Date(Date.now() - days * DAY) : null);
const startOfTodayIST = () => new Date(Math.floor((Date.now() + IST_MS) / DAY) * DAY - IST_MS);
const tsMatch = (from, to) => {
  const m = {};
  if (from) m.$gte = from;
  if (to) m.$lt = to;
  return Object.keys(m).length ? { ts: m } : {};
};
const istDay = (d) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const AGG = { allowDiskUse: true };

// "today" = since midnight India time, compared with yesterday, charted per hour.
const resolveRange = (v) => {
  if (String(v).toLowerCase() === "today") {
    const from = startOfTodayIST();
    return { key: "today", days: 1, from, prevFrom: new Date(from.getTime() - DAY), prevTo: from, unit: "hour" };
  }
  const days = parseDays(v);
  const from = sinceDate(days);
  return {
    key: days ? String(days) : "all",
    days,
    from,
    prevFrom: days ? new Date(from.getTime() - days * DAY) : null,
    prevTo: days ? from : null,
    unit: "day",
  };
};

const uniqueCount = async (match) => {
  const r = await TourView.aggregate([{ $match: match }, { $group: { _id: "$vid" } }, { $count: "n" }], AGG);
  return r[0]?.n || 0;
};

const groupBy = async (field, limit, match) => {
  const rows = await TourView.aggregate(
    [
      { $match: match },
      { $group: { _id: { $ifNull: [`$${field}`, ""] }, views: { $sum: 1 } } },
      { $sort: { views: -1 } },
      { $limit: limit },
    ],
    AGG
  );
  return rows.map((r) => ({ name: r._id || "Unknown", views: r.views }));
};

const dailyTrend = async (match, from) => {
  const rows = await TourView.aggregate(
    [
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$ts", timezone: TZ } },
          views: { $sum: 1 },
          v: { $addToSet: "$vid" },
        },
      },
      { $project: { views: 1, visitors: { $size: "$v" } } },
      { $sort: { _id: 1 } },
    ],
    AGG
  );
  if (!rows.length && !from) return [];
  const map = new Map(rows.map((r) => [r._id, r]));
  const startDay = from ? istDay(from) : rows[0]._id;
  const endDay = istDay(new Date());
  const spanDays = Math.round((new Date(endDay) - new Date(startDay)) / DAY) + 1;
  if (spanDays > 800) return rows.map((r) => ({ date: r._id, views: r.views, visitors: r.visitors }));
  const out = [];
  for (let i = 0; i < spanDays; i++) {
    const k = new Date(new Date(startDay).getTime() + i * DAY).toISOString().slice(0, 10);
    const r = map.get(k);
    out.push({ date: k, views: r?.views || 0, visitors: r?.visitors || 0 });
  }
  return out;
};

const hourlyTrend = async (match) => {
  const rows = await TourView.aggregate(
    [
      { $match: match },
      { $group: { _id: { $hour: { date: "$ts", timezone: TZ } }, views: { $sum: 1 }, v: { $addToSet: "$vid" } } },
      { $project: { views: 1, visitors: { $size: "$v" } } },
    ],
    AGG
  );
  const map = new Map(rows.map((r) => [r._id, r]));
  const nowHour = new Date(Date.now() + IST_MS).getUTCHours();
  return Array.from({ length: nowHour + 1 }, (_, h) => ({
    date: String(h),
    views: map.get(h)?.views || 0,
    visitors: map.get(h)?.visitors || 0,
  }));
};

const loadTours = async ({ includeHidden = false } = {}) => {
  const q1 = { categoryType: "Virtual Tour" };
  const q2 = {};
  if (!includeHidden) {
    q1.productStatus = "Yes";
    q2.productStatus = "Yes";
  }
  const [a, b] = await Promise.all([
    Product.find(q1).select("tourName urlName tourURL thumbImage productStatus createdAt").lean(),
    Product360.find(q2).select("name virtualTourLink thumbImage productStatus createdAt").lean(),
  ]);
  return [
    ...a.map((t) => ({
      id: String(t._id),
      kind: "Product",
      name: t.tourName || t.urlName || "Untitled",
      url: t.tourURL || "",
      thumb: t.thumbImage || "",
      status: t.productStatus,
      createdAt: t.createdAt,
    })),
    ...b.map((t) => ({
      id: String(t._id),
      kind: "Product360",
      name: t.name || "Untitled",
      url: t.virtualTourLink || "",
      thumb: t.thumbImage || "",
      status: t.productStatus,
      createdAt: t.createdAt,
    })),
  ];
};

const viewStats = async (match) => {
  const rows = await TourView.aggregate(
    [
      { $match: match },
      { $group: { _id: "$tourId", views: { $sum: 1 }, v: { $addToSet: "$vid" }, last: { $max: "$ts" } } },
      { $project: { views: 1, last: 1, visitors: { $size: "$v" } } },
    ],
    AGG
  );
  return new Map(rows.map((r) => [String(r._id), r]));
};

const fail = (res, label, e) => {
  console.error(`[ANALYTICS] ${label}:`, e.message);
  return res.status(500).json({ success: false, message: "Failed to load analytics" });
};

// ---------- GET /admin/analytics/overview?days=30|all ----------
export const getOverview = async (req, res) => {
  try {
    const r = resolveRange(req.query.days);
    const { days, from } = r;
    const match = tsMatch(from);
    const prevMatch = r.prevFrom ? tsMatch(r.prevFrom, r.prevTo) : null;

    const [totalViews, uniqueVisitors, viewsToday, views7d, views30d, prevViews, trend, devices, countries, tours, first] =
      await Promise.all([
        TourView.countDocuments(match),
        uniqueCount(match),
        TourView.countDocuments({ ts: { $gte: startOfTodayIST() } }),
        TourView.countDocuments({ ts: { $gte: new Date(Date.now() - 7 * DAY) } }),
        TourView.countDocuments({ ts: { $gte: new Date(Date.now() - 30 * DAY) } }),
        prevMatch ? TourView.countDocuments(prevMatch) : Promise.resolve(null),
        r.unit === "hour" ? hourlyTrend(match) : dailyTrend(match, from),
        groupBy("device", 5, match),
        groupBy("country", 10, match),
        loadTours({ includeHidden: true }),
        TourView.findOne().sort({ ts: 1 }).select("ts").lean(),
      ]);

    const thirty = Date.now() - 30 * DAY;
    res.json({
      success: true,
      data: {
        rangeDays: days, range: r.key, trendUnit: r.unit,
        totalTours: tours.length,
        liveTours: tours.filter((t) => t.status === "Yes").length,
        toursAdded30d: tours.filter((t) => new Date(t.createdAt).getTime() >= thirty).length,
        totalViews,
        uniqueVisitors,
        viewsToday,
        views7d,
        views30d,
        prevViews,
        trend,
        devices,
        countries,
        trackingSince: first?.ts || null,
      },
    });
  } catch (e) {
    return fail(res, "overview", e);
  }
};

// ---------- GET /admin/analytics/tours?days=30&sort=most|least&limit=10&q=&includeHidden=1 ----------
export const getTours = async (req, res) => {
  try {
    const r = resolveRange(req.query.days);
    const { days } = r;
    const match = tsMatch(r.from);
    const sort = req.query.sort === "least" ? "least" : "most";
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 500);
    const q = String(req.query.q || "").trim().toLowerCase();

    const [tours, stats] = await Promise.all([
      loadTours({ includeHidden: req.query.includeHidden === "1" }),
      viewStats(match),
    ]);

    let rows = tours.map((t) => {
      const s = stats.get(t.id);
      return { ...t, views: s?.views || 0, visitors: s?.visitors || 0, lastViewed: s?.last || null };
    });
    if (q) rows = rows.filter((r) => r.name.toLowerCase().includes(q));
    rows.sort(
      sort === "least"
        ? (a, b) => a.views - b.views || new Date(a.createdAt) - new Date(b.createdAt)
        : (a, b) => b.views - a.views || a.name.localeCompare(b.name)
    );
    res.json({ success: true, data: { rangeDays: days, range: r.key, trendUnit: r.unit, total: rows.length, tours: rows.slice(0, limit) } });
  } catch (e) {
    return fail(res, "tours", e);
  }
};

// ---------- GET /admin/analytics/latest?limit=10 ----------
export const getLatest = async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
    const [tours, stats] = await Promise.all([loadTours({ includeHidden: true }), viewStats({})]);
    const rows = tours
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit)
      .map((t) => {
        const s = stats.get(t.id);
        return { ...t, views: s?.views || 0, visitors: s?.visitors || 0, lastViewed: s?.last || null };
      });
    res.json({ success: true, data: { tours: rows } });
  } catch (e) {
    return fail(res, "latest", e);
  }
};

// ---------- GET /admin/analytics/tours/:id?days=30|all ----------
export const getTourDetail = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid tour id" });

    let tour = await Product.findById(id).select("tourName urlName tourURL thumbImage productStatus createdAt").lean();
    let kind = "Product";
    let info;
    if (tour) {
      info = { name: tour.tourName || tour.urlName || "Untitled", url: tour.tourURL || "" };
    } else {
      tour = await Product360.findById(id).select("name virtualTourLink thumbImage productStatus createdAt").lean();
      kind = "Product360";
      if (tour) info = { name: tour.name || "Untitled", url: tour.virtualTourLink || "" };
    }
    if (!tour) return res.status(404).json({ success: false, message: "Tour not found" });

    const r = resolveRange(req.query.days);
    const { days, from } = r;
    const base = { tourId: new mongoose.Types.ObjectId(id) };
    const match = { ...base, ...tsMatch(from) };
    const prevMatch = r.prevFrom ? { ...base, ...tsMatch(r.prevFrom, r.prevTo) } : null;

    const [views, visitors, prevViews, trend, devices, oses, browsers, countries, cities, referrers, hoursRaw, returningRaw, allTime, first, last, allStats] =
      await Promise.all([
        TourView.countDocuments(match),
        uniqueCount(match),
        prevMatch ? TourView.countDocuments(prevMatch) : Promise.resolve(null),
        r.unit === "hour" ? hourlyTrend(match) : dailyTrend(match, from),
        groupBy("device", 5, match),
        groupBy("os", 6, match),
        groupBy("browser", 6, match),
        groupBy("country", 10, match),
        groupBy("city", 10, match),
        groupBy("referrer", 10, match),
        TourView.aggregate(
          [{ $match: match }, { $group: { _id: { $hour: { date: "$ts", timezone: TZ } }, views: { $sum: 1 } } }],
          AGG
        ),
        TourView.aggregate(
          [{ $match: match }, { $group: { _id: "$vid", n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $count: "c" }],
          AGG
        ),
        TourView.countDocuments(base),
        TourView.findOne(base).sort({ ts: 1 }).select("ts").lean(),
        TourView.findOne(base).sort({ ts: -1 }).select("ts").lean(),
        viewStats(tsMatch(from)),
      ]);

    const hourMap = new Map(hoursRaw.map((h) => [h._id, h.views]));
    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, views: hourMap.get(h) || 0 }));
    const peak = trend.reduce((m, d) => (d.views > (m?.views || 0) ? d : m), null);
    const spanDays = days || Math.max(trend.length, 1);
    const rank = 1 + [...allStats.entries()].filter(([k, s]) => k !== id && s.views > views).length;

    res.json({
      success: true,
      data: {
        tour: {
          id,
          kind,
          name: info.name,
          url: info.url,
          thumb: tour.thumbImage || "",
          status: tour.productStatus,
          createdAt: tour.createdAt,
        },
        rangeDays: days, range: r.key, trendUnit: r.unit,
        views,
        uniqueVisitors: visitors,
        returningVisitors: returningRaw[0]?.c || 0,
        prevViews,
        avgPerDay: Math.round((views / spanDays) * 10) / 10,
        peakDay: r.unit === "day" && peak && peak.views > 0 ? peak : null,
        rank: views > 0 ? rank : null,
        allTimeViews: allTime,
        firstView: first?.ts || null,
        lastView: last?.ts || null,
        trend,
        hours,
        devices,
        os: oses,
        browsers,
        countries,
        cities,
        referrers,
      },
    });
  } catch (e) {
    return fail(res, "tour detail", e);
  }
};

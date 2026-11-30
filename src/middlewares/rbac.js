import jwt from "jsonwebtoken";
import User from "../models/userModel.js";
import { ACCESS_RULES } from "../config/permissions.js";

export const isSuperAdmin = (u) => Boolean(u) && u.role === "admin";
export const canManageUsers = (u) => isSuperAdmin(u) || (u?.permissions || []).includes("users");

const deny = (res, message) => res.status(403).json({ success: false, status: "error", message });

export const requireSuperAdmin = (req, res, next) =>
  isSuperAdmin(req.user) ? next() : deny(res, "Only the Super Admin can do this");

export const requireUserManager = (req, res, next) =>
  canManageUsers(req.user) ? next() : deny(res, "You do not have permission to manage users");

// Runs before every /admin route. Requests without a token pass through untouched
// (public website calls); requests WITH a token are checked against the user's pages.
// Fine-grained Showcase360 button permissions, stored on the user as "showcase360:<action>".
const showcaseAction = (method, path) => {
  const m = String(method || "").toUpperCase();
  if (m === "GET" && path === "/admin/products/passwords") return "showcase360:password";
  if (m === "PUT" && /^\/admin\/products\/[a-f0-9]{24}\/password$/.test(path)) return "showcase360:password";
  if (m === "PATCH" && /^\/admin\/products\/[a-f0-9]{24}\/status$/.test(path)) return "showcase360:visibility";
  if (/^\/admin\/products\/[a-f0-9]{24}$/.test(path)) {
    if (m === "PUT") return "showcase360:edit";
    if (m === "DELETE") return "showcase360:delete";
  }
  if (m === "DELETE" && path === "/admin/products/thumb-image") return "showcase360:edit";
  return null;
};

export const rbacGuard = async (req, res, next) => {
  try {
    if (req.method === "OPTIONS") return next();
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) return next();

    let decoded;
    try {
      decoded = jwt.verify(header.split(" ")[1], process.env.JWT_SECRET);
    } catch {
      return next(); // invalid token: the route's own protect() will reject it
    }

    const user = await User.findById(decoded.id).select("role permissions isActive");
    if (!user) return next();
    if (user.isActive === false) return deny(res, "Your account has been disabled");
    if (user.role === "admin") return next();

    const path = req.originalUrl.split("?")[0].toLowerCase().replace(/\/{2,}/g, "/").replace(/\/$/, "");
    const rule = ACCESS_RULES.find((r) => path === r.prefix || path.startsWith(r.prefix + "/"));
    if (!rule) return next();

    if (rule.readOpen && (req.method === "GET" || req.method === "HEAD")) return next();
    const granted = rule.perms.some((p) => (user.permissions || []).includes(p));
    if (!granted) return deny(res, "You do not have access to this section");
    const have = user.permissions || [];
    const need = showcaseAction(req.method, path);
    if (need && !have.includes("commercial") && !have.includes(need)) {
      return deny(res, "You do not have permission to do this action");
    }
    return next();
  } catch (err) {
    console.error("rbacGuard error:", err.message);
    return res.status(500).json({ success: false, status: "error", message: "Authorization check failed" });
  }
};

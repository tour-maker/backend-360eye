import crypto from "crypto";
import User from "../models/userModel.js";
import { ALL_PERMISSIONS } from "../config/permissions.js";
import { isSuperAdmin } from "../middlewares/rbac.js";

const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const FIELDS = "email name jobTitle role permissions isActive lastLoginAt createdAt";
const fail = (res, code, message) => res.status(code).json({ success: false, message });

const cleanPerms = (input) => {
  const arr = Array.isArray(input) ? input : [];
  return [...new Set(arr.map(String))].filter((p) => ALL_PERMISSIONS.includes(p));
};

export const listUsers = async (_req, res) => {
  const users = await User.find().select(FIELDS).sort({ createdAt: 1 }).lean();
  res.status(200).json({ success: true, users });
};

export const createUser = async (req, res) => {
  try {
    const { name, jobTitle, email, password, permissions } = req.body;
    if (!name || !String(name).trim()) return fail(res, 400, "Name is required");
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) return fail(res, 400, "A valid email is required");
    if (password && String(password).length < 8) return fail(res, 400, "Password must be at least 8 characters");
    if (await User.findOne({ email: cleanEmail })) return fail(res, 400, "A user with this email already exists");

    let perms = cleanPerms(permissions);
    if (!isSuperAdmin(req.user)) perms = perms.filter((p) => p !== "users");

    const user = await User.create({
      name: String(name).trim(),
      jobTitle: String(jobTitle || "").trim(),
      email: cleanEmail,
      password: password ? String(password) : crypto.randomBytes(24).toString("hex"),
      role: "staff",
      permissions: perms,
      isActive: true,
    });
    const saved = await User.findById(user._id).select(FIELDS).lean();
    res.status(201).json({ success: true, message: "User created", user: saved });
  } catch (err) {
    console.error("createUser error:", err);
    fail(res, 500, "Failed to create user");
  }
};

export const updateUser = async (req, res) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) return fail(res, 404, "User not found");
    if (target.role === "admin") return fail(res, 403, "Super Admin accounts cannot be changed here");

    const { name, jobTitle, permissions, isActive, password } = req.body;
    if (name !== undefined) {
      if (!String(name).trim()) return fail(res, 400, "Name cannot be empty");
      target.name = String(name).trim();
    }
    if (jobTitle !== undefined) target.jobTitle = String(jobTitle).trim();
    if (permissions !== undefined) {
      let perms = cleanPerms(permissions);
      if (!isSuperAdmin(req.user)) {
        perms = perms.filter((p) => p !== "users");
        if ((target.permissions || []).includes("users")) perms.push("users");
      }
      target.permissions = perms;
    }
    if (isActive !== undefined) target.isActive = isActive === true || isActive === "true";
    if (password) {
      if (String(password).length < 8) return fail(res, 400, "Password must be at least 8 characters");
      target.password = String(password);
    }
    await target.save();
    const saved = await User.findById(target._id).select(FIELDS).lean();
    res.status(200).json({ success: true, message: "User updated", user: saved });
  } catch (err) {
    console.error("updateUser error:", err);
    fail(res, 500, "Failed to update user");
  }
};

export const deleteUser = async (req, res) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) return fail(res, 404, "User not found");
    if (target.role === "admin") return fail(res, 403, "Super Admin accounts cannot be deleted");
    if (String(target._id) === String(req.user._id)) return fail(res, 400, "You cannot delete your own account");
    await User.findByIdAndDelete(target._id);
    res.status(200).json({ success: true, message: "User deleted" });
  } catch (err) {
    console.error("deleteUser error:", err);
    fail(res, 500, "Failed to delete user");
  }
};

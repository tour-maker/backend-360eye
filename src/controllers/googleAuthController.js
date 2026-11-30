import { OAuth2Client } from "google-auth-library";
import User from "../models/userModel.js";
import { createSendToken } from "./adminController.js";

const fail = (res, code, message) => res.status(code).json({ status: "error", success: false, message });

// Public: tells the login page whether Google sign-in is set up and whether passwords still work.
export const googleConfig = (_req, res) => {
  res.status(200).json({
    success: true,
    clientId: process.env.GOOGLE_CLIENT_ID || null,
    passwordLoginEnabled: process.env.PASSWORD_LOGIN_ENABLED !== "false",
  });
};

export const googleLogin = async (req, res) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) return fail(res, 503, "Google sign-in is not configured yet");

    const credential = req.body && req.body.credential;
    if (!credential || typeof credential !== "string") return fail(res, 400, "Missing Google credential");

    let payload;
    try {
      const ticket = await new OAuth2Client(clientId).verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch (_e) {
      return fail(res, 401, "Google sign-in could not be verified. Please try again.");
    }
    if (!payload || !payload.email || payload.email_verified !== true) {
      return fail(res, 401, "Your Google email is not verified");
    }

    const email = String(payload.email).toLowerCase();
    const user = await User.findOne({ email });
    if (!user) {
      return fail(res, 403, `${email} has not been added to the admin panel. Ask an administrator to add you under Users.`);
    }
    if (user.isActive === false) return fail(res, 403, "Your account has been disabled. Please contact the administrator.");

    const update = { lastLoginAt: new Date() };
    if (!user.name && payload.name) { update.name = payload.name; user.name = payload.name; }
    await User.updateOne({ _id: user._id }, { $set: update });

    createSendToken(user, 200, res);
  } catch (error) {
    console.error("Google login error:", error.message);
    fail(res, 500, "Google sign-in failed");
  }
};

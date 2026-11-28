import { Router } from "express";
import { ObjectId } from "mongodb";
import { withDb } from "../db.js";
import {
  verifyPassword,
  signToken,
  requireAuth,
  loginUserPayload,
  sanitizeStaff,
  sanitizeStudent,
} from "../auth.js";

const router = Router();

const SUPPORT_LOGIN_MSG =
  "Support staff do not have login access. Please contact the Admin.";

/**
 * POST /api/auth/login { email, password }
 * → { token, user }
 */
router.post("/login", withDb, async (req, res) => {
  const email = String(req.body?.email || "")
    .trim()
    .toLowerCase();
  const password = String(req.body?.password || "");

  if (!email || !password) {
    return res
      .status(400)
      .json({ error: "Email and password are required." });
  }

  const staff = await req.db.collection("staff").findOne({ email });
  if (staff) {
    if (staff.role === "support") {
      return res.status(403).json({ error: SUPPORT_LOGIN_MSG });
    }
    if (!staff.passwordHash || !verifyPassword(password, staff.passwordHash)) {
      return res
        .status(401)
        .json({ error: "Invalid email or password." });
    }
    if (staff.status === "inactive") {
      return res
        .status(403)
        .json({ error: "Your account is inactive. Please contact the Admin." });
    }
    return res.json({ token: signToken(staff), user: loginUserPayload(staff, "staff") });
  }

  const student = await req.db.collection("students").findOne({ email });
  if (student) {
    if (!student.passwordHash || !verifyPassword(password, student.passwordHash)) {
      return res
        .status(401)
        .json({ error: "Invalid email or password." });
    }
    if (student.status === "inactive") {
      return res
        .status(403)
        .json({ error: "Your account is inactive. Please contact the Admin." });
    }
    return res.json({
      // Student docs carry no `role` field (sanitizeStudent adds it) — pass it
      // explicitly so the JWT's role claim is set for /api/students/me and
      // self-service PATCHes.
      token: signToken({ ...student, role: "student" }),
      user: loginUserPayload(student, "student"),
    });
  }

  return res.status(401).json({ error: "Invalid email or password." });
});

/**
 * GET /api/auth/me (Bearer)
 * Re-reads the account from the DB so role/status changes apply immediately.
 */
router.get("/me", withDb, requireAuth, async (req, res) => {
  let id = null;
  try {
    id = new ObjectId(req.auth.sub);
  } catch {
    return res.status(401).json({ error: "Invalid or expired token. Please log in again." });
  }

  const staff = await req.db.collection("staff").findOne({ _id: id });
  if (staff) {
    if (staff.role === "support") {
      return res.status(403).json({ error: SUPPORT_LOGIN_MSG });
    }
    return res.json(sanitizeStaff(staff, staff.role));
  }

  const student = await req.db.collection("students").findOne({ _id: id });
  if (student) return res.json(sanitizeStudent(student));

  return res.status(404).json({ error: "Account not found." });
});

/**
 * PATCH /api/auth/profile { name?, phone?, image?, address? }
 * Self-service contact details only — role, class, session, email and IDs
 * are never editable from here (they belong to the admin dashboard).
 */
router.patch("/profile", withDb, requireAuth, async (req, res) => {
  let id = null;
  try {
    id = new ObjectId(req.auth.sub);
  } catch {
    return res.status(401).json({ error: "Invalid or expired token. Please log in again." });
  }

  const body = { ...(req.body || {}) };
  const updates = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) return res.status(400).json({ error: "Name cannot be empty." });
    updates.name = name;
  }
  if (body.phone !== undefined) updates.phone = String(body.phone).trim();
  if (body.address !== undefined) updates.address = String(body.address).trim();
  if (body.image !== undefined) updates.image = String(body.image).trim();
  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: "No valid fields to update." });
  }
  updates.updatedAt = new Date();

  const isStaff = (await req.db.collection("staff").countDocuments({ _id: id })) > 0;
  const collection = isStaff ? req.db.collection("staff") : req.db.collection("students");

  const result = await collection.updateOne({ _id: id }, { $set: updates });
  if (!result.matchedCount) {
    return res.status(404).json({ error: "Account not found." });
  }

  const updated = await collection.findOne({ _id: id });
  res.json(isStaff ? sanitizeStaff(updated, updated.role) : sanitizeStudent(updated));
});

export default router;

import { Router } from "express";
import { withDb } from "../db.js";
import {
  requireAuth,
  requireRoles,
  hashPassword,
  sanitizeStudent,
} from "../auth.js";
import { escapeRegex, parsePagination, pagesOf, toObjectId } from "../util.js";

const router = Router();

const SELF_FIELDS = ["name", "phone", "address", "guardianPhone"];
const ADMIN_FIELDS = [
  "name",
  "email",
  "phone",
  "gender",
  "dateOfBirth",
  "address",
  "guardianName",
  "guardianPhone",
  "sessionId",
  "classId",
  "admissionDate",
  "status",
  "image",
  "rollNo",
];

async function nextStudentId(db) {
  const docs = await db
    .collection("students")
    .find({}, { projection: { studentId: 1 } })
    .toArray();
  let max = 0;
  for (const d of docs) {
    const m = /^BAF-\d{4}-(\d+)$/.exec(String(d.studentId || ""));
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return `BAF-2026-${String(max + 1).padStart(3, "0")}`;
}

async function nextRollNo(db, classId) {
  const last = await db
    .collection("students")
    .find({ classId })
    .sort({ rollNo: -1 })
    .limit(1)
    .toArray();
  return last.length ? Number(last[0].rollNo || 0) + 1 : 1;
}

async function ensureUniqueStudentEmail(db, email, excludeId = null) {
  const query = { email };
  if (excludeId) query._id = { $ne: excludeId };
  const clash = await db
    .collection("students")
    .findOne(query, { projection: { _id: 1 } });
  return !clash;
}

/* ------------------------------------------------------------------ */
/* GET /api/students — list (any authenticated user)                   */
/* ------------------------------------------------------------------ */
router.get("/", withDb, requireAuth, async (req, res) => {
  const filter = {};
  if (req.query.sessionId) filter.sessionId = String(req.query.sessionId);
  if (req.query.classId) filter.classId = String(req.query.classId);
  if (req.query.status === "active" || req.query.status === "inactive") {
    filter.status = req.query.status;
  }
  if (req.query.q && String(req.query.q).trim()) {
    const rx = new RegExp(escapeRegex(String(req.query.q).trim()), "i");
    filter.$or = [
      { name: rx },
      { email: rx },
      { studentId: rx },
      { guardianName: rx },
    ];
  }

  const { page, limit, skip } = parsePagination(req.query);
  const collection = req.db.collection("students");
  const [total, docs] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .find(filter)
      .sort({ studentId: 1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  res.json({
    items: docs.map(sanitizeStudent),
    total,
    page,
    pages: pagesOf(total, limit),
  });
});

/* ------------------------------------------------------------------ */
/* GET /api/students/me — the logged-in student's own record          */
/* ------------------------------------------------------------------ */
router.get("/me", withDb, requireAuth, async (req, res) => {
  if (req.auth.role !== "student") {
    return res
      .status(403)
      .json({ error: "This route is only available to students." });
  }
  const id = toObjectId(req.auth.sub);
  if (!id) return res.status(401).json({ error: "Invalid or expired token." });
  const doc = await req.db.collection("students").findOne({ _id: id });
  if (!doc) return res.status(404).json({ error: "Student not found." });
  res.json(sanitizeStudent(doc));
});

/* ------------------------------------------------------------------ */
/* GET /api/students/:id                                               */
/* ------------------------------------------------------------------ */
router.get("/:id", withDb, requireAuth, async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid student id." });
  const doc = await req.db.collection("students").findOne({ _id: id });
  if (!doc) return res.status(404).json({ error: "Student not found." });
  res.json(sanitizeStudent(doc));
});

/* ------------------------------------------------------------------ */
/* POST /api/students — admin only                                     */
/* ------------------------------------------------------------------ */
router.post("/", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();

  if (!name) return res.status(400).json({ error: "Student name is required." });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "A valid email is required." });
  }
  if (!body.sessionId) return res.status(400).json({ error: "sessionId is required." });
  if (!body.classId) return res.status(400).json({ error: "classId is required." });

  const db = req.db;
  const sessionId = String(body.sessionId);
  const classId = String(body.classId);

  const [session, klass] = await Promise.all([
    db.collection("sessions").findOne({ _id: toObjectId(sessionId) }),
    db.collection("classes").findOne({ _id: toObjectId(classId) }),
  ]);
  if (!session) return res.status(404).json({ error: "Session not found." });
  if (!klass) return res.status(404).json({ error: "Class not found." });
  if (klass.sessionId !== sessionId) {
    return res
      .status(400)
      .json({ error: "The selected class does not belong to the selected session." });
  }

  const collection = db.collection("students");
  if (!(await ensureUniqueStudentEmail(db, email))) {
    return res
      .status(409)
      .json({ error: "A student with this email already exists." });
  }

  const doc = {
    studentId: await nextStudentId(db),
    rollNo: await nextRollNo(db, classId),
    name,
    email,
    phone: String(body.phone || "").trim(),
    gender: String(body.gender || "").trim(),
    dateOfBirth: body.dateOfBirth || null,
    address: String(body.address || "").trim(),
    guardianName: String(body.guardianName || "").trim(),
    guardianPhone: String(body.guardianPhone || "").trim(),
    sessionId,
    sessionName: session.name,
    classId,
    className: klass.name,
    admissionDate: body.admissionDate || new Date().toISOString().slice(0, 10),
    status: body.status === "inactive" ? "inactive" : "active",
    image:
      String(body.image || "").trim() ||
      `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(name)}`,
    // Students always get login credentials; password defaults to 123456.
    passwordHash: hashPassword(String(body.password || "123456")),
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await collection.insertOne(doc);
  const created = await collection.findOne({ _id: result.insertedId });
  res.status(201).json(sanitizeStudent(created));
});

/* ------------------------------------------------------------------ */
/* PATCH /api/students/:id — admin (full) or the student (own profile) */
/* ------------------------------------------------------------------ */
router.patch("/:id", withDb, requireAuth, async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid student id." });

  const db = req.db;
  const collection = db.collection("students");
  const existing = await collection.findOne({ _id: id });
  if (!existing) return res.status(404).json({ error: "Student not found." });

  const isSelf =
    req.auth.role === "student" && String(req.auth.sub) === String(id);
  const isAdmin = req.auth.role === "admin";

  if (!isSelf && !isAdmin) {
    return res
      .status(403)
      .json({ error: "You do not have permission to update this student." });
  }

  const body = { ...(req.body || {}) };
  delete body._id;
  delete body.studentId;
  delete body.passwordHash;
  delete body.createdAt;

  const allowed = isSelf ? SELF_FIELDS : ADMIN_FIELDS;
  const updates = {};
  for (const field of allowed) {
    if (body[field] !== undefined) updates[field] = body[field];
  }
  // Students may change their own password too.
  if (isSelf && body.password) {
    updates.passwordHash = hashPassword(String(body.password));
  }
  if (!isAdmin) {
    delete body.email; // students can never touch login email via self-edit
  }

  if (updates.status !== undefined) {
    if (!["active", "inactive"].includes(updates.status)) {
      return res.status(400).json({ error: "Status must be active or inactive." });
    }
  }

  if (updates.email !== undefined && isAdmin) {
    const email = String(updates.email).trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "A valid email is required." });
    }
    updates.email = email;
    if (!(await ensureUniqueStudentEmail(db, email, id))) {
      return res
        .status(409)
        .json({ error: "A student with this email already exists." });
    }
  }

  // Admin changing placement → refresh denormalised names + roll number.
  const changingClass =
    isAdmin &&
    updates.classId !== undefined &&
    String(updates.classId) !== existing.classId;
  const changingSession =
    isAdmin &&
    updates.sessionId !== undefined &&
    String(updates.sessionId) !== existing.sessionId;

  if (changingSession || changingClass) {
    const sessionId = String(updates.sessionId ?? existing.sessionId);
    const classId = String(updates.classId ?? existing.classId);
    const [session, klass] = await Promise.all([
      db.collection("sessions").findOne({ _id: toObjectId(sessionId) }),
      db.collection("classes").findOne({ _id: toObjectId(classId) }),
    ]);
    if (!session) return res.status(404).json({ error: "Session not found." });
    if (!klass) return res.status(404).json({ error: "Class not found." });
    if (klass.sessionId !== sessionId) {
      return res
        .status(400)
        .json({ error: "The selected class does not belong to the selected session." });
    }
    updates.sessionId = sessionId;
    updates.sessionName = session.name;
    updates.classId = classId;
    updates.className = klass.name;
    if (changingClass && updates.rollNo === undefined) {
      updates.rollNo = await nextRollNo(db, classId);
    }
  }

  if (updates.rollNo !== undefined) {
    const rollNo = Number(updates.rollNo);
    if (!Number.isFinite(rollNo) || rollNo < 1) {
      return res.status(400).json({ error: "rollNo must be a positive number." });
    }
    updates.rollNo = rollNo;
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: "No valid fields to update." });
  }
  updates.updatedAt = new Date();

  await collection.updateOne({ _id: id }, { $set: updates });
  const updated = await collection.findOne({ _id: id });
  res.json(sanitizeStudent(updated));
});

/* ------------------------------------------------------------------ */
/* DELETE /api/students/:id — admin only                               */
/* ------------------------------------------------------------------ */
router.delete("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid student id." });
  const result = await req.db.collection("students").deleteOne({ _id: id });
  if (!result.deletedCount) {
    return res.status(404).json({ error: "Student not found." });
  }
  res.json({ success: true, message: "Student deleted." });
});

export default router;

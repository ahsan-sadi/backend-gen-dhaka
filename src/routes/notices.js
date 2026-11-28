import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth, requireRoles } from "../auth.js";
import { escapeRegex, parsePagination, pagesOf, toObjectId } from "../util.js";

const router = Router();

/* ------------------------------------------------------------------ */
/* Domain rules                                                        */
/* ------------------------------------------------------------------ */

const AUDIENCES = ["all", "staff", "teachers", "students"];
const PRIORITIES = ["normal", "important", "urgent"];

/**
 * Which audiences each role may read.
 * - admin & principal see every notice (they run the school)
 * - teachers see school/staff-wide + teacher-targeted notices
 * - students see school-wide + student-targeted notices (further narrowed
 *   by class targeting below)
 */
function visibleAudiences(role) {
  if (role === "admin" || role === "principal") return null; // null = no audience filter
  if (role === "teacher") return ["all", "staff", "teachers"];
  return ["all", "students"]; // student
}

/** Audience + class targeting filter for the viewer's role. */
function visibilityFilter(req, studentClassId = "") {
  const role = req.auth.role;
  const filter = {};
  const audiences = visibleAudiences(role);
  if (audiences) filter.audience = { $in: audiences };

  if (role === "student") {
    // Class-targeted notices only reach students of that class. The JWT
    // carries no classId, so the caller passes the freshly-read value.
    filter.$or = [
      { classId: { $in: ["", null] } },
      ...(studentClassId ? [{ classId: studentClassId }] : []),
    ];
  }
  return filter;
}

function sanitizeNotice(doc) {
  return {
    id: String(doc._id),
    _id: String(doc._id),
    title: doc.title || "",
    body: doc.body || "",
    audience: doc.audience || "all",
    priority: doc.priority || "normal",
    sessionId: doc.sessionId || "",
    classId: doc.classId || "",
    date: doc.date || "",
    createdByName: doc.createdByName || "",
    createdByRole: doc.createdByRole || "",
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

/** Validates the writable fields; returns { error } or { values }. */
function readNoticeBody(body) {
  const title = String(body?.title || "").trim();
  const text = String(body?.body || "").trim();
  if (!title) return { error: "Title is required." };
  if (title.length > 160) return { error: "Keep the title under 160 characters." };
  if (!text) return { error: "Notice text is required." };

  const audience = String(body?.audience || "all");
  if (!AUDIENCES.includes(audience)) return { error: "Invalid audience." };

  const priority = String(body?.priority || "normal");
  if (!PRIORITIES.includes(priority)) return { error: "Invalid priority." };

  let date = String(body?.date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    date = new Date().toISOString().slice(0, 10);
  }

  return {
    values: {
      title,
      body: text,
      audience,
      priority,
      sessionId: String(body?.sessionId || ""),
      classId: String(body?.classId || ""),
      date,
    },
  };
}

/* ------------------------------------------------------------------ */
/* GET /api/notices/public — NO auth: school-wide notices for the      */
/* website home page. Only audience "all" without class targeting is   */
/* public; staff/teacher/student + class notices stay internal.        */
/* ------------------------------------------------------------------ */
router.get("/public", withDb, async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 6, 1), 12);

  const docs = await req.db
    .collection("notices")
    .find({ audience: "all", classId: { $in: ["", null] } })
    .sort({ date: -1, createdAt: -1 })
    .limit(limit)
    .toArray();

  res.json(
    docs.map((d) => ({
      id: String(d._id),
      title: d.title || "",
      body: d.body || "",
      priority: d.priority || "normal",
      date: d.date || "",
      createdByName: d.createdByName || "",
      createdAt: d.createdAt || null,
    })),
  );
});

/* ------------------------------------------------------------------ */
/* GET /api/notices — list, role-filtered, envelope {items,total,...}  */
/* ------------------------------------------------------------------ */
router.get("/", withDb, requireAuth, async (req, res) => {
  // Students need their current class for class-targeted notices (the JWT
  // has no classId claim) — one small lookup, only for students.
  let studentClassId = "";
  if (req.auth.role === "student") {
    const me = await req.db
      .collection("students")
      .findOne({ _id: toObjectId(String(req.auth.sub)) }, { projection: { classId: 1 } });
    studentClassId = me?.classId ? String(me.classId) : "";
  }
  const filter = visibilityFilter(req, studentClassId);
  const { q, audience, priority } = req.query;
  const { page: p, limit: l, skip } = parsePagination(req.query);

  if (q && String(q).trim()) {
    const rx = new RegExp(escapeRegex(String(q).trim()), "i");
    filter.$and = filter.$and || [];
    filter.$and.push({ $or: [{ title: rx }, { body: rx }] });
  }
  if (
    (req.auth.role === "admin" || req.auth.role === "principal") &&
    audience &&
    AUDIENCES.includes(String(audience))
  ) {
    filter.audience = String(audience);
  }
  if (priority && PRIORITIES.includes(String(priority))) {
    filter.priority = String(priority);
  }

  const collection = req.db.collection("notices");
  const [total, docs] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .find(filter)
      .sort({ date: -1, createdAt: -1 })
      .skip(skip)
      .limit(l)
      .toArray(),
  ]);

  res.json({
    items: docs.map(sanitizeNotice),
    total,
    page: p,
    pages: pagesOf(total, l),
  });
});

/* ------------------------------------------------------------------ */
/* POST /api/notices — admin only                                      */
/* ------------------------------------------------------------------ */
router.post("/", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const read = readNoticeBody(req.body);
  if (read.error) return res.status(400).json({ error: read.error });

  const now = new Date().toISOString();
  const doc = {
    ...read.values,
    createdByName: req.auth.name || "",
    createdByRole: req.auth.role || "admin",
    createdAt: now,
    updatedAt: now,
  };
  const result = await req.db.collection("notices").insertOne(doc);
  res.status(201).json(sanitizeNotice({ ...doc, _id: result.insertedId }));
});

/* ------------------------------------------------------------------ */
/* PATCH /api/notices/:id — admin only                                 */
/* ------------------------------------------------------------------ */
router.patch("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid notice id." });

  const collection = req.db.collection("notices");
  const existing = await collection.findOne({ _id: id });
  if (!existing) return res.status(404).json({ error: "Notice not found." });

  const read = readNoticeBody({ ...existing, ...(req.body || {}) });
  if (read.error) return res.status(400).json({ error: read.error });

  const updates = { ...read.values, updatedAt: new Date().toISOString() };
  await collection.updateOne({ _id: id }, { $set: updates });

  const updated = await collection.findOne({ _id: id });
  res.json(sanitizeNotice(updated));
});

/* ------------------------------------------------------------------ */
/* DELETE /api/notices/:id — admin only                                */
/* ------------------------------------------------------------------ */
router.delete("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid notice id." });

  const result = await req.db.collection("notices").deleteOne({ _id: id });
  if (!result.deletedCount) {
    return res.status(404).json({ error: "Notice not found." });
  }
  res.json({ success: true, message: "Notice deleted." });
});

export default router;

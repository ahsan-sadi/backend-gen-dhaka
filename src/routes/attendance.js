import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth, requireRoles } from "../auth.js";
import { toObjectId } from "../util.js";

const router = Router();

/* ------------------------------------------------------------------ */
/* Domain rules                                                        */
/* ------------------------------------------------------------------ */

const STATUSES = ["present", "absent", "late", "leave"];
const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One document per class per day:
 *   { classId, sessionId, date, records: [{ studentId, status }], markedBy, ... }
 * `studentId` here is the student's Mongo _id as a string (matches `docId()`
 * on the frontend). Re-marking a class for the same day upserts the document.
 */

function sanitizeRecord(record) {
  return {
    studentId: record.studentId || "",
    status: STATUSES.includes(record.status) ? record.status : "present",
  };
}

function sanitizeDay(doc) {
  return {
    id: String(doc._id),
    _id: String(doc._id),
    classId: doc.classId || "",
    sessionId: doc.sessionId || "",
    date: doc.date || "",
    records: (doc.records || []).map(sanitizeRecord),
    markedBy: doc.markedBy || "",
    markedByName: doc.markedByName || "",
    updatedAt: doc.updatedAt || null,
  };
}

/** True when the caller may read every class (admin/principal). */
function canReadAll(role) {
  return role === "admin" || role === "principal";
}

/** True when the caller is the class teacher of `classTeacherId`. */
function isClassTeacher(auth, classTeacherId) {
  return Boolean(classTeacherId) && String(auth.sub) === String(classTeacherId);
}

/* ------------------------------------------------------------------ */
/* GET /api/attendance?classId=&date= — read a day (or recent days)    */
/* ------------------------------------------------------------------ */
router.get("/", withDb, requireAuth, async (req, res) => {
  const { classId, date } = req.query;
  if (!classId) return res.status(400).json({ error: "classId is required." });

  const classes = req.db.collection("classes");
  const klass = await classes.findOne({ _id: toObjectId(String(classId)) });
  if (!klass) return res.status(404).json({ error: "Class not found." });

  if (!canReadAll(req.auth.role) && req.auth.role !== "teacher") {
    return res.status(403).json({ error: "Only staff can read class attendance." });
  }
  if (
    req.auth.role === "teacher" &&
    !isClassTeacher(req.auth, klass.classTeacherId)
  ) {
    return res
      .status(403)
      .json({ error: "You can only read attendance for your own classes." });
  }

  const filter = { classId: String(classId) };
  if (date) {
    if (!DATE_RX.test(String(date))) {
      return res.status(400).json({ error: "date must be YYYY-MM-DD." });
    }
    filter.date = String(date);
  }

  const docs = await req.db
    .collection("attendance")
    .find(filter)
    .sort({ date: -1 })
    .limit(date ? 1 : 60)
    .toArray();

  res.json({ items: docs.map(sanitizeDay), total: docs.length });
});

/* ------------------------------------------------------------------ */
/* POST /api/attendance — admin or the class's own teacher (upsert)    */
/* ------------------------------------------------------------------ */
router.post("/", withDb, requireAuth, async (req, res) => {
  const classId = String(req.body?.classId || "");
  const date = String(req.body?.date || "");
  const rawRecords = Array.isArray(req.body?.records) ? req.body.records : [];

  if (!classId) return res.status(400).json({ error: "classId is required." });
  if (!DATE_RX.test(date)) {
    return res.status(400).json({ error: "date must be YYYY-MM-DD." });
  }
  if (!rawRecords.length) {
    return res.status(400).json({ error: "At least one student record is required." });
  }

  const classes = req.db.collection("classes");
  const klass = await classes.findOne({ _id: toObjectId(classId) });
  if (!klass) return res.status(404).json({ error: "Class not found." });

  const role = req.auth.role;
  const allowed =
    role === "admin" || isClassTeacher(req.auth, klass.classTeacherId);
  if (!allowed) {
    return res
      .status(403)
      .json({ error: "Only the class teacher or an admin can mark attendance." });
  }

  // Validate + dedupe (last entry wins) before writing.
  const seen = new Set();
  const records = [];
  for (const entry of rawRecords) {
    const studentId = String(entry?.studentId || "");
    const status = String(entry?.status || "");
    if (!studentId || !STATUSES.includes(status)) {
      return res
        .status(400)
        .json({ error: "Each record needs a studentId and a valid status." });
    }
    if (seen.has(studentId)) continue;
    seen.add(studentId);
    records.push({ studentId, status });
  }

  const now = new Date().toISOString();
  const doc = {
    classId,
    sessionId: String(klass.sessionId || ""),
    date,
    records,
    markedBy: String(req.auth.sub || ""),
    markedByName: req.auth.name || "",
    updatedAt: now,
  };

  const collection = req.db.collection("attendance");
  await collection.updateOne(
    { classId, date },
    { $set: doc, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );

  const saved = await collection.findOne({ classId, date });
  res.status(201).json(sanitizeDay(saved));
});

/* ------------------------------------------------------------------ */
/* GET /api/attendance/me — a student's own history                    */
/* ------------------------------------------------------------------ */
router.get("/me", withDb, requireAuth, requireRoles("student"), async (req, res) => {
  const studentId = String(req.auth.sub || "");
  const docs = await req.db
    .collection("attendance")
    .find({ "records.studentId": studentId })
    .sort({ date: -1 })
    .limit(120)
    .toArray();

  // Flatten to one row per school day with this student's status.
  const items = docs
    .map((doc) => {
      const mine = (doc.records || []).find(
        (record) => String(record.studentId) === studentId,
      );
      if (!mine) return null;
      return {
        date: doc.date,
        classId: doc.classId || "",
        status: STATUSES.includes(mine.status) ? mine.status : "present",
        markedByName: doc.markedByName || "",
      };
    })
    .filter(Boolean);

  const summary = { present: 0, absent: 0, late: 0, leave: 0, total: items.length };
  for (const item of items) summary[item.status] = (summary[item.status] || 0) + 1;

  res.json({ items, summary, total: items.length });
});

/* ------------------------------------------------------------------ */
/* GET /api/attendance/summary — whole-school roll call (admin/principal) */
/* ------------------------------------------------------------------ */
router.get(
  "/summary",
  withDb,
  requireAuth,
  requireRoles("admin", "principal"),
  async (req, res) => {
    const days = Math.min(
      Math.max(Number.parseInt(req.query.days, 10) || 30, 1),
      180,
    );
    const since = new Date(Date.now() - (days - 1) * 86400000)
      .toISOString()
      .slice(0, 10);

    const docs = await req.db
      .collection("attendance")
      .find({ date: { $gte: since } })
      .toArray();

    const totals = { present: 0, absent: 0, late: 0, leave: 0 };
    const byClass = new Map();
    let markedDays = 0;

    for (const doc of docs) {
      markedDays += 1;
      const key = String(doc.classId || "");
      if (!byClass.has(key)) {
        byClass.set(key, { classId: key, present: 0, absent: 0, late: 0, leave: 0 });
      }
      const bucket = byClass.get(key);
      for (const record of doc.records || []) {
        const status = STATUSES.includes(record.status) ? record.status : "present";
        totals[status] += 1;
        bucket[status] += 1;
      }
    }

    const rate = (bucket) => {
      const sum = bucket.present + bucket.absent + bucket.late + bucket.leave;
      return sum ? Math.round((bucket.present / sum) * 100) : null;
    };

    res.json({
      since,
      days,
      markedDays,
      totals,
      presentRate: rate(totals),
      byClass: [...byClass.values()].map((bucket) => ({
        ...bucket,
        presentRate: rate(bucket),
      })),
    });
  },
);

export default router;

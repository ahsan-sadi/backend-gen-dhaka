import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth, requireRoles } from "../auth.js";
import { toObjectId } from "../util.js";

const router = Router();

function shape(doc) {
  return { ...doc, id: String(doc._id) };
}

async function loadSession(db, sessionId) {
  const id = toObjectId(sessionId);
  if (!id) return null;
  return db.collection("sessions").findOne({ _id: id });
}

async function validateClassTeacher(db, classTeacherId) {
  const id = toObjectId(classTeacherId);
  if (!id) return { error: "Invalid class teacher id." };
  const doc = await db.collection("staff").findOne({ _id: id });
  if (!doc) return { error: "Class teacher not found." };
  if (doc.role !== "teacher") {
    return { error: "Class teacher must be a staff member with the teacher role." };
  }
  return { doc };
}

/* GET /api/classes?sessionId= — any authenticated user */
router.get("/", withDb, requireAuth, async (req, res) => {
  const filter = {};
  if (req.query.sessionId) filter.sessionId = String(req.query.sessionId);
  const docs = await req.db
    .collection("classes")
    .find(filter)
    .sort({ sortOrder: 1 })
    .toArray();
  res.json(docs.map(shape));
});

/* GET /api/classes/:id — any authenticated user */
router.get("/:id", withDb, requireAuth, async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid class id." });
  const doc = await req.db.collection("classes").findOne({ _id: id });
  if (!doc) return res.status(404).json({ error: "Class not found." });
  res.json(shape(doc));
});

/* POST /api/classes — admin only */
router.post("/", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || "").trim();
  if (!name) return res.status(400).json({ error: "Class name is required." });
  if (!body.sessionId) return res.status(400).json({ error: "sessionId is required." });

  const db = req.db;
  const session = await loadSession(db, body.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found." });

  const collection = db.collection("classes");
  const clash = await collection.findOne({ name, sessionId: String(session._id) });
  if (clash) {
    return res
      .status(409)
      .json({ error: "A class with this name already exists in that session." });
  }

  let classTeacherId = null;
  let classTeacherName = null;
  if (body.classTeacherId) {
    const check = await validateClassTeacher(db, body.classTeacherId);
    if (check.error) return res.status(400).json({ error: check.error });
    classTeacherId = String(check.doc._id);
    classTeacherName = check.doc.name;
  }

  const doc = {
    name,
    sessionId: String(session._id),
    sessionName: session.name,
    medium: session.medium,
    ...(classTeacherId ? { classTeacherId, classTeacherName } : {}),
    capacity: Number.isFinite(Number(body.capacity)) && Number(body.capacity) > 0
      ? Number(body.capacity)
      : 30,
    sortOrder: Number.isFinite(Number(body.sortOrder))
      ? Number(body.sortOrder)
      : (await collection.countDocuments({ sessionId: String(session._id) })) + 1,
    isActive: body.isActive !== false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await collection.insertOne(doc);
  const created = await collection.findOne({ _id: result.insertedId });
  res.status(201).json(shape(created));
});

/* PATCH /api/classes/:id — admin only */
router.patch("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid class id." });

  const db = req.db;
  const collection = db.collection("classes");
  const existing = await collection.findOne({ _id: id });
  if (!existing) return res.status(404).json({ error: "Class not found." });

  const body = { ...(req.body || {}) };
  delete body._id;
  delete body.createdAt;

  const updates = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!name) return res.status(400).json({ error: "Class name cannot be empty." });
    const clash = await collection.findOne({
      name,
      sessionId: body.sessionId ? String(body.sessionId) : existing.sessionId,
      _id: { $ne: id },
    });
    if (clash) {
      return res
        .status(409)
        .json({ error: "A class with this name already exists in that session." });
    }
    updates.name = name;
  }

  if (body.sessionId !== undefined) {
    const session = await loadSession(db, body.sessionId);
    if (!session) return res.status(404).json({ error: "Session not found." });
    updates.sessionId = String(session._id);
    updates.sessionName = session.name;
    updates.medium = session.medium;
  }

  if (body.classTeacherId !== undefined) {
    if (body.classTeacherId === null || body.classTeacherId === "") {
      updates.classTeacherId = null;
      updates.classTeacherName = null;
    } else {
      const check = await validateClassTeacher(db, body.classTeacherId);
      if (check.error) return res.status(400).json({ error: check.error });
      updates.classTeacherId = String(check.doc._id);
      updates.classTeacherName = check.doc.name;
    }
  }

  if (body.capacity !== undefined) {
    const capacity = Number(body.capacity);
    if (!Number.isFinite(capacity) || capacity < 1) {
      return res.status(400).json({ error: "Capacity must be a positive number." });
    }
    updates.capacity = capacity;
  }
  if (body.sortOrder !== undefined) {
    updates.sortOrder = Number.isFinite(Number(body.sortOrder))
      ? Number(body.sortOrder)
      : existing.sortOrder;
  }
  if (body.isActive !== undefined) updates.isActive = Boolean(body.isActive);

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: "No valid fields to update." });
  }
  updates.updatedAt = new Date();

  await collection.updateOne({ _id: id }, { $set: updates });
  const updated = await collection.findOne({ _id: id });
  res.json(shape(updated));
});

/* DELETE /api/classes/:id — admin only, refused while students are enrolled */
router.delete("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid class id." });

  const db = req.db;
  const students = await db
    .collection("students")
    .countDocuments({ classId: String(id) });
  if (students > 0) {
    return res.status(409).json({
      error: `Cannot delete this class: ${students} student(s) are still enrolled.`,
    });
  }

  const result = await db.collection("classes").deleteOne({ _id: id });
  if (!result.deletedCount) return res.status(404).json({ error: "Class not found." });
  res.json({ success: true, message: "Class deleted." });
});

export default router;

import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth, requireRoles } from "../auth.js";
import { toObjectId } from "../util.js";

const router = Router();

const MEDIUMS = ["English Medium", "English Version"];
const PERIODS = ["July to June", "January to December"];
const NAMES = ["Morning Session", "Afternoon Session"];

function shape(doc) {
  return { ...doc, id: String(doc._id) };
}

/* GET /api/sessions — any authenticated user */
router.get("/", withDb, requireAuth, async (req, res) => {
  const docs = await req.db
    .collection("sessions")
    .find({})
    .sort({ sortOrder: 1 })
    .toArray();
  res.json(docs.map(shape));
});

/* GET /api/sessions/public — NO auth: the sessions + classes shown on the
   public website (home page section, footer). Admin keeps them current
   through Dashboard → Sessions & Classes. */
router.get("/public", withDb, async (req, res) => {
  const [sessionDocs, classDocs] = await Promise.all([
    req.db.collection("sessions").find({}).sort({ sortOrder: 1 }).toArray(),
    req.db.collection("classes").find({}).sort({ sortOrder: 1 }).toArray(),
  ]);

  res.json(
    sessionDocs.map((session) => ({
      id: String(session._id),
      name: session.name || "",
      medium: session.medium || "",
      period: session.period || "",
      startMonth: session.startMonth || "",
      endMonth: session.endMonth || "",
      sortOrder: Number.isFinite(Number(session.sortOrder))
        ? Number(session.sortOrder)
        : 0,
      isActive: session.isActive !== false,
      classes: classDocs
        .filter((klass) => String(klass.sessionId) === String(session._id))
        .map((klass) => klass.name)
        .filter(Boolean),
    })),
  );
});

/* GET /api/sessions/:id — any authenticated user */
router.get("/:id", withDb, requireAuth, async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid session id." });
  const doc = await req.db.collection("sessions").findOne({ _id: id });
  if (!doc) return res.status(404).json({ error: "Session not found." });
  res.json(shape(doc));
});

/* POST /api/sessions — admin only */
router.post("/", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || "").trim();
  const medium = String(body.medium || "").trim();
  const period = String(body.period || "").trim();

  if (!NAMES.includes(name)) {
    return res
      .status(400)
      .json({ error: "Session name must be Morning Session or Afternoon Session." });
  }
  if (!MEDIUMS.includes(medium)) {
    return res.status(400).json({ error: "Medium must be English Medium or English Version." });
  }
  if (!PERIODS.includes(period)) {
    return res.status(400).json({ error: "Period must be July to June or January to December." });
  }

  const collection = req.db.collection("sessions");
  const clash = await collection.findOne({ name });
  if (clash) return res.status(409).json({ error: "A session with this name already exists." });

  const months = period === "July to June"
    ? { startMonth: "July", endMonth: "June" }
    : { startMonth: "January", endMonth: "December" };

  const doc = {
    name,
    medium,
    period,
    ...months,
    sortOrder: Number.isFinite(Number(body.sortOrder))
      ? Number(body.sortOrder)
      : (await collection.countDocuments({})) + 1,
    isActive: body.isActive !== false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await collection.insertOne(doc);
  const created = await collection.findOne({ _id: result.insertedId });
  res.status(201).json(shape(created));
});

/* PATCH /api/sessions/:id — admin only */
router.patch("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid session id." });

  const collection = req.db.collection("sessions");
  const existing = await collection.findOne({ _id: id });
  if (!existing) return res.status(404).json({ error: "Session not found." });

  const body = { ...(req.body || {}) };
  delete body._id;
  delete body.createdAt;

  const updates = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (!NAMES.includes(name)) {
      return res
        .status(400)
        .json({ error: "Session name must be Morning Session or Afternoon Session." });
    }
    const clash = await collection.findOne({ name, _id: { $ne: id } });
    if (clash) return res.status(409).json({ error: "A session with this name already exists." });
    updates.name = name;
  }
  if (body.medium !== undefined) {
    if (!MEDIUMS.includes(String(body.medium).trim())) {
      return res
        .status(400)
        .json({ error: "Medium must be English Medium or English Version." });
    }
    updates.medium = String(body.medium).trim();
  }
  if (body.period !== undefined) {
    const period = String(body.period).trim();
    if (!PERIODS.includes(period)) {
      return res.status(400).json({ error: "Period must be July to June or January to December." });
    }
    updates.period = period;
    if (period === "July to June") {
      updates.startMonth = "July";
      updates.endMonth = "June";
    } else {
      updates.startMonth = "January";
      updates.endMonth = "December";
    }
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

/* DELETE /api/sessions/:id — admin only, refused while classes/students exist */
router.delete("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid session id." });

  const db = req.db;
  const [classes, students] = await Promise.all([
    db.collection("classes").countDocuments({ sessionId: String(id) }),
    db.collection("students").countDocuments({ sessionId: String(id) }),
  ]);
  if (classes > 0 || students > 0) {
    return res.status(409).json({
      error: `Cannot delete this session: it still has ${classes} class(es) and ${students} enrolled student(s).`,
    });
  }

  const result = await db.collection("sessions").deleteOne({ _id: id });
  if (!result.deletedCount) return res.status(404).json({ error: "Session not found." });
  res.json({ success: true, message: "Session deleted." });
});

export default router;

import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth, requireRoles } from "../auth.js";
import { toObjectId } from "../util.js";

const router = Router();

/* ------------------------------------------------------------------ */
/* Domain rules                                                        */
/* ------------------------------------------------------------------ */

const METHODS = ["cash", "bkash", "nagad", "bank", "cheque", "card"];
const MONTH_RX = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Two collections power this module:
 *   feeStructures — one doc per class: what that class owes each month
 *                   { classId, sessionId, monthlyFee, admissionFee,
 *                     transportFee, notes, ... }
 *   feePayments   — one doc per receipt
 *                   { studentId, classId, month: "YYYY-MM", amount, method,
 *                     reference, note, paidAt: "YYYY-MM-DD", ... }
 * Dues are computed on read: expected (class structure) − paid (receipts
 * for the month), so nothing drifts out of sync when a fee changes.
 */

/** Parses a money amount; rounded number, or null when invalid. */
function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 10000000) return null;
  return Math.round(n * 100) / 100;
}

function currentMonth() {
  return new Date().toISOString().slice(0, 7);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function sanitizeStructure(doc) {
  return {
    id: String(doc._id),
    _id: String(doc._id),
    classId: doc.classId || "",
    sessionId: doc.sessionId || "",
    monthlyFee: Number(doc.monthlyFee || 0),
    admissionFee: Number(doc.admissionFee || 0),
    transportFee: Number(doc.transportFee || 0),
    notes: doc.notes || "",
    updatedByName: doc.updatedByName || "",
    updatedAt: doc.updatedAt || null,
  };
}

function sanitizePayment(doc) {
  return {
    id: String(doc._id),
    _id: String(doc._id),
    studentId: doc.studentId || "",
    studentName: doc.studentName || "",
    studentIdNo: doc.studentIdNo || "",
    classId: doc.classId || "",
    className: doc.className || "",
    sessionId: doc.sessionId || "",
    month: doc.month || "",
    amount: Number(doc.amount || 0),
    method: METHODS.includes(doc.method) ? doc.method : "cash",
    reference: doc.reference || "",
    note: doc.note || "",
    paidAt: doc.paidAt || "",
    recordedByName: doc.recordedByName || "",
    createdAt: doc.createdAt || null,
  };
}

/** expected vs paid → "paid" | "partial" | "due" | "no-fee" */
function dueStatus(expected, paid) {
  if (!(expected > 0)) return "no-fee";
  if (paid >= expected) return "paid";
  return paid > 0 ? "partial" : "due";
}

/* ------------------------------------------------------------------ */
/* GET /api/fees/structures — every class with its fee setup          */
/* ------------------------------------------------------------------ */
router.get(
  "/structures",
  withDb,
  requireAuth,
  requireRoles("admin", "principal"),
  async (req, res) => {
    const db = req.db;
    const [classes, sessions, structures] = await Promise.all([
      db.collection("classes").find().sort({ sortOrder: 1 }).toArray(),
      db.collection("sessions").find().toArray(),
      db.collection("feeStructures").find().toArray(),
    ]);

    const sessionNames = new Map(
      sessions.map((s) => [String(s._id), s.name || ""]),
    );
    const byClass = new Map(
      structures.map((s) => [String(s.classId), s]),
    );

    res.json({
      items: classes.map((klass) => {
        const structure = byClass.get(String(klass._id)) || null;
        return {
          classId: String(klass._id),
          className: klass.name || "",
          sessionId: String(klass.sessionId || ""),
          sessionName: sessionNames.get(String(klass.sessionId)) || "",
          structure: structure ? sanitizeStructure(structure) : null,
        };
      }),
      total: classes.length,
    });
  },
);

/* ------------------------------------------------------------------ */
/* PUT /api/fees/structures/:classId — admin upserts a class's fees   */
/* ------------------------------------------------------------------ */
router.put(
  "/structures/:classId",
  withDb,
  requireAuth,
  requireRoles("admin"),
  async (req, res) => {
    const classId = String(req.params.classId || "");
    const klass = await req.db
      .collection("classes")
      .findOne({ _id: toObjectId(classId) });
    if (!klass) return res.status(404).json({ error: "Class not found." });

    const monthlyFee = money(req.body?.monthlyFee);
    const admissionFee = money(req.body?.admissionFee ?? 0);
    const transportFee = money(req.body?.transportFee ?? 0);
    if (monthlyFee === null || admissionFee === null || transportFee === null) {
      return res
        .status(400)
        .json({ error: "Fees must be numbers between 0 and 10,000,000." });
    }

    const now = new Date().toISOString();
    const doc = {
      classId,
      sessionId: String(klass.sessionId || ""),
      monthlyFee,
      admissionFee,
      transportFee,
      notes: String(req.body?.notes || "").trim().slice(0, 300),
      updatedByName: req.auth.name || "",
      updatedAt: now,
    };

    const collection = req.db.collection("feeStructures");
    await collection.updateOne(
      { classId },
      { $set: doc, $setOnInsert: { createdAt: now } },
      { upsert: true },
    );
    const saved = await collection.findOne({ classId });
    res.json(sanitizeStructure(saved));
  },
);

/* ------------------------------------------------------------------ */
/* DELETE /api/fees/structures/:classId — clear a class's fee setup   */
/* ------------------------------------------------------------------ */
router.delete(
  "/structures/:classId",
  withDb,
  requireAuth,
  requireRoles("admin"),
  async (req, res) => {
    const classId = String(req.params.classId || "");
    const result = await req.db
      .collection("feeStructures")
      .deleteOne({ classId });
    if (!result.deletedCount) {
      return res
        .status(404)
        .json({ error: "No fee structure set for that class." });
    }
    res.json({ success: true, message: "Fee structure removed." });
  },
);

/* ------------------------------------------------------------------ */
/* GET /api/fees/payments — receipts (admin/principal)                */
/* ------------------------------------------------------------------ */
router.get(
  "/payments",
  withDb,
  requireAuth,
  requireRoles("admin", "principal"),
  async (req, res) => {
    const filter = {};
    const month = String(req.query.month || "");
    if (MONTH_RX.test(month)) filter.month = month;
    if (req.query.classId) filter.classId = String(req.query.classId);

    const docs = await req.db
      .collection("feePayments")
      .find(filter)
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(300)
      .toArray();

    // Payments keep a snapshot of the student, but names are refreshed
    // from the live record when the student still exists.
    const ids = [...new Set(docs.map((d) => String(d.studentId)))]
      .map(toObjectId)
      .filter(Boolean);
    const students = ids.length
      ? await req.db
          .collection("students")
          .find({ _id: { $in: ids } })
          .toArray()
      : [];
    const byId = new Map(students.map((s) => [String(s._id), s]));

    res.json({
      items: docs.map((doc) => {
        const shape = sanitizePayment(doc);
        const student = byId.get(shape.studentId);
        if (student) {
          shape.studentName = student.name || shape.studentName;
          shape.className = student.className || shape.className;
          shape.studentIdNo = student.studentId || shape.studentIdNo;
        }
        return shape;
      }),
      total: docs.length,
    });
  },
);

/* ------------------------------------------------------------------ */
/* POST /api/fees/payments — admin records a receipt                  */
/* ------------------------------------------------------------------ */
router.post(
  "/payments",
  withDb,
  requireAuth,
  requireRoles("admin"),
  async (req, res) => {
    const studentId = String(req.body?.studentId || "");
    const month = String(req.body?.month || "");
    const amount = money(req.body?.amount);
    const method = String(req.body?.method || "cash");

    if (!MONTH_RX.test(month)) {
      return res.status(400).json({ error: "Month must be in YYYY-MM format." });
    }
    if (amount === null || amount <= 0) {
      return res
        .status(400)
        .json({ error: "Amount must be greater than 0." });
    }
    if (!METHODS.includes(method)) {
      return res.status(400).json({ error: "Invalid payment method." });
    }

    const student = await req.db
      .collection("students")
      .findOne({ _id: toObjectId(studentId) });
    if (!student) {
      return res.status(404).json({ error: "Student not found." });
    }

    const now = new Date().toISOString();
    const paidAt = DATE_RX.test(String(req.body?.paidAt || ""))
      ? String(req.body.paidAt)
      : now.slice(0, 10);

    const doc = {
      studentId,
      studentName: student.name || "",
      studentIdNo: student.studentId || "",
      classId: String(student.classId || ""),
      className: student.className || "",
      sessionId: String(student.sessionId || ""),
      month,
      amount,
      method,
      reference: String(req.body?.reference || "").trim().slice(0, 60),
      note: String(req.body?.note || "").trim().slice(0, 200),
      paidAt,
      recordedBy: String(req.auth.sub || ""),
      recordedByName: req.auth.name || "",
      createdAt: now,
    };

    const result = await req.db.collection("feePayments").insertOne(doc);
    res.status(201).json(sanitizePayment({ ...doc, _id: result.insertedId }));
  },
);

/* ------------------------------------------------------------------ */
/* DELETE /api/fees/payments/:id — void a receipt (admin)             */
/* ------------------------------------------------------------------ */
router.delete(
  "/payments/:id",
  withDb,
  requireAuth,
  requireRoles("admin"),
  async (req, res) => {
    const id = toObjectId(req.params.id);
    if (!id) return res.status(400).json({ error: "Invalid payment id." });

    const result = await req.db.collection("feePayments").deleteOne({ _id: id });
    if (!result.deletedCount) {
      return res.status(404).json({ error: "Payment not found." });
    }
    res.json({ success: true, message: "Payment record voided." });
  },
);

/* ------------------------------------------------------------------ */
/* GET /api/fees/dues?month= — per-student expected/paid/due          */
/* ------------------------------------------------------------------ */
router.get(
  "/dues",
  withDb,
  requireAuth,
  requireRoles("admin", "principal"),
  async (req, res) => {
    const month = MONTH_RX.test(String(req.query.month || ""))
      ? String(req.query.month)
      : currentMonth();

    const db = req.db;
    const [students, structures, payments] = await Promise.all([
      db.collection("students").find().sort({ className: 1, name: 1 }).toArray(),
      db.collection("feeStructures").find().toArray(),
      db.collection("feePayments").find({ month }).toArray(),
    ]);

    const structByClass = new Map(
      structures.map((s) => [String(s.classId), s]),
    );
    const paidByStudent = new Map();
    for (const payment of payments) {
      const key = String(payment.studentId || "");
      paidByStudent.set(
        key,
        (paidByStudent.get(key) || 0) + Number(payment.amount || 0),
      );
    }

    const items = students.map((student) => {
      const structure = structByClass.get(String(student.classId || ""));
      const expected = Number(structure?.monthlyFee || 0);
      const paid = round2(paidByStudent.get(String(student._id)) || 0);
      const due = Math.max(0, round2(expected - paid));
      return {
        studentId: String(student._id),
        studentIdNo: student.studentId || "",
        name: student.name || "",
        classId: String(student.classId || ""),
        className: student.className || "",
        expected,
        paid,
        due,
        status: dueStatus(expected, paid),
      };
    });

    const totals = {
      expected: 0,
      paid: 0,
      due: 0,
      students: items.length,
      paidCount: 0,
      dueCount: 0,
      noFeeCount: 0,
    };
    for (const item of items) {
      totals.expected += item.expected;
      totals.paid += item.paid;
      totals.due += item.due;
      if (item.status === "paid") totals.paidCount += 1;
      else if (item.status === "no-fee") totals.noFeeCount += 1;
      else totals.dueCount += 1;
    }
    totals.expected = round2(totals.expected);
    totals.paid = round2(totals.paid);
    totals.due = round2(totals.due);

    res.json({ month, items, totals });
  },
);

/* ------------------------------------------------------------------ */
/* GET /api/fees/me — a student's own fees + receipt history          */
/* ------------------------------------------------------------------ */
router.get(
  "/me",
  withDb,
  requireAuth,
  requireRoles("student"),
  async (req, res) => {
    const student = await req.db
      .collection("students")
      .findOne({ _id: toObjectId(String(req.auth.sub)) });
    if (!student) return res.status(404).json({ error: "Student not found." });

    const classId = String(student.classId || "");
    const [structure, payments] = await Promise.all([
      classId
        ? req.db.collection("feeStructures").findOne({ classId })
        : null,
      req.db
        .collection("feePayments")
        .find({ studentId: String(student._id) })
        .sort({ paidAt: -1, createdAt: -1 })
        .limit(120)
        .toArray(),
    ]);

    const month = currentMonth();
    const expected = Number(structure?.monthlyFee || 0);
    const paid = round2(
      payments
        .filter((p) => p.month === month)
        .reduce((sum, p) => sum + Number(p.amount || 0), 0),
    );
    const due = Math.max(0, round2(expected - paid));

    res.json({
      month,
      className: student.className || "",
      classId,
      monthlyFee: expected,
      admissionFee: Number(structure?.admissionFee || 0),
      transportFee: Number(structure?.transportFee || 0),
      notes: structure?.notes || "",
      expected,
      paid,
      due,
      status: dueStatus(expected, paid),
      items: payments.map(sanitizePayment),
      total: payments.length,
    });
  },
);

export default router;

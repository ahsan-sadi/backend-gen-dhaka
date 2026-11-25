import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth } from "../auth.js";

const router = Router();

/** GET /api/stats/overview — any authenticated user */
router.get("/overview", withDb, requireAuth, async (req, res) => {
  const db = req.db;
  const staffCol = db.collection("staff");
  const studentCol = db.collection("students");

  const [principal, admin, teacher, support, studentsTotal, studentsActive, bySession, byClass] =
    await Promise.all([
      staffCol.countDocuments({ role: "principal" }),
      staffCol.countDocuments({ role: "admin" }),
      staffCol.countDocuments({ role: "teacher" }),
      staffCol.countDocuments({ role: "support" }),
      studentCol.countDocuments({}),
      studentCol.countDocuments({ status: "active" }),
      studentCol
        .aggregate([
          { $group: { _id: "$sessionName", count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
        ])
        .toArray(),
      studentCol
        .aggregate([
          {
            $group: {
              _id: { className: "$className", sessionName: "$sessionName" },
              count: { $sum: 1 },
            },
          },
          { $sort: { "_id.sessionName": 1, "_id.className": 1 } },
        ])
        .toArray(),
    ]);

  res.json({
    staff: {
      principal,
      admin,
      teacher,
      support,
      total: principal + admin + teacher + support,
    },
    students: {
      total: studentsTotal,
      active: studentsActive,
      bySession: bySession.map((s) => ({ name: s._id || "", count: s.count })),
      byClass: byClass.map((c) => ({
        className: c._id?.className || "",
        sessionName: c._id?.sessionName || "",
        count: c.count,
      })),
    },
  });
});

export default router;

import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth, requireRoles, hashPassword, sanitizeStaff } from "../auth.js";
import {
  ROLES,
  escapeRegex,
  parsePagination,
  pagesOf,
  toObjectId,
} from "../util.js";

const router = Router();

const QUOTAS = {
  principal: { limit: 1, label: "principal" },
  admin: { limit: 8, label: "admin staff" },
  teacher: { limit: 9999, label: "teachers" },
  support: { limit: 9999, label: "supporting staff" },
};

const ID_PREFIX = {
  principal: "PRIN",
  admin: "ADM",
  teacher: "TCH",
  support: "SUP",
};

const DEFAULT_CATEGORY = {
  principal: "Management",
  admin: "Administration",
  teacher: "Teaching Staff",
  support: "Support Staff",
};

/** Fields a client may set on create/update. */
const WRITABLE = [
  "name",
  "email",
  "phone",
  "role",
  "category",
  "department",
  "subjects",
  "qualification",
  "address",
  "gender",
  "dateOfBirth",
  "joiningDate",
  "salary",
  "duty",
  "image",
  "status",
];

function quotaError(role, current) {
  const q = QUOTAS[role];
  return `Only ${q.limit} ${q.label} are allowed (currently ${current}).`;
}

async function nextEmployeeId(db, role) {
  const prefix = ID_PREFIX[role];
  const docs = await db
    .collection("staff")
    .find({ employeeId: new RegExp(`^${prefix}-`) }, { projection: { employeeId: 1 } })
    .toArray();
  let max = 0;
  for (const d of docs) {
    const n = Number.parseInt(String(d.employeeId).split("-")[1], 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

async function ensureUniqueEmail(db, email, excludeId = null) {
  const query = { email };
  if (excludeId) query._id = { $ne: excludeId };
  const clash = await db.collection("staff").findOne(query, { projection: { _id: 1 } });
  return !clash;
}

/* ------------------------------------------------------------------ */
/* GET /api/staff — list (any authenticated user)                      */
/* ------------------------------------------------------------------ */
router.get("/", withDb, requireAuth, async (req, res) => {
  const { role, status, q } = req.query;
  const filter = {};
  if (role && ROLES.includes(String(role))) filter.role = String(role);
  if (status === "active" || status === "inactive") filter.status = status;
  if (q && String(q).trim()) {
    const rx = new RegExp(escapeRegex(String(q).trim()), "i");
    filter.$or = [{ name: rx }, { email: rx }, { employeeId: rx }];
  }

  const { page, limit, skip } = parsePagination(req.query);
  const collection = req.db.collection("staff");
  const [total, docs] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .find(filter)
      .sort({ employeeId: 1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  res.json({
    items: docs.map((d) => sanitizeStaff(d, req.auth.role)),
    total,
    page,
    pages: pagesOf(total, limit),
  });
});

/* ------------------------------------------------------------------ */
/* GET /api/staff/stats                                                */
/* ------------------------------------------------------------------ */
router.get("/stats", withDb, requireAuth, async (req, res) => {
  const collection = req.db.collection("staff");
  const [principal, admin, teacher, support, active, inactive] = await Promise.all([
    collection.countDocuments({ role: "principal" }),
    collection.countDocuments({ role: "admin" }),
    collection.countDocuments({ role: "teacher" }),
    collection.countDocuments({ role: "support" }),
    collection.countDocuments({ status: "active" }),
    collection.countDocuments({ status: "inactive" }),
  ]);
  res.json({
    principal,
    admin,
    teacher,
    support,
    total: principal + admin + teacher + support,
    active,
    inactive,
  });
});

/* ------------------------------------------------------------------ */
/* GET /api/staff/public — NO auth: safe directory for the website      */
/* Exposes only presentational fields of active principal/admin/teacher */
/*/supporting records (never email, phone, salary, status or login).    */
/* ------------------------------------------------------------------ */
const PUBLIC_FIELDS = {
  name: 1,
  role: 1,
  department: 1,
  subjects: 1,
  duty: 1,
  qualification: 1,
  image: 1,
  employeeId: 1,
  joiningDate: 1,
};

const PUBLIC_ROLES = ["principal", "admin", "teacher", "support"];
const ROLE_RANK = { principal: 0, admin: 1, teacher: 2, support: 3 };

router.get("/public", withDb, async (req, res) => {
  const docs = await req.db
    .collection("staff")
    .find(
      { status: "active", role: { $in: PUBLIC_ROLES } },
      { projection: PUBLIC_FIELDS },
    )
    .toArray();

  docs.sort(
    (a, b) =>
      (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) ||
      String(a.employeeId).localeCompare(String(b.employeeId)),
  );

  res.json(
    docs.map((d) => ({
      id: String(d._id),
      name: d.name || "",
      role: d.role,
      department: d.department || "",
      subjects: Array.isArray(d.subjects) ? d.subjects : [],
      duty: d.duty || "",
      qualification: d.qualification || "",
      image: d.image || "",
      employeeId: d.employeeId || "",
      joinedYear: d.joiningDate ? String(d.joiningDate).slice(0, 4) : "",
    })),
  );
});

/* ------------------------------------------------------------------ */
/* POST /api/staff (admin)                                             */
/* ------------------------------------------------------------------ */
router.post("/", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const body = req.body || {};
  const role = String(body.role || "").toLowerCase();

  if (!ROLES.includes(role)) {
    return res.status(400).json({
      error: "Role must be one of: principal, admin, teacher, support.",
    });
  }
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  if (!name) return res.status(400).json({ error: "Name is required." });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "A valid email is required." });
  }

  const collection = req.db.collection("staff");
  const current = await collection.countDocuments({ role });
  if (current >= QUOTAS[role].limit) {
    return res.status(409).json({ error: quotaError(role, current) });
  }
  if (!(await ensureUniqueEmail(req.db, email))) {
    return res.status(409).json({ error: "A staff member with this email already exists." });
  }

  const department =
    String(body.department || body.category || "").trim() ||
    DEFAULT_CATEGORY[role];

  const doc = {
    employeeId: await nextEmployeeId(req.db, role),
    name,
    email,
    phone: String(body.phone || "").trim(),
    role,
    category: String(body.category || DEFAULT_CATEGORY[role]).trim(),
    department,
    qualification: String(body.qualification || "").trim(),
    address: String(body.address || "").trim(),
    gender: String(body.gender || "").trim(),
    joiningDate: body.joiningDate || null,
    salary: Number.isFinite(Number(body.salary)) ? Number(body.salary) : 0,
    image:
      String(body.image || "").trim() ||
      `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(name)}`,
    status: body.status === "inactive" ? "inactive" : "active",
    isDemoLogin: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  if (body.dateOfBirth) doc.dateOfBirth = body.dateOfBirth;
  if (role === "teacher") {
    const subjects = Array.isArray(body.subjects)
      ? body.subjects.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 3)
      : [];
    doc.subjects = subjects.length ? subjects : ["English"];
  }
  if (role === "support") {
    doc.duty = String(body.duty || "").trim() || "Peon";
  }
  if (body.password) {
    doc.passwordHash = hashPassword(String(body.password));
  }

  const result = await collection.insertOne(doc);
  const created = await collection.findOne({ _id: result.insertedId });
  return res.status(201).json(sanitizeStaff(created, req.auth.role));
});

/* ------------------------------------------------------------------ */
/* PATCH /api/staff/:id (admin)                                        */
/* ------------------------------------------------------------------ */
router.patch("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid staff id." });

  const collection = req.db.collection("staff");
  const existing = await collection.findOne({ _id: id });
  if (!existing) return res.status(404).json({ error: "Staff member not found." });

  const body = { ...(req.body || {}) };
  delete body._id;
  delete body.employeeId;
  delete body.passwordHash;
  delete body.createdAt;

  // Never allow changing your own role.
  if (
    String(req.auth.sub) === String(existing._id) &&
    body.role !== undefined &&
    String(body.role).toLowerCase() !== existing.role
  ) {
    return res.status(403).json({ error: "You cannot change your own role." });
  }

  const updates = {};
  for (const field of WRITABLE) {
    if (body[field] === undefined) continue;
    updates[field] = body[field];
  }

  if (updates.email !== undefined) {
    const email = String(updates.email).trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "A valid email is required." });
    }
    updates.email = email;
    if (!(await ensureUniqueEmail(req.db, email, id))) {
      return res.status(409).json({ error: "A staff member with this email already exists." });
    }
  }
  if (updates.name !== undefined && !String(updates.name).trim()) {
    return res.status(400).json({ error: "Name cannot be empty." });
  }
  if (updates.name !== undefined) updates.name = String(updates.name).trim();
  if (updates.salary !== undefined) {
    updates.salary = Number.isFinite(Number(updates.salary)) ? Number(updates.salary) : 0;
  }
  if (updates.status !== undefined) {
    if (!["active", "inactive"].includes(updates.status)) {
      return res.status(400).json({ error: "Status must be active or inactive." });
    }
  }
  if (updates.role !== undefined) {
    const newRole = String(updates.role).toLowerCase();
    if (!ROLES.includes(newRole)) {
      return res.status(400).json({
        error: "Role must be one of: principal, admin, teacher, support.",
      });
    }
    if (newRole !== existing.role) {
      const others = await collection.countDocuments({
        role: newRole,
        _id: { $ne: id },
      });
      if (others >= QUOTAS[newRole].limit) {
        return res.status(409).json({ error: quotaError(newRole, others) });
      }
      updates.role = newRole;
      updates.category = updates.category || DEFAULT_CATEGORY[newRole];
      updates.department = updates.department || DEFAULT_CATEGORY[newRole];
      if (newRole === "teacher" && !Array.isArray(existing.subjects)) {
        updates.subjects = ["English"];
      }
      if (newRole === "support" && !existing.duty) updates.duty = "Peon";
    } else {
      updates.role = newRole;
    }
  }
  if (body.password) {
    updates.passwordHash = hashPassword(String(body.password));
  }
  if (Array.isArray(updates.subjects)) {
    updates.subjects = updates.subjects
      .map(String)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: "No valid fields to update." });
  }
  updates.updatedAt = new Date();

  const result = await collection.updateOne({ _id: id }, { $set: updates });
  if (!result.matchedCount) {
    return res.status(404).json({ error: "Staff member not found." });
  }
  const updated = await collection.findOne({ _id: id });
  return res.json(sanitizeStaff(updated, req.auth.role));
});

/* ------------------------------------------------------------------ */
/* DELETE /api/staff/:id (admin)                                       */
/* ------------------------------------------------------------------ */
router.delete("/:id", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const id = toObjectId(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid staff id." });

  if (String(req.auth.sub) === String(id)) {
    return res.status(403).json({ error: "You cannot delete your own account." });
  }

  const collection = req.db.collection("staff");
  const result = await collection.deleteOne({ _id: id });
  if (!result.deletedCount) {
    return res.status(404).json({ error: "Staff member not found." });
  }
  res.json({ success: true, message: "Staff member deleted." });
});

export default router;

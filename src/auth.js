import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "./config.js";

/* ------------------------------------------------------------------ */
/* Password hashing (scrypt, stored as `<salt>:<hash>`)               */
/* ------------------------------------------------------------------ */

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== "string" || !stored.includes(":")) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  try {
    const candidate = scryptSync(String(password), salt, 64);
    const expected = Buffer.from(hash, "hex");
    if (candidate.length !== expected.length) return false;
    return timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* JWT                                                                 */
/* ------------------------------------------------------------------ */

export function signToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      name: user.name,
      email: user.email,
    },
    JWT_SECRET,
    { expiresIn: "7d" },
  );
}

export function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

/* ------------------------------------------------------------------ */
/* Middleware                                                          */
/* ------------------------------------------------------------------ */

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!token) {
    return res
      .status(401)
      .json({ error: "Authentication required. Please log in." });
  }
  try {
    req.auth = verifyToken(token);
    return next();
  } catch {
    return res
      .status(401)
      .json({ error: "Invalid or expired token. Please log in again." });
  }
}

export function requireRoles(...roles) {
  return (req, res, next) => {
    if (!req.auth) {
      return res
        .status(401)
        .json({ error: "Authentication required. Please log in." });
    }
    if (!roles.includes(req.auth.role)) {
      return res
        .status(403)
        .json({ error: "You do not have permission to perform this action." });
    }
    return next();
  };
}

/* ------------------------------------------------------------------ */
/* Sanitizers                                                          */
/* ------------------------------------------------------------------ */

const STAFF_PUBLIC_FIELDS = [
  "_id",
  "employeeId",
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
  "duty",
  "image",
  "status",
  "isDemoLogin",
  "createdAt",
  "updatedAt",
];

const STUDENT_PUBLIC_FIELDS = [
  "_id",
  "studentId",
  "rollNo",
  "name",
  "email",
  "phone",
  "gender",
  "dateOfBirth",
  "address",
  "guardianName",
  "guardianPhone",
  "sessionId",
  "sessionName",
  "classId",
  "className",
  "admissionDate",
  "status",
  "image",
  "createdAt",
  "updatedAt",
];

function pick(doc, fields) {
  const out = {};
  for (const f of fields) {
    if (doc[f] !== undefined) out[f] = doc[f];
  }
  if (doc._id !== undefined) out.id = String(doc._id);
  return out;
}

/** Staff doc for API responses. passwordHash is NEVER returned. */
export function sanitizeStaff(doc, viewerRole = "teacher") {
  const out = pick(doc, STAFF_PUBLIC_FIELDS);
  if (viewerRole === "admin" || viewerRole === "principal") {
    out.salary = doc.salary;
  }
  return out;
}

/** Student doc for API responses. passwordHash is NEVER returned. */
export function sanitizeStudent(doc) {
  const out = pick(doc, STUDENT_PUBLIC_FIELDS);
  out.role = "student"; // students log in too — role must be explicit
  return out;
}

/** Shape used in the login response (`{ token, user }`). */
export function loginUserPayload(doc, kind) {
  if (kind === "student") return sanitizeStudent(doc);
  // Staff see their own record with the same visibility rules as /api/staff.
  return sanitizeStaff(doc, doc.role);
}

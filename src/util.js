import { ObjectId } from "mongodb";

export const ROLES = ["principal", "admin", "teacher", "support"];

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Case-insensitive "contains" regex match on a list of fields. */
export function textMatch(query) {
  const rx = new RegExp(escapeRegex(query), "i");
  return { $or: [{ name: rx }, { email: rx }, { employeeId: rx }, { studentId: rx }] };
}

export function parsePagination(query, { defaultLimit = 20, maxLimit = 100 } = {}) {
  let page = Number.parseInt(query.page, 10);
  let limit = Number.parseInt(query.limit, 10);
  if (!Number.isFinite(page) || page < 1) page = 1;
  if (!Number.isFinite(limit) || limit < 1) limit = defaultLimit;
  if (limit > maxLimit) limit = maxLimit;
  return { page, limit, skip: (page - 1) * limit };
}

export function pagesOf(total, limit) {
  return Math.max(1, Math.ceil(total / limit));
}

export function toObjectId(id) {
  return ObjectId.isValid(id) ? new ObjectId(id) : null;
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

import "dotenv/config";
import { randomBytes } from "node:crypto";

export const APP_NAME = "BAFWWA GEN DHAKA";
export const DB_NAME = "bafwwa_gen_dhaka";

const rawUri = (process.env.MONGO_URI || "").trim();

/** True only when a real-looking MONGO_URI has been provided. */
export const isDbConfigured = Boolean(rawUri) && !rawUri.startsWith("REPLACE_");
export const MONGO_URI = rawUri;

export const PORT = Number.parseInt(process.env.PORT || "8000", 10) || 8000;

export const IS_PROD = (process.env.NODE_ENV || "").trim().toLowerCase() === "production";

/**
 * Comma-separated browser origins allowed to call the API, e.g.
 *   CORS_ORIGIN=https://my-app.vercel.app,https://www.example.com
 * Empty ⇒ every origin is allowed (convenient in dev, lock it down in prod).
 * A trailing slash and whitespace are tolerated; duplicates are dropped.
 */
export const CORS_ORIGINS = Array.from(
  new Set(
    (process.env.CORS_ORIGIN || "")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean),
  ),
);

/**
 * ImgBB key used by POST /api/upload (the school's image host).
 * Any of the three spellings is accepted; unset ⇒ uploads answer 503.
 */
export const IMAGEBB_API_KEY = (
  process.env.IMAGEBB_API_KEY ||
  process.env.IMAGE_BB_API_KEY ||
  process.env.IMG_BBB_API_KEY ||
  ""
).trim();

/** True when .env supplied no JWT_SECRET and one was minted for this process. */
export const JWT_SECRET_IS_GENERATED = !Boolean(
  (process.env.JWT_SECRET || "").trim(),
);

/** Generated at boot when .env has no JWT_SECRET (tokens then die on restart). */
export const JWT_SECRET = JWT_SECRET_IS_GENERATED
  ? randomBytes(24).toString("hex")
  : (process.env.JWT_SECRET || "").trim();

export const DB_NOT_CONFIGURED_MSG =
  "Database not configured. Set MONGO_URI in backend-gen-dhaka/.env and restart.";

export function dbUnavailableMsg(reason) {
  return `Database unavailable (${reason}). Set MONGO_URI in backend-gen-dhaka/.env and restart.`;
}

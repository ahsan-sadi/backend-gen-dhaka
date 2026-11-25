import "dotenv/config";
import { randomBytes } from "node:crypto";

export const APP_NAME = "BAFWWA GEN DHAKA";
export const DB_NAME = "bafwwa_gen_dhaka";

const rawUri = (process.env.MONGO_URI || "").trim();

/** True only when a real-looking MONGO_URI has been provided. */
export const isDbConfigured = Boolean(rawUri) && !rawUri.startsWith("REPLACE_");
export const MONGO_URI = rawUri;

export const PORT = Number.parseInt(process.env.PORT || "8000", 10) || 8000;

/** Generated at boot when .env has no JWT_SECRET (tokens then die on restart). */
export const JWT_SECRET =
  (process.env.JWT_SECRET || "").trim() || randomBytes(24).toString("hex");

export const DB_NOT_CONFIGURED_MSG =
  "Database not configured. Set MONGO_URI in backend-gen-dhaka/.env and restart.";

export function dbUnavailableMsg(reason) {
  return `Database unavailable (${reason}). Set MONGO_URI in backend-gen-dhaka/.env and restart.`;
}

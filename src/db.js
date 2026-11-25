import { MongoClient } from "mongodb";
import {
  MONGO_URI,
  DB_NAME,
  isDbConfigured,
  DB_NOT_CONFIGURED_MSG,
  dbUnavailableMsg,
} from "./config.js";

const CONNECT_OPTS = { serverSelectionTimeoutMS: 4000, connectTimeoutMS: 4000 };
const RETRY_COOLDOWN_MS = 10_000;

let client = null;
let db = null;
let lastError = null;
let connecting = null;
let lastAttemptAt = 0;

async function open() {
  if (db) return db;
  if (!isDbConfigured) return null;

  if (connecting) return connecting;
  // After a failed attempt, pause briefly so a down DB does not hammer requests.
  if (lastError && Date.now() - lastAttemptAt < RETRY_COOLDOWN_MS) {
    throw lastError;
  }

  lastAttemptAt = Date.now();
  connecting = (async () => {
    const c = new MongoClient(MONGO_URI, CONNECT_OPTS);
    try {
      await c.connect();
      client = c;
      db = c.db(DB_NAME);
      lastError = null;
      console.log(`Connected to MongoDB — database "${DB_NAME}"`);
      return db;
    } catch (err) {
      lastError = err;
      try {
        await c.close();
      } catch {
        /* ignore */
      }
      throw err;
    } finally {
      connecting = null;
    }
  })();

  return connecting;
}

/** Best-effort connection at boot; never throws (server always starts). */
export async function connectOnBoot() {
  if (!isDbConfigured) {
    console.log(
      "⚠ MONGO_URI is not configured.\n" +
        "  Set MONGO_URI in backend-gen-dhaka/.env, then restart.\n" +
        "  The API will answer 503 until a database is available.",
    );
    return;
  }
  try {
    await open();
  } catch (err) {
    lastError = err;
    console.log(
      `⚠ Could not reach MongoDB: ${err?.message || err}\n` +
        "  Check MONGO_URI in backend-gen-dhaka/.env, then restart.",
    );
  }
}

export function dbStatus() {
  return db ? "up" : "down";
}

export function isReady() {
  return Boolean(db);
}

export async function closeDb() {
  if (client) {
    try {
      await client.close();
    } catch {
      /* ignore */
    }
  }
  client = null;
  db = null;
  lastError = null;
}

/**
 * Express middleware: attaches `req.db` or answers 503 with a readable error.
 * Used by every route that touches MongoDB.
 */
export function withDb(req, res, next) {
  open()
    .then((database) => {
      if (!database) {
        return res.status(503).json({
          error: isDbConfigured
            ? dbUnavailableMsg(lastError?.message || "connection failed")
            : DB_NOT_CONFIGURED_MSG,
        });
      }
      req.db = database;
      return next();
    })
    .catch((err) => {
      lastError = err;
      res.status(503).json({
        error: dbUnavailableMsg(err?.message || "connection failed"),
      });
    });
}

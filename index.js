import express from "express";
import cors from "cors";
import "dotenv/config";

import { APP_NAME, PORT, CORS_ORIGINS, IS_PROD, JWT_SECRET_IS_GENERATED, isDbConfigured, DB_NOT_CONFIGURED_MSG } from "./src/config.js";
import { connectOnBoot, withDb, dbStatus, closeDb } from "./src/db.js";

import authRoutes from "./src/routes/auth.js";
import staffRoutes from "./src/routes/staff.js";
import sessionRoutes from "./src/routes/sessions.js";
import classRoutes from "./src/routes/classes.js";
import studentRoutes from "./src/routes/students.js";
import statsRoutes from "./src/routes/stats.js";
import noticeRoutes from "./src/routes/notices.js";
import uploadRoutes from "./src/routes/upload.js";
import attendanceRoutes from "./src/routes/attendance.js";
import feeRoutes from "./src/routes/fees.js";
import contentRoutes from "./src/routes/content.js";

const app = express();

// Behind Render / Nginx: trust the first proxy so req.ip and the protocol
// reported to the client are the real ones.
app.set("trust proxy", 1);

/* CORS — CORS_ORIGIN is a comma-separated allow-list (the Vercel frontend,
   for example). Unset ⇒ any origin may call the API (fine for local dev,
   set it before going live). */
const corsOptions = CORS_ORIGINS.length
  ? {
      origin(origin, callback) {
        // No Origin header (curl, server-to-server, same-origin) → allow.
        callback(null, !origin || CORS_ORIGINS.includes(origin));
      },
      methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      maxAge: 86400,
    }
  : undefined;

app.use(cors(corsOptions));
// 16 MB so base64-encoded photos fit the JSON body (see src/routes/upload.js).
app.use(express.json({ limit: "16mb" }));

/* ------------------------------------------------------------------ */
/* Base routes                                                         */
/* ------------------------------------------------------------------ */

app.get("/", (req, res) => {
  res.type("text").send(APP_NAME);
});

app.get("/api", (req, res) => {
  res.json({ name: APP_NAME, status: "ok" });
});

/** Liveness/DB probe: 200 when the DB is up, 503 when it is not. */
app.get("/api/health", (req, res) => {
  const db = dbStatus();
  if (db === "up") {
    return res.json({ ok: true, db: "up", name: APP_NAME });
  }
  return res.status(503).json({
    ok: false,
    db: "down",
    name: APP_NAME,
    error: isDbConfigured
      ? "Database not reachable yet."
      : DB_NOT_CONFIGURED_MSG,
  });
});

/* ------------------------------------------------------------------ */
/* API routes                                                          */
/* ------------------------------------------------------------------ */

app.use("/api/auth", authRoutes);
app.use("/api/staff", staffRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/classes", classRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/notices", noticeRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/fees", feeRoutes);
app.use("/api/content", contentRoutes);
app.use("/api/upload", uploadRoutes);

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

app.use("/api", (req, res) => {
  res.status(404).json({ error: "Endpoint not found." });
});

app.use((req, res) => {
  res.status(404).json({ error: "Endpoint not found." });
});

// Express 5 forwards rejected promises from async routes here.
app.use((err, req, res, _next) => {
  // Body-parser failures (e.g. an oversized base64 photo) say something useful.
  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      error: "That payload is too large (16 MB max). Try a smaller image.",
    });
  }
  console.error("Request error:", err?.message || err);
  res
    .status(err?.status || err.statusCode || 500)
    .json({ error: "Something went wrong while handling that request." });
});

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

await connectOnBoot();

const server = app.listen(PORT, () => {
  console.log(`${APP_NAME} API listening on http://localhost:${PORT}`);
  console.log(
    `CORS: ${
      CORS_ORIGINS.length
        ? `only ${CORS_ORIGINS.join(", ")}`
        : "any origin (set CORS_ORIGIN to restrict)"
    }`,
  );
  if (IS_PROD && JWT_SECRET_IS_GENERATED) {
    console.warn(
      "⚠ JWT_SECRET is not set — a random one was generated, so every token " +
        "is invalidated on the next deploy/restart. Set JWT_SECRET in the " +
        "service env vars.",
    );
  }
  if (!isDbConfigured) {
    console.log(
      "Set MONGO_URI in backend-gen-dhaka/.env, then restart — API routes will answer 503 until then.",
    );
  }
});

function shutdown() {
  server.close(() => {
    closeDb().finally(() => process.exit(0));
  });
  // Failsafe: never hang forever on close.
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

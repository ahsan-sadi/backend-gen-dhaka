import express from "express";
import cors from "cors";
import "dotenv/config";

import { APP_NAME, PORT, isDbConfigured, DB_NOT_CONFIGURED_MSG } from "./src/config.js";
import { connectOnBoot, withDb, dbStatus, closeDb } from "./src/db.js";

import authRoutes from "./src/routes/auth.js";
import staffRoutes from "./src/routes/staff.js";
import sessionRoutes from "./src/routes/sessions.js";
import classRoutes from "./src/routes/classes.js";
import studentRoutes from "./src/routes/students.js";
import statsRoutes from "./src/routes/stats.js";

const app = express();

app.use(cors());
app.use(express.json());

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
  console.error("Request error:", err?.message || err);
  res
    .status(err?.status || 500)
    .json({ error: "Something went wrong while handling that request." });
});

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

await connectOnBoot();

const server = app.listen(PORT, () => {
  console.log(`${APP_NAME} API listening on http://localhost:${PORT}`);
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

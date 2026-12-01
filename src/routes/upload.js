import { Router } from "express";
import { IMAGEBB_API_KEY } from "../config.js";
import { requireAuth } from "../auth.js";

const router = Router();

/* ImgBB accepts these lifetimes (seconds); anything else is ignored. */
const EXPIRATIONS = new Set([3600, 21600, 792000]);

/** Hard cap on the decoded image (the JSON body limit is set in index.js). */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_JSON_BYTES = Math.ceil(MAX_BYTES * 1.4); // base64 overhead

const DATA_URL_RE = /^data:([^;,]+)?(;base64)?,([\s\S]*)$/;
const URL_RE = /^https?:\/\/\S+$/i;
const BASE64_RE = /^[A-Za-z0-9+/=\s]+$/;

/**
 * Accepts three shapes and normalises them to something ImgBB understands:
 *   1. a data URL          `data:image/png;base64,iVBOR…`
 *   2. bare base64          `iVBORw0…`
 *   3. a remote URL         `https://example.com/photo.jpg`
 * Returns `{ payload, kind, bytes }` or throws a `HttpError`.
 */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function normaliseImage(raw) {
  const value = String(raw).trim();
  if (!value) throw new HttpError(400, "Choose an image to upload.");

  const dataUrl = value.match(DATA_URL_RE);
  if (dataUrl) {
    const mime = (dataUrl[1] || "").toLowerCase();
    if (!mime.startsWith("image/")) {
      throw new HttpError(400, "Only image files can be uploaded.");
    }
    if (!dataUrl[2]) {
      throw new HttpError(400, "Image data must be base64 encoded.");
    }
    const bytes = Buffer.from(dataUrl[3].replace(/\s/g, ""), "base64");
    if (!bytes.length) throw new HttpError(400, "The image file is empty.");
    if (bytes.length > MAX_BYTES) {
      throw new HttpError(
        413,
        `Images must be smaller than ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`,
      );
    }
    return { payload: bytes.toString("base64"), kind: "base64", bytes: bytes.length };
  }

  if (URL_RE.test(value)) {
    return { payload: value, kind: "url", bytes: 0 };
  }

  // Bare base64 (no data: prefix) — ImgBB sniffs the type itself.
  if (value.length > 64 && BASE64_RE.test(value)) {
    const bytes = Buffer.from(value.replace(/\s/g, ""), "base64");
    if (!bytes.length) throw new HttpError(400, "The image data is not valid base64.");
    if (bytes.length > MAX_BYTES) {
      throw new HttpError(
        413,
        `Images must be smaller than ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`,
      );
    }
    return { payload: value.replace(/\s/g, ""), kind: "base64", bytes: bytes.length };
  }

  throw new HttpError(
    400,
    "Image must be a file, a data URL or an https:// image link.",
  );
}

async function pushToImgbb({ payload }, { key, name, expiration }) {
  const form = new URLSearchParams();
  form.set("key", key);
  form.set("image", payload);
  if (name) form.set("name", name);
  if (expiration) form.set("expiration", String(expiration));

  let response;
  try {
    response = await fetch("https://api.imgbb.com/1/upload", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new HttpError(502, "Could not reach the image host (ImgBB). Try again.");
  }

  let payloadJson = null;
  try {
    payloadJson = await response.json();
  } catch {
    payloadJson = null;
  }

  if (!response.ok || !payloadJson?.success) {
    const message =
      payloadJson?.error?.message ||
      payloadJson?.status_txt ||
      `ImgBB rejected the upload (${response.status}).`;
    throw new HttpError(502, message);
  }

  const data = payloadJson.data || {};
  return {
    url: data.display_url || data.url || "",
    displayUrl: data.display_url || data.url || "",
    thumb: data.thumb?.url || data.medium?.url || "",
    deleteUrl: data.delete_url || "",
    width: Number(data.width) || null,
    height: Number(data.height) || null,
    size: Number(data.size) || 0,
    mimeType: data.image?.mime || "",
    name: data.image?.name || name || "",
    host: "imgbb",
  };
}

/* ------------------------------------------------------------------ */
/* POST /api/upload — authenticated image hosting via ImgBB           */
/* Body: { image, name?, expires? }                                   */
/* ------------------------------------------------------------------ */
router.post("/", requireAuth, async (req, res) => {
  if (!IMAGEBB_API_KEY) {
    return res.status(503).json({
      error:
        "Image uploads are not configured. Set IMAGEBB_API_KEY in backend-gen-dhaka/.env and restart.",
    });
  }

  const body = req.body || {};
  if (req.headers["content-length"] && Number(req.headers["content-length"]) > MAX_JSON_BYTES) {
    return res.status(413).json({
      error: `Images must be smaller than ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`,
    });
  }

  let image;
  try {
    image = normaliseImage(body.image ?? body.file ?? body.url ?? "");
  } catch (error) {
    return res
      .status(error instanceof HttpError ? error.status : 400)
      .json({ error: error.message });
  }

  const name = String(body.name || "")
    .trim()
    .replace(/[^\w .()-]/g, "")
    .slice(0, 64);
  const requested = Number(body.expires);
  const expiration = EXPIRATIONS.has(requested) ? requested : undefined;

  try {
    const uploaded = await pushToImgbb(image, {
      key: IMAGEBB_API_KEY,
      name,
      expiration,
    });
    return res.status(201).json({ success: true, ...uploaded });
  } catch (error) {
    return res
      .status(error instanceof HttpError ? error.status : 502)
      .json({ error: error.message || "Upload failed." });
  }
});

export default router;

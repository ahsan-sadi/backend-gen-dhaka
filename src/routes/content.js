import { Router } from "express";
import { withDb } from "../db.js";
import { requireAuth, requireRoles } from "../auth.js";
import { HOME_CONTENT_DEFAULTS } from "../defaults.js";

const router = Router();

/* ------------------------------------------------------------------ */
/* Site content — the single source of truth for the public home page. */
/*                                                                    */
/* One document (collection `siteContent`, _id "site") holds every     */
/* editable section: school identity, hero, principal message,         */
/* sessions, events and notices copy. The Admin dashboard             */
/* writes it; GET /api/content/public reads it for the website.        */
/* Stored values are always merged over HOME_CONTENT_DEFAULTS so a     */
/* partial (or missing) document can never blank the page.             */
/* ------------------------------------------------------------------ */

const COLLECTION = "siteContent";
const DOC_ID = "site";

/* --------------------------- sanitizers --------------------------- */

const cap = (value, max) => String(value ?? "").trim().slice(0, max);

const text = (value, max) => cap(value, max);

const href = (value) => {
  const raw = cap(value, 300);
  if (!raw) return "/";
  if (raw.startsWith("/") || raw.startsWith("#") || /^https?:\/\//i.test(raw)) {
    return raw;
  }
  return `/${raw}`;
};

const email = (value) => {
  const raw = cap(value, 160);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : HOME_CONTENT_DEFAULTS.school.email;
};

const listOf = (value, maxItems, mapItem) => {
  if (!Array.isArray(value) || !value.length) return null; // null = keep default
  return value.slice(0, maxItems).map(mapItem);
};

function sanitizeSchool(input) {
  const d = HOME_CONTENT_DEFAULTS.school;
  const founded = Number(input?.founded);
  return {
    name: text(input?.name, 90) || d.name,
    tagline: text(input?.tagline, 160) || d.tagline,
    motto: text(input?.motto, 160) || d.motto,
    address: text(input?.address, 240) || d.address,
    phone: text(input?.phone, 40) || d.phone,
    email: email(input?.email) || d.email,
    founded:
      Number.isFinite(founded) && founded >= 1900 && founded <= 2100
        ? founded
        : d.founded,
  };
}

function sanitizeHero(input) {
  const d = HOME_CONTENT_DEFAULTS.hero;
  return {
    headingGradient: text(input?.headingGradient, 160) || d.headingGradient,
    headingTail: text(input?.headingTail, 160) || d.headingTail,
    lead: text(input?.lead, 900) || d.lead,
    primaryLabel: text(input?.primaryLabel, 60) || d.primaryLabel,
    primaryHref: href(input?.primaryHref),
    secondaryLabel: text(input?.secondaryLabel, 60) || d.secondaryLabel,
    secondaryHref: href(input?.secondaryHref),
    stats:
      listOf(input?.stats, 6, (stat) => ({
        value: text(stat?.value, 40),
        label: text(stat?.label, 60),
      })) || d.stats,
    slides:
      listOf(input?.slides, 8, (slide) => ({
        src: text(slide?.src, 300) || d.slides[0].src,
        alt: text(slide?.alt, 160),
        title: text(slide?.title, 80),
        subtitle: text(slide?.subtitle, 160),
      })) || d.slides,
  };
}

/* Records saved before `category` existed come back without one — inherit
   the shipped default for the same image/title (mirrors the public site's
   `categoryOf`) so old content still groups into the right filter pills
   instead of piling into "General". */
const DEFAULT_GALLERY_CATEGORY_BY_SRC = new Map();
const DEFAULT_GALLERY_CATEGORY_BY_TITLE = new Map();
for (const item of HOME_CONTENT_DEFAULTS.gallery.items) {
  const category = String(item.category || "").trim();
  if (!category) continue;
  if (item.src) DEFAULT_GALLERY_CATEGORY_BY_SRC.set(item.src, category);
  if (item.title) DEFAULT_GALLERY_CATEGORY_BY_TITLE.set(item.title, category);
}

function galleryCategory(item) {
  const explicit = String(item?.category || "").trim().slice(0, 40);
  if (explicit && explicit !== "General") return explicit;
  return (
    DEFAULT_GALLERY_CATEGORY_BY_SRC.get(String(item?.src || "").trim()) ||
    DEFAULT_GALLERY_CATEGORY_BY_TITLE.get(String(item?.title || "").trim()) ||
    explicit ||
    "General"
  );
}

function sanitizeSection(input, extra = {}) {
  const d = HOME_CONTENT_DEFAULTS[extra.key];
  const section = {
    eyebrow: text(input?.eyebrow, 80) || d.eyebrow,
    title: text(input?.title, 80) || d.title,
    highlight: text(input?.highlight, 80) || d.highlight,
    description: text(input?.description, 900) || d.description,
  };
  if (extra.key === "sessions") section.note = text(input?.note, 700) || d.note;
  if (extra.key === "gallery") {
    /* Gallery is the home page's image grid: image + title + category +
       date + details. `category` drives the filter pills on the site. */
    section.items =
      listOf(input?.items, 12, (item) => ({
        src: text(item?.src, 300) || d.items[0].src,
        alt: text(item?.alt, 160),
        title: text(item?.title, 80),
        category: galleryCategory(item),
        date: text(item?.date, 40),
        caption: text(item?.caption, 240),
      })) || d.items;
  }
  return section;
}

function sanitizePrincipal(input) {
  const d = HOME_CONTENT_DEFAULTS.principal;
  return {
    eyebrow: text(input?.eyebrow, 80) || d.eyebrow,
    titlePrefix: text(input?.titlePrefix, 80) || d.titlePrefix,
    description: text(input?.description, 900) || d.description,
    quote: text(input?.quote, 1400) || d.quote,
  };
}

/** Full, always-renderable content document from any (partial) input. */
function buildContent(input) {
  return {
    school: sanitizeSchool(input?.school),
    hero: sanitizeHero(input?.hero),
    principal: sanitizePrincipal(input?.principal),
    sessions: sanitizeSection(input?.sessions, { key: "sessions" }),
    gallery: sanitizeSection(input?.gallery, { key: "gallery" }),
    notices: sanitizeSection(input?.notices, { key: "notices" }),
  };
}

function publicView(content, meta) {
  return { ...content, updatedAt: meta?.updatedAt || null, updatedBy: meta?.updatedBy || "" };
}

/* ------------------------------------------------------------------ */
/* GET /api/content/public — NO auth: what the website renders.        */
/* ------------------------------------------------------------------ */
router.get("/public", withDb, async (req, res) => {
  const stored = await req.db
    .collection(COLLECTION)
    .findOne({ _id: DOC_ID })
    .catch(() => null);

  res.json(
    publicView(buildContent(stored), {
      updatedAt: stored?.updatedAt || null,
      updatedBy: stored?.updatedBy || "",
    }),
  );
});

/* ------------------------------------------------------------------ */
/* GET /api/content — admin: stored document (or defaults before the   */
/* first save), plus `isDefault` so the UI can show "not edited yet".  */
/* ------------------------------------------------------------------ */
router.get("/", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const stored = await req.db
    .collection(COLLECTION)
    .findOne({ _id: DOC_ID })
    .catch(() => null);

  res.json({
    ...buildContent(stored),
    updatedAt: stored?.updatedAt || null,
    updatedBy: stored?.updatedBy || "",
    isDefault: !stored,
  });
});

/* ------------------------------------------------------------------ */
/* PUT /api/content — admin: replace the whole document (validated).   */
/* ------------------------------------------------------------------ */
router.put("/", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  const content = buildContent(req.body);
  const now = new Date().toISOString();

  await req.db.collection(COLLECTION).updateOne(
    { _id: DOC_ID },
    {
      $set: {
        ...content,
        updatedAt: now,
        updatedBy: req.auth.name || req.auth.email || "admin",
      },
    },
    { upsert: true },
  );

  res.json({
    ...content,
    updatedAt: now,
    updatedBy: req.auth.name || req.auth.email || "admin",
    isDefault: false,
  });
});

/* ------------------------------------------------------------------ */
/* POST /api/content/reset — admin: drop the overrides, back to the    */
/* shipped defaults.                                                   */
/* ------------------------------------------------------------------ */
router.post("/reset", withDb, requireAuth, requireRoles("admin"), async (req, res) => {
  await req.db.collection(COLLECTION).deleteOne({ _id: DOC_ID }).catch(() => {});
  res.json({
    ...buildContent(null),
    updatedAt: null,
    updatedBy: "",
    isDefault: true,
  });
});

export default router;

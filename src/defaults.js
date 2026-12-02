/* Default content for every public (home) page section.

   The Admin dashboard saves overrides to the `siteContent` collection; these
   defaults are merged underneath so the website renders correctly before the
   admin ever opens the editor (and after a reset).

   Keep this object in sync with HOME_CONTENT_DEFAULTS in
   frontend-gen-dhaka/lib/constants.js — the frontend uses its own copy as an
   offline fallback when the API is unreachable. */

export const HOME_CONTENT_DEFAULTS = {
  school: {
    name: "BAFWWA GEN DHAKA",
    tagline: "English Medium & English Version Play School",
    motto: "Learning Today, Leading Tomorrow",
    address: "BAF Wings Enclave, Dhaka Cantonment, Dhaka-1206, Bangladesh",
    phone: "+880 1700-000000",
    email: "info@bafwwa.edu.bd",
    founded: 1998,
  },

  hero: {
    headingGradient: " — where little learners",
    headingTail: "take their first step.",
    lead:
      "Two parallel sessions run under one roof — a Morning Session in " +
      "English Medium (July to June) and an Afternoon Session in English " +
      "Version (January to December) — with Play Group through KG " +
      "classes, managed end-to-end by our administration.",
    primaryLabel: "Portal Login",
    primaryHref: "/sign-in",
    secondaryLabel: "Explore Sessions",
    secondaryHref: "/#sessions",
    /* `value: "auto"` renders the live staff head-count instead of text. */
    stats: [
      { value: "2", label: "Sessions" },
      { value: "6", label: "Classes" },
      { value: "auto", label: "Staff" },
      { value: "4", label: "Dashboards" },
    ],
    slides: [
      {
        src: "/hero/morning.svg",
        alt: "Sunrise over the campus",
        title: "Morning Session",
        subtitle: "English Medium · July to June",
      },
      {
        src: "/hero/afternoon.svg",
        alt: "Warm afternoon sky above the school",
        title: "Afternoon Session",
        subtitle: "English Version · January to December",
      },
      {
        src: "/hero/learning.svg",
        alt: "An open book with sparkles",
        title: "Play Group to KG",
        subtitle: "A curriculum built for little learners",
      },
      {
        src: "/hero/play.svg",
        alt: "Colourful balloons",
        title: "Joyful learning",
        subtitle: "Kindness, curiosity and confidence, every day",
      },
    ],
  },

  principal: {
    eyebrow: "Message from the Principal",
    titlePrefix: "Lead by",
    description:
      "Every decision at {school} starts with the well-being and growth of " +
      "our little learners — guided by our Principal and carried out by the " +
      "administration.",
    quote:
      "A warm welcome to {school}. Our doors are open to every child who " +
      "walks through them — we nurture curiosity, kindness and confidence " +
      "from the very first day, across both our Morning and Afternoon " +
      "sessions.",
  },

  sessions: {
    eyebrow: "Academic Sessions",
    title: "Two sessions,",
    highlight: "one campus",
    description:
      "Each session follows its own academic calendar and medium of " +
      "instruction. The Admin dashboard is the single place where these " +
      "sessions, their classes and every enrollment are maintained.",
    note:
      "{school} keeps both calendars independent — morning families follow " +
      "July–June, afternoon families follow January–December.",
  },

  gallery: {
    eyebrow: "Life on Campus",
    title: "School",
    highlight: "gallery",
    description:
      "Sports days, exhibitions, fairs and classroom moments from across " +
      "both sessions — filter by category, published by the Admin dashboard.",
    items: [
      {
        src: "/gallery/campus.svg",
        alt: "School campus building with flag",
        title: "Annual Prize Giving",
        category: "Ceremonies",
        date: "2026-12-18",
        caption:
          "Medals and certificates for the year's top learners across both " +
          "sessions, presented by the Principal.",
      },
      {
        src: "/gallery/sports.svg",
        alt: "Football on a running track",
        title: "Sports Day",
        category: "Sports",
        date: "2027-01-15",
        caption:
          "Fun races, football and tug-of-war for Play Group through KG on " +
          "the school field.",
      },
      {
        src: "/gallery/art.svg",
        alt: "Art palette and paintbrush",
        title: "Art & Craft Exhibition",
        category: "Learning & Arts",
        date: "2027-01-29",
        caption:
          "A gallery of paintings and craftwork made by our little artists " +
          "throughout the term.",
      },
      {
        src: "/gallery/classroom.svg",
        alt: "Classroom with blackboard and desks",
        title: "Parents' Meeting",
        category: "Community",
        date: "2027-02-06",
        caption:
          "Class teachers share progress reports and next term's plans with " +
          "families, session by session.",
      },
      {
        src: "/gallery/reading.svg",
        alt: "Stack of story books with a star",
        title: "Storytelling Week",
        category: "Learning & Arts",
        date: "",
        caption:
          "Daily read-aloud sessions in the reading corner — the date is " +
          "announced in the notices first.",
      },
      {
        src: "/gallery/playground.svg",
        alt: "Playground with a slide and ball",
        title: "Winter Fun Fair",
        category: "Community",
        date: "",
        caption:
          "Stalls, games and treats run by the students and supporting staff " +
          "for the whole community.",
      },
    ],
  },

  notices: {
    eyebrow: "Latest Notices",
    title: "Important",
    highlight: "Notice",
    description:
      "School-wide announcements published by the Admin dashboard — the " +
      "same notices families and staff see inside their portals.",
  },
};

export default HOME_CONTENT_DEFAULTS;

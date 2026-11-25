/**
 * BAFWWA GEN DHAKA — database seed.
 *
 *   npm run seed            → seeds only when the database is empty
 *   npm run seed -- --force → drops & reseeds staff/sessions/classes/students
 *
 * Creates the school's fixed structure:
 *   2 sessions · 6 classes · 124 staff (1 Principal, 8 Admin, 65 Teachers,
 *   50 Supporting) · 36 students · 4 demo logins (password 123456)
 */
import "dotenv/config";
import { MongoClient } from "mongodb";
import { hashPassword } from "./src/auth.js";

const DB_NAME = "bafwwa_gen_dhaka";
const DEMO_PASSWORD = "123456";
const FORCE = process.argv.includes("--force");

const uri = (process.env.MONGO_URI || "").trim();
if (!uri || uri.startsWith("REPLACE_")) {
  console.error(
    "✗ MONGO_URI is not configured.\n" +
      "  Set MONGO_URI in backend-gen-dhaka/.env, then run: npm run seed",
  );
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* Name pools                                                          */
/* ------------------------------------------------------------------ */

const MALE = [
  "Mohammad", "Abdul", "Rahim", "Kamrul", "Shahriar", "Tanvir", "Imran",
  "Sabbir", "Farhan", "Arif", "Naim", "Rubel", "Hasan", "Mehedi", "Rifat",
  "Sohel", "Jahid", "Masud", "Alamgir", "Tariq", "Sumon", "Bulbul", "Rana",
  "Shakil", "Milon", "Rony", "Fahim", "Nafis", "Adnan", "Sajid", "Rakib",
  "Samiul", "Zubair", "Habib", "Anwar", "Mizan", "Delwar", "Shamim", "Nazmul",
  "Wahid",
];

const FEMALE = [
  "Fatema", "Nusrat", "Sabina", "Momena", "Rumana", "Shirin", "Tasnim",
  "Mehjabin", "Farzana", "Rokshana", "Sharmin", "Nasrin", "Jesmin", "Rima",
  "Tanima", "Sumaiya", "Rajiya", "Halima", "Morjina", "Kulsum", "Rosy",
  "Mitu", "Popy", "Shorna", "Lipi", "Rupali", "Sathi", "Nipa", "Mitu",
  "Anika", "Bristy", "Keya", "Moushumi", "Rupsha", "Sanjida", "Tania",
  "Jannat", "Mim", "Rani", "Shorna",
];

const LAST = [
  "Ahmed", "Rahman", "Hossain", "Islam", "Khan", "Chowdhury", "Uddin",
  "Sarker", "Miah", "Sheikh", "Mollah", "Talukder", "Munshi", "Bhuiyan",
  "Majumder", "Howlader", "Kazi", "Mridha", "Sikder", "Dewan", "Patwari",
  "Fakir", "Gazi", "Sana", "Biswas", "Munna", "Siddique", "Hoque",
  "Choudhury", "Akter", "Begum", "Khatun", "Akhter", "Islam", "Parvin",
];

const QUALIFICATIONS = {
  principal: ["M.Ed", "MA (English), B.Ed", "M.Phil, B.Ed"],
  admin: ["BBA", "MBA", "MA", "B.Com", "Diploma in Computer Science", "BSc"],
  teacher: [
    "B.Ed", "M.Ed", "MA (English)", "MA (Bangla)", "BSc (Mathematics)",
    "Diploma in Early Childhood Education", "BA (Fine Arts)", "BPEd",
  ],
  support: ["SSC", "HSC", "Diploma", "Primary Completion"],
};

const DUTIES = ["Guard", "Cleaner", "Cook", "Nurse", "Peon", "Driver", "Gardener"];
const DEPARTMENTS = [
  "Accounts", "Admission", "Office", "IT",
  "Examination", "Library", "Transport", "Registry",
];

const SUBJECT_POOL = [
  ["English"], ["Bangla"], ["Mathematics"], ["Science"], ["Art & Craft"],
  ["Music"], ["Physical Education"], ["Islamic Studies"], ["Computer Basics"],
  ["English", "Bangla"], ["Mathematics", "Science"],
];

const avatar = (name) =>
  `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(name)}`

const pad = (n, w = 3) => String(n).padStart(w, "0");
const pick = (arr, i) => arr[i % arr.length];

const usedEmails = new Set();
function emailFor(name, taken) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z\s]/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(".");
  let candidate = `${base}@bafwwa.edu.bd`;
  let n = 2;
  while (usedEmails.has(candidate) || taken(candidate)) {
    candidate = `${base}${n}@bafwwa.edu.bd`;
    n += 1;
  }
  usedEmails.add(candidate);
  return candidate;
}

const phoneFor = (i) => {
  const prefixes = ["17", "18", "19", "16", "15", "13", "14"];
  const prefix = pick(prefixes, i);
  const tail = pad(((i * 7919) % 100000000), 8);
  return `+880${prefix}${tail}`;
};

const dateOfBirth = (i, minAge, maxAge) => {
  const year = 2026 - minAge - (i % (maxAge - minAge + 1));
  const month = pad((i % 12) + 1, 2);
  const day = pad(((i % 27) + 1), 2);
  return `${year}-${month}-${day}`;
};

const joinedOn = (i) => {
  const year = 2015 + (i % 11);
  const month = pad(((i * 5) % 12) + 1, 2);
  const day = pad(((i % 27) + 1), 2);
  return `${year}-${month}-${day}`;
};

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 8000,
  connectTimeoutMS: 8000,
});

try {
  await client.connect();
} catch (err) {
  console.error(`✗ Could not connect to MongoDB: ${err?.message || err}`);
  console.error("  Check MONGO_URI in backend-gen-dhaka/.env");
  process.exit(1);
}

const db = client.db(DB_NAME);
const staff = db.collection("staff");
const students = db.collection("students");
const sessions = db.collection("sessions");
const classes = db.collection("classes");

const already =
  (await staff.countDocuments({})) >= 124 &&
  (await sessions.countDocuments({})) >= 2 &&
  (await classes.countDocuments({})) >= 6;

if (already && !FORCE) {
  console.log("Already seeded — use --force to reseed (drops the 4 collections).");
  await client.close();
  process.exit(0);
}

if (FORCE) {
  console.log("--force: dropping staff, students, sessions, classes …");
  await Promise.all([
    staff.deleteMany({}),
    students.deleteMany({}),
    sessions.deleteMany({}),
    classes.deleteMany({}),
  ]);
}

const now = new Date();
const demoHash = hashPassword(DEMO_PASSWORD);

/* ------------------------------ sessions --------------------------- */

const [morning, afternoon] = await sessions.insertMany([
  {
    name: "Morning Session",
    medium: "English Medium",
    period: "July to June",
    startMonth: "July",
    endMonth: "June",
    sortOrder: 1,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  },
  {
    name: "Afternoon Session",
    medium: "English Version",
    period: "January to December",
    startMonth: "January",
    endMonth: "December",
    sortOrder: 2,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  },
]).then((r) => [r.insertedIds[0], r.insertedIds[1]]);

/* ------------------------------- classes --------------------------- */

const classDefs = [
  { name: "Play Group", session: morning, sortOrder: 1 },
  { name: "Nursery-I", session: morning, sortOrder: 2 },
  { name: "Nursery-II", session: morning, sortOrder: 3 },
  { name: "KG", session: morning, sortOrder: 4 },
  { name: "Play Group", session: afternoon, sortOrder: 1 },
  { name: "Nursery", session: afternoon, sortOrder: 2 },
];

/* ------------------------------- staff ----------------------------- */

let maleIx = 0;
let femaleIx = 0;
let lastIx = 0;
let personSeq = 0;

function nextName(gender) {
  personSeq += 1;
  const first =
    gender === "F"
      ? FEMALE[femaleIx++ % FEMALE.length]
      : MALE[maleIx++ % MALE.length];
  const last = LAST[lastIx++ % LAST.length];
  return `${first} ${last}`;
}

const staffDocs = [];
const demoLogins = new Set([
  "principal@bafwwa.edu.bd",
  "admin@bafwwa.edu.bd",
  "teacher@bafwwa.edu.bd",
]);

function pushStaff({ role, employeeId, gender, extra = {}, demoEmail = null }) {
  const name = nextName(gender);
  const email = demoEmail || emailFor(name, () => false);
  const doc = {
    employeeId,
    name,
    email,
    phone: phoneFor(personSeq),
    role,
    image: avatar(name),
    status: "active",
    address: `Dhaka Cantonment, Dhaka-${pad(1200 + (personSeq % 60), 4)}`,
    gender,
    dateOfBirth: dateOfBirth(personSeq, role === "principal" ? 50 : 22, role === "principal" ? 62 : 45),
    joiningDate: joinedOn(personSeq),
    isDemoLogin: demoLogins.has(email),
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
  if (doc.isDemoLogin) doc.passwordHash = demoHash;
  usedEmails.add(email);
  staffDocs.push(doc);
  return doc;
}

/* 1 Principal */
pushStaff({
  role: "principal",
  employeeId: "PRIN-001",
  gender: personSeq % 2 === 0 ? "F" : "M",
  demoEmail: "principal@bafwwa.edu.bd",
  extra: {
    category: "Principal's Office",
    department: "Principal's Office",
    qualification: pick(QUALIFICATIONS.principal, 0),
    salary: 85000,
  },
});

/* 8 Admin staff — one per department */
DEPARTMENTS.forEach((dept, i) => {
  pushStaff({
    role: "admin",
    employeeId: `ADM-${pad(i + 1)}`,
    gender: i % 2 === 0 ? "F" : "M",
    demoEmail: i === 0 ? "admin@bafwwa.edu.bd" : null,
    extra: {
      category: dept,
      department: dept,
      qualification: pick(QUALIFICATIONS.admin, i),
      salary: 30000 + i * 3500,
    },
  });
});

/* 65 Teachers */
const teachers = [];
for (let i = 0; i < 65; i += 1) {
  const doc = pushStaff({
    role: "teacher",
    employeeId: `TCH-${pad(i + 1)}`,
    gender: i % 2 === 0 ? "F" : "M",
    demoEmail: i === 0 ? "teacher@bafwwa.edu.bd" : null,
    extra: {
      category: "Teaching Staff",
      department: "Academics",
      subjects: pick(SUBJECT_POOL, i),
      qualification: pick(QUALIFICATIONS.teacher, i),
      salary: 25000 + (i % 12) * 3000,
    },
  });
  teachers.push(doc);
}

/* 50 Supporting staff */
for (let i = 0; i < 50; i += 1) {
  pushStaff({
    role: "support",
    employeeId: `SUP-${pad(i + 1)}`,
    gender: i % 3 === 0 ? "F" : "M",
    extra: {
      category: "Support Staff",
      department: "Support Services",
      duty: DUTIES[i % DUTIES.length],
      qualification: pick(QUALIFICATIONS.support, i),
      salary: 12000 + (i % 8) * 1000,
    },
  });
}

const staffResult = await staff.insertMany(staffDocs);
const insertedStaff = staffResult.insertedIds;

/* ------------------------ class teachers --------------------------- */

const classTeacherSlots = [0, 7, 14, 23, 37, 51]; // 0 = demo login teacher@ owns Morning/Play Group
const classDocs = [];

for (let i = 0; i < classDefs.length; i += 1) {
  const def = classDefs[i];
  const session = await sessions.findOne({ _id: def.session });
  const teacher = teachers[classTeacherSlots[i]];
  classDocs.push({
    name: def.name,
    sessionId: String(def.session),
    sessionName: session.name,
    medium: session.medium,
    classTeacherId: String(insertedStaff[classTeacherSlots[i] + 9]), // 1 principal + 8 admins precede the teachers
    classTeacherName: teacher.name,
    capacity: 30,
    sortOrder: def.sortOrder,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
}

const classResult = await classes.insertMany(classDocs);
const insertedClasses = classResult.insertedIds;

/* ----------------------------- students ---------------------------- */

const GUARDIAN_TITLES = ["Mr.", "Mrs.", "Ms."];
let studentSeq = 0;
const studentDocs = [];

for (let c = 0; c < classDefs.length; c += 1) {
  const def = classDefs[c];
  const session = await sessions.findOne({ _id: def.session });
  const classId = insertedClasses[c];

  for (let r = 0; r < 6; r += 1) {
    studentSeq += 1;
    const gender = studentSeq % 2 === 0 ? "F" : "M";
    const name = nextName(gender);
    const email =
      studentSeq === 1
        ? "student@bafwwa.edu.bd"
        : emailFor(name, () => false);
    const guardianGender = gender === "F" ? "M" : "F";
    const guardianName = `${pick(GUARDIAN_TITLES, studentSeq)} ${
      guardianGender === "F" ? FEMALE[(studentSeq * 3) % FEMALE.length] : MALE[(studentSeq * 3) % MALE.length]
    } ${LAST[(studentSeq * 5) % LAST.length]}`;

    studentDocs.push({
      studentId: `BAF-2026-${pad(studentSeq)}`,
      rollNo: r + 1,
      name,
      email,
      passwordHash: demoHash, // seeded demo access — admin can reset per student
      phone: phoneFor(studentSeq + 500),
      gender,
      dateOfBirth: dateOfBirth(studentSeq + 200, 3, 6),
      address: `Dhaka Cantonment, Dhaka-${pad(1200 + (studentSeq % 60), 4)}`,
      guardianName,
      guardianPhone: phoneFor(studentSeq + 900),
      sessionId: String(def.session),
      sessionName: session.name,
      classId: String(classId),
      className: def.name,
      admissionDate: `2026-${pad((studentSeq % 6) + 1, 2)}-01`,
      status: "active",
      image: avatar(name),
      isDemoLogin: email === "student@bafwwa.edu.bd",
      createdAt: now,
      updatedAt: now,
    });
  }
}

await students.insertMany(studentDocs);

/* ------------------------------ indexes ---------------------------- */

await staff.createIndex({ email: 1 }, { unique: true });
await staff.createIndex({ role: 1 });
await staff.createIndex({ employeeId: 1 }, { unique: true });
await students.createIndex({ email: 1 }, { unique: true });
await students.createIndex({ classId: 1 });
await students.createIndex({ sessionId: 1 });

/* ------------------------------ summary ---------------------------- */

const counts = {
  principal: await staff.countDocuments({ role: "principal" }),
  admin: await staff.countDocuments({ role: "admin" }),
  teacher: await staff.countDocuments({ role: "teacher" }),
  support: await staff.countDocuments({ role: "support" }),
  students: await students.countDocuments({}),
  sessions: await sessions.countDocuments({}),
  classes: await classes.countDocuments({}),
};

console.log("\n✓ Seeded database \"" + DB_NAME + "\"\n");
console.log("  Structure");
console.log(`    Sessions ............. ${counts.sessions}`);
console.log(`    Classes .............. ${counts.classes}`);
console.log(`    Students ............. ${counts.students}`);
console.log("  Staff");
console.log(`    Principal ............ ${counts.principal}`);
console.log(`    Admin staff .......... ${counts.admin}`);
console.log(`    Teachers ............. ${counts.teacher}`);
console.log(`    Supporting staff ..... ${counts.support}`);
console.log(`    Total staff .......... ${counts.principal + counts.admin + counts.teacher + counts.support}`);
console.log("\n  Demo logins (password: 123456)");
for (const email of demoLogins) console.log(`    ${email}`);
console.log("    student@bafwwa.edu.bd");
console.log("");

await client.close();

# BAFWWA GEN DHAKA — Backend API

Express 5 + MongoDB REST API powering the **BAFWWA GEN DHAKA** school
management application (staff, sessions, classes, students, stats and
JWT authentication).

## Setup

```bash
npm install
# put your connection string in .env (see below)
npm run seed     # first run: creates the school structure
npm start        # nodemon → http://localhost:8000
```

### `.env`

```
PORT=8000
MONGO_URI=mongodb://…            # required — DB name is fixed: bafwwa_gen_dhaka
JWT_SECRET=<random hex>          # optional; generated at boot if omitted
```

If `MONGO_URI` is missing or still `REPLACE_…`, the server starts anyway and
every data route answers `503 { error: "…" }` with setup instructions.

## Seed — `npm run seed`

Creates the school's fixed structure (idempotent; re-run with `-- --force` to
drop and recreate):

| Collection   | Contents                                                        |
| ------------ | --------------------------------------------------------------- |
| `sessions`   | Morning Session (English Medium, July–June), Afternoon Session (English Version, Jan–Dec) |
| `classes`    | Play Group, Nursery-I, Nursery-II, KG · Play Group, Nursery      |
| `staff`      | **1** Principal, **8** Admin staff, **65** Teachers, **50** Supporting staff |
| `students`   | 36 demo students (6 per class), IDs `BAF-2026-001…`              |

**Demo logins — password `123456`**

| Role    | Email                        |
| ------- | ---------------------------- |
| Principal | `principal@bafwwa.edu.bd`  |
| Admin   | `admin@bafwwa.edu.bd`        |
| Teacher | `teacher@bafwwa.edu.bd`      |
| Student | `student@bafwwa.edu.bd`      |

Supporting staff never receive a password — they are managed as records by
the Admin dashboard only.

## Endpoints

| Method | Route | Auth | Notes |
| ------ | ----- | ---- | ----- |
| GET | `/api/health` | — | `{ ok, db: "up"\|"down" }` (503 when down) |
| POST | `/api/auth/login` | — | `{ email, password }` → `{ token, user }` |
| GET | `/api/auth/me` | Bearer | fresh, sanitised account |
| PATCH | `/api/auth/profile` | Bearer | self: `name, phone, address, image` only |
| GET | `/api/staff?role=&status=&q=&page=&limit=` | Bearer | `{ items, total, page, pages }` |
| POST | `/api/staff` | admin | quotas: 1 / 8 / 65 / 50 enforced (409) |
| PATCH | `/api/staff/:id` | admin | role-promotion quota + duplicate email checks |
| DELETE | `/api/staff/:id` | admin | self-deletion blocked |
| GET | `/api/staff/stats` | Bearer | counts per role |
| GET | `/api/sessions[/:id]` | Bearer | ordered list |
| POST/PATCH/DELETE | `/api/sessions/:id` | admin | delete blocked while classes/students exist |
| GET | `/api/classes?sessionId=` | Bearer | ordered list, class-teacher linked |
| POST/PATCH/DELETE | `/api/classes/:id` | admin | delete blocked while students enrolled |
| GET | `/api/students?sessionId=&classId=&status=&q=&page=` | Bearer | `{ items, total, page, pages }` |
| GET | `/api/students/:id` · `/api/students/me` | Bearer | self or staff |
| POST | `/api/students` | admin | auto `studentId` + per-class `rollNo` |
| PATCH | `/api/students/:id` | Bearer | students may edit own contact fields only |
| DELETE | `/api/students/:id` | admin | |
| GET | `/api/stats/overview` | Bearer | staff counts, students by session/class |

Errors are always `{ error: "human readable message" }` with a matching HTTP
status (401 no/invalid token · 403 wrong role · 404 missing · 409 conflict/quota
· 503 database unavailable).

## Structure

```
index.js            bootstrap (cors, routes, health, error handler)
seed.js             school structure seeder
src/config.js       env + app constants
src/db.js           lazy Mongo connection, withDb middleware, graceful 503s
src/auth.js         scrypt password hashing, JWT, role guards, sanitizers
src/util.js         shared helpers
src/routes/         auth · staff · sessions · classes · students · stats
```

Passwords are hashed with `node:crypto` scrypt (`salt:hash`); tokens are
7-day JWTs signed with `JWT_SECRET`. `passwordHash` is never returned by any
endpoint.
# gen-dhaka-backend

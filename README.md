# BAFWWA GEN DHAKA — Backend API

Express 5 + MongoDB REST API powering the **BAFWWA GEN DHAKA** school
management application (staff, sessions, classes, students, stats and
JWT authentication).

## Setup

```bash
npm install
# put your connection string in .env (see below)
npm run seed     # first run: creates the school structure
npm run dev      # nodemon → http://localhost:8000
npm start        # production: plain `node index.js`
```

### `.env`

Copy [`.env.example`](.env.example) to `.env`:

```
PORT=8000
MONGO_URI=mongodb://…            # required — DB name is fixed: bafwwa_gen_dhaka
JWT_SECRET=<random hex>          # required in production; generated at boot if omitted
CORS_ORIGIN=https://your-frontend.vercel.app   # comma-separated allow-list; empty = any origin
IMAGEBB_API_KEY=<imgbb api key>               # optional — enables POST /api/upload
NODE_ENV=production              # set by the host; enables the missing-secret warning
```

`IMAGEBB_API_KEY` powers the image uploads (staff/student photos, profile
pictures, website content). Without it `/api/upload` answers `503` and every
other route is unaffected. Get a free key at <https://api.imgbb.com/>. Images
are capped at 5 MB (8 MB server-side).

If `MONGO_URI` is missing or still `REPLACE_…`, the server starts anyway and
every data route answers `503 { error: "…" }` with setup instructions.

## Deploying

Production is a plain Node process — nothing platform-specific in the code.

```bash
npm ci          # reproducible install from package-lock.json
npm run seed    # one-off, against the production database
npm start       # node index.js (PORT comes from the environment)
```

`GET /api` is the liveness probe (always 200). `GET /api/health` is the
readiness probe: `200` when MongoDB answers, `503` when it does not — point a
PaaS health check at `/api`, not `/api/health`, so a flapping database never
restarts the service.

### Render

[`render.yaml`](render.yaml) is a ready-made blueprint:

1. Push this folder to GitHub (it is its own repo).
2. Render → **New → Blueprint** → select the repo.
3. Fill in `MONGO_URI` when prompted (`JWT_SECRET` is generated for you,
   `CORS_ORIGIN` you can add later).
4. After the first deploy, run the seeder once: Render shell → `npm run seed`.

Service env vars: `NODE_ENV=production`, `MONGO_URI` (required),
`JWT_SECRET` (required — otherwise tokens die on every deploy/restart),
`CORS_ORIGIN` (comma-separated list of frontend origins, e.g.
`https://your-app.vercel.app`), `IMAGEBB_API_KEY` (optional — enables the
image uploads), `PORT` (set by Render).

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
| GET | `/api/sessions/public` | — | sessions + class names for the public site |
| POST/PATCH/DELETE | `/api/sessions/:id` | admin | delete blocked while classes/students exist |
| GET | `/api/classes?sessionId=` | Bearer | ordered list, class-teacher linked |
| POST/PATCH/DELETE | `/api/classes/:id` | admin | delete blocked while students enrolled |
| GET | `/api/students?sessionId=&classId=&status=&q=&page=` | Bearer | `{ items, total, page, pages }` |
| GET | `/api/students/:id` · `/api/students/me` | Bearer | self or staff |
| POST | `/api/students` | admin | auto `studentId` + per-class `rollNo` |
| PATCH | `/api/students/:id` | Bearer | students may edit own contact fields only |
| DELETE | `/api/students/:id` | admin | |
| GET | `/api/stats/overview` | Bearer | staff counts, students by session/class |
| GET | `/api/content/public` | — | home-page content merged over `src/defaults.js` |
| GET/PUT | `/api/content` | admin | read / replace the whole document (validated) |
| POST | `/api/content/reset` | admin | drop the overrides, back to the defaults |
| POST | `/api/upload` | Bearer | `{ image, name?, expires? }` → ImgBB hosting, returns `{ url, thumb, deleteUrl, width, height, size }` |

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
src/defaults.js     shipped home-page content (merged under admin overrides)
src/util.js         shared helpers
src/routes/         auth · staff · sessions · classes · students · stats
                    notices · attendance · fees · content · upload
```

Passwords are hashed with `node:crypto` scrypt (`salt:hash`); tokens are
7-day JWTs signed with `JWT_SECRET`. `passwordHash` is never returned by any
endpoint.
# gen-dhaka-backend
# backend-gen-dhaka

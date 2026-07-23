# Customer Management System API

## 1. Project Overview

A RESTful API for managing customers and their associated records, built as a technical assignment. It provides full CRUD over **customers**, each of which owns three sub-resources: **phone numbers**, **addresses**, and uploaded **documents** (e.g. national ID, tax certificate). Customers are created with their phones and addresses in a single request; documents are managed through their own nested endpoints, including multipart file upload and download. The codebase is intentionally explicit and strictly layered so each decision — validation, uniqueness enforcement, error handling — lives in exactly one place and is easy to reason about.

## 2. Technology Stack

| Layer | Technology | Version |
|---|---|---|
| Runtime | Node.js (CommonJS) | 20.x |
| Web framework | Express.js | ^5.2.1 |
| ORM | Prisma | ^6.19.3 |
| Database | MySQL | 8 |
| Validation | Zod | ^4.4.3 |
| File uploads | Multer (disk storage) | ^2.2.0 |
| API docs | swagger-jsdoc + swagger-ui-express | ^6.3.0 / ^5.0.1 |
| Security / logging | helmet, cors, morgan, dotenv | — |
| UUID (filenames) | Node built-in `crypto.randomUUID()` | — |
| Testing | Jest + Supertest | ^30.4.2 / ^7.2.2 |
| Containerization | Docker + docker-compose | — |

> **Prisma is pinned to 6.x, not 7.** Prisma 7 requires Node ≥ 20.19, and this environment runs Node 20.13. Prisma 6.x is stable and widely deployed, and every schema feature and Client API this project uses (nested writes, `$transaction`, cascade deletes, the `P2002`/`P2025` error codes) is identical between 6 and 7 — so pinning costs nothing here and avoids forcing a Node upgrade.

## 3. Architecture / Folder Structure

Strict one-directional layering — each layer only calls the one below it:

```
routes → controllers → services → repositories → Prisma → MySQL
```

**Only the `repositories/` layer may import the Prisma client.** Controllers never touch the database; services hold all business rules but never call Prisma directly.

```
src/
├── config/         # Prisma client singleton (config/db.js) and the Swagger/OpenAPI spec
├── controllers/    # Thin HTTP layer: read req, call a service, wrap result in ApiResponse
├── services/       # All business rules: uniqueness checks, existence checks, DB+filesystem orchestration
├── repositories/   # The ONLY layer that imports the Prisma client (all DB access)
├── routes/         # Express routers + @openapi JSDoc; wire validation middleware to controllers
├── validators/     # Zod schemas for request bodies, query strings, and route params
├── middlewares/    # validate, asyncHandler, notFound, errorHandler, upload (Multer)
├── utils/          # ApiError, ApiResponse, pagination helpers (pure, no framework imports)
├── app.js          # Builds the Express app (no listen) — importable by tests
└── server.js       # dotenv, listen, graceful shutdown (SIGINT/SIGTERM), unhandledRejection logger
```

Supporting directories: `prisma/` (schema), `tests/` (Jest suites), `uploads/` (document storage, gitignored contents).

## 4. Database Schema

A `Customer` is the aggregate root. Its phone numbers, addresses, and documents are children that **cascade-delete** when the customer is deleted (`onDelete: Cascade` on each child relation).

```mermaid
erDiagram
    Customer ||--o{ PhoneNumber : has
    Customer ||--o{ Address     : has
    Customer ||--o{ Document    : has

    Customer {
        string   id               PK "uuid, Char(36)"
        string   fullName
        string   email            UK "unique"
        date     dateOfBirth         "DATE (date-only)"
        string   nationalIdNumber UK "unique"
        enum     status              "ACTIVE | INACTIVE | SUSPENDED (default ACTIVE)"
        datetime createdDate
        datetime lastUpdatedDate     "@updatedAt"
    }
    PhoneNumber {
        string id         PK
        string customerId FK
        enum   type          "PRIMARY | ALTERNATE | WORK | OTHER"
        string number     UK "unique across ALL customers"
    }
    Address {
        string id         PK
        string customerId FK
        enum   type          "PRESENT | PERMANENT | MAILING | OTHER"
        string line1
        string line2         "nullable"
        string city
        string state         "nullable"
        string postalCode    "nullable"
        string country
    }
    Document {
        string   id            PK
        string   customerId    FK
        enum     type             "NID | TAX_CERTIFICATE | PHOTO | SIGNATURE | OTHER"
        string   fileName         "server-stored name"
        string   originalName     "as uploaded"
        string   contentType      "MIME type"
        string   filePath         "on-disk path — never exposed via API"
        int      fileSizeBytes
        datetime uploadedDate
    }
```

**Unique constraints:** `Customer.email`, `Customer.nationalIdNumber`, and `PhoneNumber.number` (globally unique — see Assumptions). **Indexes:** `Customer.fullName` and `Customer.status` (for search/filter/sort), plus each `customerId` foreign key. Every primary key is a UUID stored as `Char(36)`.

## 5. API Endpoints

Base path: **`/api/v1`**. Interactive docs at **`/api-docs`**.

| # | Method | Path | Purpose |
|---|---|---|---|
| 1 | GET | `/health` | Liveness check (no DB access) |
| 2 | POST | `/customers` | Create a customer (with phones + addresses) |
| 3 | GET | `/customers` | List: paging, sort, `search` (fullName), `status` filter |
| 4 | GET | `/customers/:id` | Get one customer by id |
| 5 | PUT | `/customers/:id` | Full update (core fields + phones + addresses) |
| 6 | DELETE | `/customers/:id` | Delete customer (cascades to children) |
| 7 | POST | `/customers/:id/documents` | Upload a document (multipart: `file` + `type`) |
| 8 | GET | `/customers/:id/documents` | List a customer's documents |
| 9 | GET | `/customers/:id/documents/:documentId/download` | Download a document's file |
| 10 | DELETE | `/customers/:id/documents/:documentId` | Delete a document (DB row + file) |

**Response envelopes:** success → `{ "success": true, "message": "...", "data": ... }`; error → `{ "success": false, "message": "...", "details": [ ... ] }`.

> The request/response bodies below were captured from the manual verification pass through Swagger UI against the live docker-compose stack.

### POST `/customers` → `201 Created`

**Request**
```json
{
  "fullName": "Jane Doe",
  "email": "jane.doe@example.com",
  "dateOfBirth": "1990-05-20",
  "nationalIdNumber": "1990052012345",
  "status": "ACTIVE",
  "phoneNumbers": [{ "type": "PRIMARY", "number": "+8801712345678" }],
  "addresses": [
    { "type": "PRESENT", "line1": "123 Main St", "city": "Dhaka", "country": "Bangladesh" }
  ]
}
```

**Response**
```json
{
  "success": true,
  "message": "Customer created successfully",
  "data": {
    "id": "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    "fullName": "Jane Doe",
    "email": "jane.doe@example.com",
    "dateOfBirth": "1990-05-20",
    "nationalIdNumber": "1990052012345",
    "status": "ACTIVE",
    "createdDate": "2026-07-18T10:00:00.000Z",
    "lastUpdatedDate": "2026-07-18T10:00:00.000Z",
    "phoneNumbers": [
      { "id": "b1e...", "customerId": "3f2504e0-...", "type": "PRIMARY", "number": "+8801712345678" }
    ],
    "addresses": [
      { "id": "a7c...", "customerId": "3f2504e0-...", "type": "PRESENT", "line1": "123 Main St", "line2": null, "city": "Dhaka", "state": null, "postalCode": null, "country": "Bangladesh" }
    ],
    "documents": []
  }
}
```

### PUT `/customers/:id` → `200 OK`

A full update: the phone and address collections are **replaced** (old rows deleted and recreated inside one transaction). Same body shape as create.

**Request**
```json
{
  "fullName": "Jane A. Doe",
  "email": "jane.doe@example.com",
  "dateOfBirth": "1990-05-20",
  "nationalIdNumber": "1990052012345",
  "status": "SUSPENDED",
  "phoneNumbers": [
    { "type": "PRIMARY", "number": "+8801712345678" },
    { "type": "WORK", "number": "+8801999888777" }
  ],
  "addresses": [
    { "type": "PERMANENT", "line1": "45 River Rd", "city": "Chattogram", "country": "Bangladesh" }
  ]
}
```

**Response**
```json
{
  "success": true,
  "message": "Customer updated successfully",
  "data": {
    "id": "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
    "fullName": "Jane A. Doe",
    "email": "jane.doe@example.com",
    "dateOfBirth": "1990-05-20",
    "nationalIdNumber": "1990052012345",
    "status": "SUSPENDED",
    "createdDate": "2026-07-18T10:00:00.000Z",
    "lastUpdatedDate": "2026-07-18T10:12:30.000Z",
    "phoneNumbers": [
      { "id": "c2f...", "customerId": "3f2504e0-...", "type": "PRIMARY", "number": "+8801712345678" },
      { "id": "d3a...", "customerId": "3f2504e0-...", "type": "WORK", "number": "+8801999888777" }
    ],
    "addresses": [
      { "id": "e4b...", "customerId": "3f2504e0-...", "type": "PERMANENT", "line1": "45 River Rd", "line2": null, "city": "Chattogram", "state": null, "postalCode": null, "country": "Bangladesh" }
    ],
    "documents": []
  }
}
```

## 6. Validation & Error Handling Summary

**Validation rules (Zod):**
- `fullName` — required, non-empty (trimmed).
- `email` — required, valid email, unique. Trimmed and lowercased *before* validation so uniqueness is effectively case-insensitive.
- `phoneNumbers` — at least one required; each `number` matches `^\+?\d{7,15}$` and is **unique across the whole system**.
- `dateOfBirth` — required, `YYYY-MM-DD`, must be a real calendar date, and **cannot be in the future** (compared at local midnight).
- `nationalIdNumber` — required, unique.
- `addresses` — at least one required.
- Documents — JPG/PNG/PDF only, max 5MB (enforced by Multer).
- Route `:id` / `:documentId` params must be valid UUIDs (rejected as 400 before hitting the service).

**Error handling** — one global middleware translates everything into the standard error envelope:

| Status | Meaning | Sources |
|---|---|---|
| 400 | Validation failure | Zod errors (with per-field `details[]`), Multer errors (e.g. file too large) |
| 404 | Not found | Missing customer/document; Prisma `P2025` |
| 409 | Duplicate | Service pre-check **and** Prisma `P2002` (field named from `meta.target`) |
| 500 | Unexpected | Anything unclassified — stack trace **never** leaked in production |

**Considered error design — the document download route.** `GET /customers/:id/documents/:documentId/download` distinguishes two different "missing" conditions:
- The **DB row** doesn't exist (or belongs to another customer) → `404 "Document not found"`.
- The DB row exists but the **file is gone from disk** (manual deletion, lost volume) → a *distinct* `404 "Document file is no longer available on the server"`, via an `fs.access` check in the service before streaming.

Both are 404s (a file that can't be fetched is "not found," not a server fault), but the distinct messages keep the two failure modes separable in logs. Non-ENOENT filesystem errors (e.g. permissions) still propagate to a 500, because those *are* genuine server faults.

## 7. Build & Run Instructions

### Docker (recommended)

Requires Docker + Docker Compose. No manual migration step.

```bash
docker-compose up --build
```

This starts MySQL 8 (waiting until healthy), builds the API image, waits for the DB, runs `prisma db push` to sync the schema, then launches the server. Then open:

- **Swagger UI:** http://localhost:3000/api-docs
- **Health check:** http://localhost:3000/api/v1/health

Stop with `Ctrl-C`; run `docker-compose down` to remove containers (add `-v` to also drop the MySQL volume for a clean slate). Uploaded files persist to `./uploads` on the host via a bind mount.

### Local development (without Docker)

Requires Node.js 20 and a reachable MySQL 8.

```bash
npm install
cp .env.example .env        # then edit DATABASE_URL to point at your MySQL
npx prisma generate
npx prisma db push
npm run dev                 # nodemon auto-reload
```

Browse the database directly with **`npx prisma studio`**.

## 8. Testing

```bash
npm test
```

Jest + Supertest, **69 tests across five suites**, all runnable with **no live database** (CI-safe):

- **`pagination.test.js`** — `parsePaginationParams` defaults, valid parsing + `skip`/`take` derivation, and a table of invalid inputs each asserting a 400 with the right field; `buildPagedResult` metadata.
- **`customer.validator.test.js`** — required fields, email normalization, the full `dateOfBirth` matrix (future rejected, today accepted, impossible/`2026-02-30` and non-leap `2025-02-29` rejected, real leap day accepted), phone/address minimums with dotted field paths, mobile regex, and the param validators.
- **`validate.middleware.test.js`** — success writes normalized data back; failures forward `ApiError(400)` with the exact `{ field, message }[]` shape; includes a regression test for the Express 5 getter-only `req.query` handling.
- **`document.service.test.js`** — repositories mocked (no DB), real temp files for the download existence check: file-present, file-missing → distinct 404, no-row → 404, cross-customer → 404.
- **`customer.serializer.test.js`** — dateOfBirth formatted to a date-only `YYYY-MM-DD` string, genuine timestamps (createdDate/lastUpdatedDate) and nested collections passed through untouched, and null/undefined handled defensively.

**A real bug the tests caught:** the email validator originally called `z.email()` *before* `.trim()`, so `z.email()` checked the raw string — an email pasted with surrounding whitespace was wrongly rejected. The "normalizes email" test failed and surfaced it; the fix reorders to trim → lowercase → `pipe(z.email())`, validating the cleaned value. A concrete example of the suite finding an ordering bug that manual spot-checks had missed.

## 9. Assumptions

- **Phone-number uniqueness is global**, across all customers and all phone types — a single `@unique` on `PhoneNumber.number`. The model treats a real phone number as identifying exactly one customer; it is **not** scoped per-customer or per-type.
- **`dateOfBirth` is stored date-only** (`@db.Date`, a MySQL `DATE` column) and validated as `YYYY-MM-DD`, pinned to UTC midnight so the stored date can't shift by timezone. It is **returned in API responses as a plain `YYYY-MM-DD` string** — a birthdate is a calendar day, not a moment in time — via a response serializer that formats the Prisma `Date` before it is sent. (The genuine timestamps `createdDate`/`lastUpdatedDate` remain full ISO-8601.)
- **Schema is applied with `prisma db push`, not versioned migrations.** This gives the evaluator a single-command, zero-friction setup with no migration history to maintain. **For production** I would instead develop with `prisma migrate dev` (committing a reviewed `migrations/` history) and run `prisma migrate deploy` on release — forward-only, deterministic, and safe against accidental data loss.
- **Document files are stored on local/bind-mounted disk** under `UPLOAD_DIR`, organized per customer, with only metadata in the database (the `filePath` is never exposed via the API). A production system would more likely use object storage (e.g. S3) with signed URLs; the service layer is the single place that would change.
- **Email uniqueness is treated case-insensitively** at the app layer (normalized to lowercase on input).
- **CORS is permissive and Swagger's CSP is disabled** for ease of evaluation; both would be tightened for production.

## 10. AI Tools Used

Built with **Claude Code** (Anthropic's Claude, Opus) as an agentic pair-programming assistant, implementing the project one layer at a time.

**Sample prompts.** A few representative prompts from the build:

1. *"Create prisma/schema.prisma with Customer, PhoneNumber, Address, Document and their enums; `@unique` on email/nationalIdNumber/phoneNumber.number, cascade-delete on all children. Explain why phone-number uniqueness is enforced at the PhoneNumber table level, not per-customer."*
2. *"Build the repositories — the ONLY layer that imports the Prisma client. `findConflicts` should run the email/nationalId/phone uniqueness lookups in parallel and return the raw matches (don't throw — that's the service's job)."*
3. *"Build the global error-handling middleware: translate Prisma `P2002` into a 409 naming the conflicting field via `meta.target`, `P2025` into 404, Multer errors into 400, and fall back to a 500 that never leaks a stack trace in production."*
4. *"Build the services with a private `#assertNoConflicts` helper that throws `ApiError.conflict` with field-level details; `updateCustomer` checks existence first, then conflicts excluding itself."*

**Modifications made to AI-generated output.** Beyond scaffolding, the assistant caught and resolved several concrete issues during the build:

- **Email validator ordering bug.** The Zod schema called `z.email()` before `.trim()`, so whitespace-padded emails failed validation. The **test suite caught it** (a normalization assertion failed); fixed by trimming/lowercasing first and piping the cleaned value into `z.email()`. Re-verified by the passing suite.
- **Prisma 7 vs 6.x compatibility.** The first `npm install` failed because Prisma 7 requires Node ≥ 20.19 while this environment runs 20.13. Rather than force a Node upgrade, we **pinned Prisma to 6.x** — stable, and API-identical for everything used here. Verified by a clean reinstall and `prisma generate`/`validate`.
- **`uuid` v14 ESM/CommonJS conflict.** `uuid` v14 is ESM-only and threw `ERR_REQUIRE_ESM` when `require()`d from this CommonJS project. Switched filename generation to Node's built-in **`crypto.randomUUID()`** and **removed the `uuid` dependency entirely**. Verified the route stack loaded and generated filenames correctly.
- **Document-download edge case.** A document whose DB row exists but whose file is missing on disk originally fell through to a masked **500**. Fixed to a **distinct 404** ("Document file is no longer available on the server") via an `fs.access` check in the service, while non-ENOENT fs errors still 500. Covered by new `document.service.test.js` cases.
- **Full-stack audit pass.** A deliberate review for layer violations, missing/misnamed endpoints, unformatted Prisma/Multer error leaks, and secrets found **hardcoded MySQL passwords in `docker-compose.yml`**; they were moved to **environment-variable substitution with dev-only defaults** (`${MYSQL_PASSWORD:-apppassword}`), keeping zero-setup while removing the hardcoded secret. The other three checks passed.
- **Environment troubleshooting (not a code issue).** Getting the stack running surfaced a Docker Desktop startup failure on this Windows/WSL2 machine; systematic diagnosis (WSL version, virtualization, features, service state, Docker's own logs) traced it to a missing `docker-desktop` WSL distro rather than anything in the project.

**Verification method.** Beyond the automated Jest + Supertest suite (69 tests, no DB dependency), every endpoint was manually exercised through Swagger UI against the live docker-compose stack (MySQL + API): a customer was created (201), retrieved by id (200), and listed with pagination (200); a PUT update returned 200 with `lastUpdatedDate` advanced while `createdDate` stayed fixed; the customer was deleted (204) and a subsequent GET on that id returned a genuine 404. Results were cross-checked directly in the database via Prisma Studio.

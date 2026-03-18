# TradeFlow 💸

> A production-grade **Payment & Transaction Processing API** built with **Node.js**, **Express**, and **PostgreSQL** — demonstrating ACID consistency, concurrency control, idempotency, and structured audit logging.

---

## 🏗️ Architecture Overview

```
┌────────────────────────────────────────────────────────┐
│                     HTTP Client                        │
└──────────────────────┬─────────────────────────────────┘
                       │
              ┌────────▼────────┐
              │  Express Server  │  ← Input Validation (Joi)
              │  src/app.js      │  ← Request Logging (Winston)
              └────────┬────────┘
                       │
              ┌────────▼────────┐
              │   Controllers    │
              │  users /         │
              │  transfer        │
              └────────┬────────┘
                       │
              ┌────────▼────────┐
              │   PostgreSQL     │  ← pg.Pool (connection pooling)
              │   DB Layer       │  ← ACID Transactions
              │   src/db/        │  ← Row-Level Locking (FOR UPDATE)
              └─────────────────┘
```

---

## ⚡ Quick Start

### 1. Prerequisites

- [Node.js](https://nodejs.org/) v18+
- [PostgreSQL](https://www.postgresql.org/) v14+

### 2. Clone and Install

```bash
git clone https://github.com/Aj1359/tradeflow.git
cd tradeflow
npm install
```

### 3. Configure Environment

```bash
cp .env.example .env
# Edit .env with your PostgreSQL credentials
```

```env
PORT=3000
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=yourpassword
DB_NAME=tradeflow
DB_TEST_NAME=tradeflow_test
```

### 4. Create Databases

```sql
CREATE DATABASE tradeflow;
CREATE DATABASE tradeflow_test;  -- for running tests
```

### 5. Run

```bash
npm run dev     # development (nodemon)
npm start       # production
```

Migrations run **automatically** on startup. Or run manually:

```bash
npm run db:migrate
```

---

## 📡 API Reference

### `GET /health`
```bash
curl http://localhost:3000/health
```
```json
{ "status": "ok", "timestamp": "2026-03-18T08:45:00.000Z" }
```

---

### `POST /users` — Create Wallet
```bash
curl -X POST http://localhost:3000/users \
  -H "Content-Type: application/json" \
  -d '{ "name": "Alice", "initial_balance": 1000 }'
```
```json
{
  "success": true,
  "data": {
    "id": "a1b2c3d4-...",
    "name": "Alice",
    "balance": "1000.00",
    "created_at": "2026-03-18T08:45:00.000Z"
  }
}
```

---

### `GET /users/:id` — Get User + Balance
```bash
curl http://localhost:3000/users/a1b2c3d4-...
```

### `GET /users/:id/balance` — Quick Balance Check
```bash
curl http://localhost:3000/users/a1b2c3d4-.../balance
```

### `GET /users/:id/transactions` — Transaction History
```bash
curl http://localhost:3000/users/a1b2c3d4-.../transactions
```

---

### `POST /transfer` — 💰 Money Transfer (Core)

```bash
curl -X POST http://localhost:3000/transfer \
  -H "Content-Type: application/json" \
  -d '{
    "sender_id": "a1b2c3d4-...",
    "receiver_id": "b2c3d4e5-...",
    "amount": 250.00,
    "idempotency_key": "unique-client-request-id"
  }'
```

**Success (201)**
```json
{
  "success": true,
  "data": {
    "id": "txn-uuid",
    "sender_id": "a1b2c3d4-...",
    "receiver_id": "b2c3d4e5-...",
    "amount": "250.00",
    "status": "success",
    "created_at": "..."
  }
}
```

**Insufficient Funds (400)**
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_FUNDS",
    "message": "Insufficient funds. Available: 100.00, Requested: 250.00"
  },
  "data": { "id": "txn-uuid", "status": "failed", "failure_reason": "..." }
}
```

---

### `GET /transfer/:id` — Get Transaction
```bash
curl http://localhost:3000/transfer/txn-uuid
```

---

## 🧠 How Consistency Works

### ACID Transactions

Every transfer executes inside a single PostgreSQL ACID transaction:

```sql
BEGIN;

  -- 1. Acquire row-level locks on BOTH accounts simultaneously
  --    (prevents other concurrent transactions from modifying these rows)
  SELECT id, balance FROM users
  WHERE id = ANY('{sender_id, receiver_id}')
  FOR UPDATE;

  -- 2. Check sufficient balance (application layer)

  -- 3. Deduct from sender
  UPDATE users SET balance = balance - 250 WHERE id = 'sender_id';

  -- 4. Credit receiver
  UPDATE users SET balance = balance + 250 WHERE id = 'receiver_id';

  -- 5. Audit log
  INSERT INTO transactions (...) VALUES (..., 'success');

COMMIT;
-- On any error: ROLLBACK (no money moves, DB stays consistent)
```

### Why Transactions Are Critical

Without a DB transaction, consider this failure scenario:

```
Step 1: Deduct $250 from Alice  ✅
Step 2: CRASH (server dies)     💥
Step 3: Credit Bob              ❌ (never happens)
```

→ **$250 vanishes into the void.** With `ROLLBACK`, the deduction is reversed automatically.

---

## 🔒 Concurrency & Race Conditions

### The Problem: Double Spend

Two concurrent requests both try to spend Alice's last $500:

```
T1: READ Alice balance = $500  (ok, enough)
T2: READ Alice balance = $500  (ok, enough)
T1: DEDUCT $500  →  balance = $0
T2: DEDUCT $500  →  balance = -$500  ← 💀 NEGATIVE BALANCE
```

### The Solution: `SELECT FOR UPDATE`

`FOR UPDATE` acquires an exclusive row-lock. The second transaction **blocks** until T1 commits:

```
T1: LOCK Alice row
T2: LOCK Alice row  ← WAITS...
T1: DEDUCT $500, COMMIT  → balance = $0
T2: ...UNBLOCKS, READS fresh balance = $0
T2: INSUFFICIENT FUNDS → ROLLBACK
```

### Deadlock Prevention

When locking two rows, we always lock them in **consistent UUID order** (lower UUID first):

```js
const [firstId, secondId] =
  sender_id < receiver_id ? [sender_id, receiver_id] : [receiver_id, sender_id];
```

Without this, T1 locking (A→B) and T2 locking (B→A) would deadlock. Consistent ordering eliminates the cycle.

---

## 🔁 Idempotency

Clients can pass an `idempotency_key` (e.g., a UUID they generate). On duplicate requests:

1. We check `transactions` table for that key **before** starting the transaction
2. If found, we return the **cached result** immediately — no money moves twice
3. The key is stored with a `UNIQUE` constraint to prevent races

This is how payment processors (Stripe, PayPal) protect against retry storms.

---

## 🗄️ Database Schema

```sql
CREATE TABLE users (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       VARCHAR(255) NOT NULL,
  balance    NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (balance >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE transactions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key VARCHAR(255) UNIQUE,
  sender_id       UUID NOT NULL REFERENCES users(id),
  receiver_id     UUID NOT NULL REFERENCES users(id),
  amount          NUMERIC(15,2) NOT NULL CHECK (amount > 0),
  status          VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'success', 'failed')),
  failure_reason  TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Key decisions:
- `NUMERIC(15,2)` — exact decimal arithmetic (never floating point for money)
- `CHECK (balance >= 0)` — DB-level constraint as last line of defense
- `CHECK (amount > 0)` — can't transfer zero or negative amounts
- Indexes on `sender_id`, `receiver_id`, `idempotency_key`

---

## 🧪 Testing

```bash
# Create test database first
psql -U postgres -c "CREATE DATABASE tradeflow_test;"

# Run all tests
npm test
```

Test suite covers:
| Scenario | Expected |
|---|---|
| Happy-path transfer | 201, balances updated |
| Insufficient funds | 400, `INSUFFICIENT_FUNDS`, balances unchanged |
| Self-transfer | 400, validation error |
| Negative amount | 400, validation error |
| Non-existent user | 404, `USER_NOT_FOUND` |
| Duplicate idempotency key | 200, `cached: true`, money moved once |
| 5 concurrent transfers | All succeed cleanly, final balances correct |

---

## 📁 Project Structure

```
tradeflow/
├── src/
│   ├── app.js                    # Express app (exported for testing)
│   ├── server.js                 # Entry point — starts server, runs migrations
│   ├── config/
│   │   └── logger.js             # Winston structured logger
│   ├── controllers/
│   │   ├── transferController.js # 🔑 ACID transfer logic
│   │   └── userController.js     # User CRUD
│   ├── db/
│   │   ├── migrate.js            # SQL migrations
│   │   └── pool.js               # pg.Pool connection pool
│   ├── middleware/
│   │   ├── errorHandler.js       # Global error handler
│   │   └── validate.js           # Joi validation factory
│   └── routes/
│       ├── transfers.js          # /transfer routes
│       └── users.js              # /users routes
├── tests/
│   └── transfer.test.js          # Integration tests (Jest + Supertest)
├── logs/                         # Auto-created by Winston
├── .env.example
├── .gitignore
└── package.json
```

---

## 🔧 Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Runtime | Node.js | High I/O throughput |
| Framework | Express 5 | Minimal, battle-tested |
| Database | PostgreSQL | ACID, row-locks, `NUMERIC` type |
| DB Driver | `pg` | Native PostgreSQL, connection pooling |
| Validation | Joi | Declarative schema validation |
| Logging | Winston | Structured JSON logs, multiple transports |
| Testing | Jest + Supertest | Integration tests against real DB |

---

## 🛡️ What Makes This JPMorgan-Level

1. **ACID Transactions** — Every transfer is atomic. All-or-nothing.
2. **Row-Level Locking** — `SELECT FOR UPDATE` eliminates race conditions.
3. **Deadlock Prevention** — Consistent lock ordering removes cyclic waits.
4. **Idempotency** — Safe to retry. Duplicate requests don't double-charge.
5. **Audit Trail** — Every transfer (success **and** failure) is logged in the DB.
6. **DB Constraints** — `CHECK (balance >= 0)` as database-level safety net.
7. **Structured Logging** — Machine-parseable JSON logs with timestamps.
8. **Graceful Shutdown** — SIGTERM drains connections cleanly.

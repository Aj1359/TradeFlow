'use strict';

require('dotenv').config();
const pool = require('./pool');
const logger = require('../config/logger');

const SQL = `
-- Enable pgcrypto for gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       VARCHAR(255) NOT NULL,
  balance    NUMERIC(15,2) NOT NULL DEFAULT 0.00 CHECK (balance >= 0),
  api_key    UUID NOT NULL DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- For existing dev databases
ALTER TABLE users ADD COLUMN IF NOT EXISTS api_key UUID NOT NULL DEFAULT gen_random_uuid();

CREATE TABLE IF NOT EXISTS transactions (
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

CREATE INDEX IF NOT EXISTS idx_transactions_sender   ON transactions(sender_id);
CREATE INDEX IF NOT EXISTS idx_transactions_receiver ON transactions(receiver_id);
CREATE INDEX IF NOT EXISTS idx_transactions_idem_key ON transactions(idempotency_key);
`;

async function migrate() {
    const client = await pool.connect();
    try {
        logger.info('Running database migrations...');
        await client.query(SQL);
        logger.info('✅ Database migrations complete');
    } finally {
        client.release();
    }
}

// Allow running directly: `node src/db/migrate.js`
if (require.main === module) {
    migrate()
        .then(() => process.exit(0))
        .catch((err) => {
            logger.error('Migration failed', { error: err.message });
            process.exit(1);
        });
}

module.exports = migrate;

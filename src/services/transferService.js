'use strict';

/**
 * Transfer Service
 * ────────────────
 * Pure business logic — no HTTP concerns.
 * Controllers call these functions; services talk to the DB directly.
 *
 * Key design patterns used:
 *   - Row-level locking (SELECT FOR UPDATE) — prevents race conditions
 *   - Consistent lock ordering (lower UUID first) — prevents deadlocks
 *   - Idempotency check before BEGIN — returns cached result on duplicates
 *   - Failure transactions recorded inside the same txn — full audit trail
 */

const pool = require('../db/pool');
const logger = require('../config/logger');

/**
 * Execute an atomic money transfer between two users.
 *
 * @param {Object} params
 * @param {string} params.sender_id
 * @param {string} params.receiver_id
 * @param {number} params.amount
 * @param {string} [params.idempotency_key]
 * @param {string} params.api_key
 * @returns {{ cached: boolean, status: string, transaction: Object }}
 */
async function executeTransfer({ sender_id, receiver_id, amount, idempotency_key, api_key }) {
    const client = await pool.connect();

    try {
        // ── 1. Idempotency check (before BEGIN — cheap read, no lock needed) ──
        if (idempotency_key) {
            const existing = await client.query(
                'SELECT * FROM transactions WHERE idempotency_key = $1',
                [idempotency_key]
            );
            if (existing.rows.length > 0) {
                logger.info('Idempotent request — returning cached transaction', {
                    idempotency_key,
                    transaction_id: existing.rows[0].id,
                });
                return { cached: true, status: existing.rows[0].status, transaction: existing.rows[0] };
            }
        }

        // ── 2. BEGIN TRANSACTION ───────────────────────────────────────────────
        await client.query('BEGIN');

        // ── 3. Acquire row-level locks in consistent UUID order ───────────────
        //    Always lock the lower UUID first to prevent A→B / B→A deadlocks.
        const [firstId, secondId] =
            sender_id < receiver_id
                ? [sender_id, receiver_id]
                : [receiver_id, sender_id];

        const lockResult = await client.query(
            `SELECT id, balance, api_key FROM users WHERE id = ANY($1::uuid[]) FOR UPDATE`,
            [[firstId, secondId]]
        );

        // ── 4. Validate both users exist ──────────────────────────────────────
        if (lockResult.rows.length !== 2) {
            await client.query('ROLLBACK');
            const foundIds = lockResult.rows.map((r) => r.id);
            const missingId = [sender_id, receiver_id].find((id) => !foundIds.includes(id));
            const err = new Error(`User not found: ${missingId}`);
            err.status = 404;
            err.code = 'USER_NOT_FOUND';
            throw err;
        }

        // ── 5. Map rows to sender / receiver ──────────────────────────────────
        const userMap = Object.fromEntries(lockResult.rows.map((r) => [r.id, r]));
        const sender = userMap[sender_id];

        if (!api_key || sender.api_key !== api_key) {
            await client.query('ROLLBACK');
            const err = new Error('Invalid or missing API key for sender');
            err.status = 401;
            err.code = 'UNAUTHORIZED';
            throw err;
        }

        const senderBalance = parseFloat(sender.balance);
        const transferAmount = parseFloat(amount);

        // ── 6. Check sufficient balance ───────────────────────────────────────
        if (senderBalance < transferAmount) {
            // Record a FAILED transaction log INSIDE the transaction before committing
            const failedTx = await client.query(
                `INSERT INTO transactions
           (idempotency_key, sender_id, receiver_id, amount, status, failure_reason)
         VALUES ($1, $2, $3, $4, 'failed', $5)
         RETURNING *`,
                [
                    idempotency_key || null,
                    sender_id,
                    receiver_id,
                    amount,
                    `Insufficient funds. Balance: ${senderBalance.toFixed(2)}, Required: ${transferAmount.toFixed(2)}`,
                ]
            );
            await client.query('COMMIT');

            logger.warn('Transfer rejected: insufficient funds', { sender_id, receiver_id, amount, senderBalance });

            const err = new Error(
                `Insufficient funds. Available: ${senderBalance.toFixed(2)}, Requested: ${transferAmount.toFixed(2)}`
            );
            err.status = 400;
            err.code = 'INSUFFICIENT_FUNDS';
            err.transaction = failedTx.rows[0];
            throw err;
        }

        // ── 7. Deduct from sender ─────────────────────────────────────────────
        await client.query(
            'UPDATE users SET balance = balance - $1 WHERE id = $2',
            [amount, sender_id]
        );

        // ── 8. Credit receiver ────────────────────────────────────────────────
        await client.query(
            'UPDATE users SET balance = balance + $1 WHERE id = $2',
            [amount, receiver_id]
        );

        // ── 9. Record successful transaction ──────────────────────────────────
        const txResult = await client.query(
            `INSERT INTO transactions
         (idempotency_key, sender_id, receiver_id, amount, status)
       VALUES ($1, $2, $3, $4, 'success')
       RETURNING *`,
            [idempotency_key || null, sender_id, receiver_id, amount]
        );

        // ── 10. COMMIT ────────────────────────────────────────────────────────
        await client.query('COMMIT');

        logger.info('Transfer committed', {
            transaction_id: txResult.rows[0].id,
            sender_id,
            receiver_id,
            amount,
        });

        return { cached: false, status: 'success', transaction: txResult.rows[0] };

    } catch (err) {
        // Only rollback if we're inside a transaction that hasn't been committed
        if (!['INSUFFICIENT_FUNDS', 'USER_NOT_FOUND'].includes(err.code)) {
            await client.query('ROLLBACK').catch(() => { });
            logger.error('Transfer rolled back due to unexpected error', {
                sender_id, receiver_id, amount, error: err.message,
            });
        }
        throw err;
    } finally {
        client.release();
    }
}

/**
 * Retrieve a single transaction by ID.
 */
async function getTransactionById(id) {
    const result = await pool.query('SELECT * FROM transactions WHERE id = $1', [id]);
    if (result.rows.length === 0) {
        const err = new Error('Transaction not found');
        err.status = 404;
        err.code = 'TRANSACTION_NOT_FOUND';
        throw err;
    }
    return result.rows[0];
}

/**
 * List all transactions with optional filters.
 *
 * @param {Object} [filters]
 * @param {string} [filters.status]   - 'success' | 'failed'
 * @param {number} [filters.limit]    - max rows (default 50)
 * @param {number} [filters.offset]   - pagination offset (default 0)
 */
async function listTransactions({ status, limit = 50, offset = 0 } = {}) {
    const params = [];
    let where = '';

    if (status) {
        params.push(status);
        where = `WHERE status = $${params.length}`;
    }

    params.push(limit, offset);
    const result = await pool.query(
        `SELECT * FROM transactions
     ${where}
     ORDER BY created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params
    );
    return result.rows;
}

module.exports = { executeTransfer, getTransactionById, listTransactions };

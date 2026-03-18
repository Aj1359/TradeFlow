'use strict';

/**
 * User Service
 * ────────────
 * Database operations for the user/wallet domain.
 */

const pool = require('../db/pool');
const logger = require('../config/logger');

/**
 * Create a new user wallet.
 */
async function createUser({ name, initial_balance = 0 }) {
    const result = await pool.query(
        `INSERT INTO users (name, balance) VALUES ($1, $2) RETURNING *`,
        [name, initial_balance]
    );
    logger.info('User created', { user_id: result.rows[0].id, name });
    return result.rows[0];
}

/**
 * Find a user by ID. Throws 404 if not found.
 */
async function getUserById(id) {
    const result = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
    if (result.rows.length === 0) {
        const err = new Error('User not found');
        err.status = 404;
        err.code = 'USER_NOT_FOUND';
        throw err;
    }
    return result.rows[0];
}

/**
 * Get the transaction history for a user (as sender or receiver).
 */
async function getUserTransactions(id, { limit = 50, offset = 0 } = {}) {
    const result = await pool.query(
        `SELECT * FROM transactions
     WHERE sender_id = $1 OR receiver_id = $1
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
        [id, limit, offset]
    );
    return result.rows;
}

module.exports = { createUser, getUserById, getUserTransactions };

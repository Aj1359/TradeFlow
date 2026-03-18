'use strict';

const { Router } = require('express');
const Joi = require('joi');
const validate = require('../middleware/validate');
const { createUser, getUser, getBalance, getUserTransactions } = require('../controllers/userController');

const router = Router();

// ── Validation schema ──────────────────────────────────────────────────────
const createUserSchema = Joi.object({
    name: Joi.string().min(1).max(255).required(),
    initial_balance: Joi.number().min(0).precision(2).default(0),
});

/**
 * POST /users
 * Create a new user wallet account.
 */
router.post('/', validate(createUserSchema), createUser);

/**
 * GET /users/:id
 * Get full user details including current balance.
 */
router.get('/:id', getUser);

/**
 * GET /users/:id/balance
 * Quick balance check — returns only id, name, balance.
 */
router.get('/:id/balance', getBalance);

/**
 * GET /users/:id/transactions
 * Paginated transaction history for a user.
 * Query: ?limit=50&offset=0
 */
router.get('/:id/transactions', getUserTransactions);

module.exports = router;

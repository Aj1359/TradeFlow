'use strict';

const { Router } = require('express');
const Joi = require('joi');
const validate = require('../middleware/validate');
const { transferLimiter } = require('../middleware/rateLimiter');
const { transfer, getTransaction } = require('../controllers/transferController');

const router = Router();

// ── Validation schema ──────────────────────────────────────────────────────
const transferSchema = Joi.object({
    sender_id: Joi.string().uuid().required(),
    receiver_id: Joi.string().uuid().required(),
    amount: Joi.number().positive().precision(2).required().messages({
        'number.positive': 'Amount must be greater than 0',
        'any.required': 'amount is required',
    }),
    idempotency_key: Joi.string().max(255).optional(),
}).custom((value, helpers) => {
    if (value.sender_id === value.receiver_id) {
        return helpers.error('any.invalid');
    }
    return value;
}).messages({ 'any.invalid': 'sender_id and receiver_id must be different' });

/**
 * POST /transfer
 * Execute an ACID money transfer.
 * Protected by the stricter transfer rate limiter (20 req/min).
 */
router.post('/', transferLimiter, validate(transferSchema), transfer);

/**
 * GET /transfer/:id
 * Retrieve a specific transaction by its UUID.
 */
router.get('/:id', getTransaction);

module.exports = router;

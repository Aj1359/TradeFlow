'use strict';

/**
 * Transfer Controller — thin HTTP adapter.
 * All business logic lives in transferService.js.
 */

const transferService = require('../services/transferService');
const logger = require('../config/logger');

/**
 * POST /transfer
 */
async function transfer(req, res, next) {
    const { sender_id, receiver_id, amount, idempotency_key } = req.body;
    const api_key = req.headers['x-api-key'];
    try {
        const result = await transferService.executeTransfer({
            sender_id,
            receiver_id,
            amount,
            idempotency_key,
            api_key,
        });

        // Cached (idempotent repeat) → 200, fresh success → 201
        const statusCode = result.cached ? 200 : 201;
        return res.status(statusCode).json({
            success: true,
            cached: result.cached,
            data: result.transaction,
        });
    } catch (err) {
        // INSUFFICIENT_FUNDS has a failed transaction record attached
        if (err.code === 'INSUFFICIENT_FUNDS') {
            return res.status(400).json({
                success: false,
                error: { code: err.code, message: err.message },
                data: err.transaction || null,
            });
        }
        next(err);
    }
}

/**
 * GET /transfer/:id
 */
async function getTransaction(req, res, next) {
    try {
        const tx = await transferService.getTransactionById(req.params.id);
        res.status(200).json({ success: true, data: tx });
    } catch (err) {
        next(err);
    }
}

module.exports = { transfer, getTransaction };

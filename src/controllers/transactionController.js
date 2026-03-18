'use strict';

/**
 * Transaction Controller — thin HTTP adapter.
 * Lists all transactions with optional status filter and pagination.
 */

const transferService = require('../services/transferService');

/**
 * GET /transactions
 * Query params: ?status=success|failed&limit=50&offset=0
 */
async function listTransactions(req, res, next) {
    try {
        const { status, limit = '50', offset = '0' } = req.query;

        // Validate status filter if provided
        if (status && !['success', 'failed', 'pending'].includes(status)) {
            return res.status(400).json({
                success: false,
                error: {
                    code: 'VALIDATION_ERROR',
                    message: "status must be one of: success, failed, pending",
                },
            });
        }

        const transactions = await transferService.listTransactions({
            status,
            limit: parseInt(limit, 10),
            offset: parseInt(offset, 10),
        });

        res.status(200).json({
            success: true,
            count: transactions.length,
            data: transactions,
        });
    } catch (err) {
        next(err);
    }
}

module.exports = { listTransactions };

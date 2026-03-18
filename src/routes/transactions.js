'use strict';

const { Router } = require('express');
const { listTransactions } = require('../controllers/transactionController');

const router = Router();

/**
 * GET /transactions
 * List all transactions with optional filtering and pagination.
 *
 * Query params:
 *   status  — filter by 'success' | 'failed' | 'pending'
 *   limit   — max records to return (default 50)
 *   offset  — pagination offset (default 0)
 *
 * Example: GET /transactions?status=failed&limit=10&offset=0
 */
router.get('/', listTransactions);

module.exports = router;

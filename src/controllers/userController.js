'use strict';

/**
 * User Controller — thin HTTP adapter.
 * All database logic lives in userService.js.
 */

const userService = require('../services/userService');

/**
 * POST /users
 */
async function createUser(req, res, next) {
    try {
        const user = await userService.createUser(req.body);
        res.status(201).json({ success: true, data: user });
    } catch (err) {
        next(err);
    }
}

/**
 * GET /users/:id
 */
async function getUser(req, res, next) {
    try {
        const user = await userService.getUserById(req.params.id);
        res.status(200).json({ success: true, data: user });
    } catch (err) {
        next(err);
    }
}

/**
 * GET /users/:id/balance  (convenience endpoint)
 */
async function getBalance(req, res, next) {
    try {
        const { id, name, balance } = await userService.getUserById(req.params.id);
        res.status(200).json({ success: true, data: { id, name, balance } });
    } catch (err) {
        next(err);
    }
}

/**
 * GET /users/:id/transactions
 */
async function getUserTransactions(req, res, next) {
    try {
        const limit = parseInt(req.query.limit || '50', 10);
        const offset = parseInt(req.query.offset || '0', 10);
        const txns = await userService.getUserTransactions(req.params.id, { limit, offset });
        res.status(200).json({ success: true, data: txns });
    } catch (err) {
        next(err);
    }
}

module.exports = { createUser, getUser, getBalance, getUserTransactions };

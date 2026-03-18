'use strict';

/**
 * Rate Limiting Middleware
 * ────────────────────────
 * Uses express-rate-limit to throttle abusive clients.
 * Separate limits for general API and the sensitive /transfer endpoint.
 */

const rateLimit = require('express-rate-limit');

/**
 * General API limiter — 100 req / 15 min per IP
 */
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,   // 15 minutes
    max: 100,
    standardHeaders: true,       // Return X-RateLimit-* headers
    legacyHeaders: false,
    message: {
        success: false,
        error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Too many requests, please try again after 15 minutes.',
        },
    },
});

/**
 * Transfer-specific limiter — 20 transfers / 1 min per IP
 * Stricter to prevent abuse of the money movement endpoint.
 */
const transferLimiter = rateLimit({
    windowMs: 60 * 1000,        // 1 minute
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        error: {
            code: 'TRANSFER_RATE_LIMIT_EXCEEDED',
            message: 'Too many transfer requests, please slow down.',
        },
    },
});

module.exports = { apiLimiter, transferLimiter };

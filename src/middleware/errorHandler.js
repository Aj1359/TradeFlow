'use strict';

const logger = require('../config/logger');

/**
 * Global Express error handler.
 * Maps known error types to HTTP status codes.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
    const status = err.status || err.statusCode || 500;
    const message = err.message || 'Internal Server Error';

    logger.error('Request error', {
        method: req.method,
        path: req.path,
        status,
        message,
        stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined,
    });

    res.status(status).json({
        success: false,
        error: {
            code: err.code || 'INTERNAL_ERROR',
            message,
        },
    });
}

module.exports = errorHandler;

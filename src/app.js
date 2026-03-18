'use strict';

require('dotenv').config();
const express = require('express');
const path = require('path');
const logger = require('./config/logger');
const { apiLimiter } = require('./middleware/rateLimiter');
const errorHandler = require('./middleware/errorHandler');
const usersRouter = require('./routes/users');
const transfersRouter = require('./routes/transfers');
const transactionsRouter = require('./routes/transactions');

const app = express();

// ── Static Files & Body Parsing ────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '../public')));
app.use(express.json());

// ── Global Rate Limiter ────────────────────────────────────────────────────
// 100 requests per 15 minutes per IP (POST /transfer has its own tighter limit)
app.use(apiLimiter);

// ── Request Logger Middleware ──────────────────────────────────────────────
app.use((req, _res, next) => {
    logger.info(`${req.method} ${req.path}`, {
        ip: req.ip,
        body: req.method !== 'GET' ? req.body : undefined,
    });
    next();
});

// ── Health Check ───────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ── API Routes ─────────────────────────────────────────────────────────────
app.use('/users', usersRouter);
app.use('/transfer', transfersRouter);
app.use('/transactions', transactionsRouter);

// ── 404 Catch-All ──────────────────────────────────────────────────────────
app.use((_req, res) => {
    res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
});

// ── Global Error Handler ───────────────────────────────────────────────────
app.use(errorHandler);

module.exports = app;

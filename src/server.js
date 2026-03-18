'use strict';

require('dotenv').config();
const app = require('./app');
const migrate = require('./db/migrate');
const logger = require('./config/logger');

const PORT = process.env.PORT || 3000;

async function start() {
    // Run DB migrations before accepting connections
    await migrate();

    const server = app.listen(PORT, () => {
        logger.info(`🚀 TradeFlow API running on port ${PORT}`, {
            env: process.env.NODE_ENV || 'development',
            port: PORT,
        });
    });

    // Graceful shutdown
    process.on('SIGTERM', () => {
        logger.info('SIGTERM received — shutting down gracefully');
        server.close(() => {
            logger.info('HTTP server closed');
            require('./db/pool').end();
            process.exit(0);
        });
    });

    process.on('SIGINT', () => {
        logger.info('SIGINT received — shutting down gracefully');
        server.close(() => {
            logger.info('HTTP server closed');
            require('./db/pool').end();
            process.exit(0);
        });
    });
}

start().catch((err) => {
    logger.error('Failed to start server', { error: err.message });
    process.exit(1);
});

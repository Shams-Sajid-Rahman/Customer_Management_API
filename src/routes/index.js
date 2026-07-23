'use strict';

const express = require('express');
const customerRoutes = require('./customer.routes');

const router = express.Router();

/**
 * @openapi
 * /health:
 *   get:
 *     summary: Liveness check
 *     tags: [Health]
 *     description: Returns basic process health. Does NOT touch the database, so it
 *       stays fast and can't be brought down by DB issues.
 *     responses:
 *       200:
 *         description: Service is up
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string, example: OK }
 *                 data:
 *                   type: object
 *                   properties:
 *                     status: { type: string, example: UP }
 *                     uptime: { type: number, example: 123.45 }
 *                     timestamp: { type: string, format: date-time }
 */
router.get('/health', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'OK',
    data: {
      status: 'UP',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    },
  });
});

// Mount the customer (and nested document) routes under /customers.
router.use('/customers', customerRoutes);

module.exports = router;

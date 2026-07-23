'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const swaggerUi = require('swagger-ui-express');

const swaggerSpec = require('./config/swagger');
const routes = require('./routes');
const notFound = require('./middlewares/notFound');
const errorHandler = require('./middlewares/errorHandler');

/**
 * Builds and configures the Express app. It does NOT call listen() — that's
 * server.js's job. Keeping app creation separate makes the app importable by
 * tests (supertest) without opening a port.
 */
const app = express();

// --- Security & platform middleware (order matters) ------------------------

// helmet sets a batch of security-related HTTP headers.
// contentSecurityPolicy is disabled because the only HTML this service serves is
// the Swagger UI page, which relies on inline scripts/styles that helmet's
// default CSP would block. Everything else is JSON (no HTML surface for CSP to
// protect). In a production app that served real HTML, we'd instead craft a CSP
// that whitelists Swagger's needs rather than turning it off.
app.use(helmet({ contentSecurityPolicy: false }));

// CORS: permissive by default so the docs/clients can call the API during the
// assignment. In production you'd pass { origin: [...] } to restrict callers.
app.use(cors());

// Parse JSON bodies. The explicit limit caps request size so a client can't send
// an enormous payload and exhaust memory (our bodies are small).
app.use(express.json({ limit: '1mb' }));

// Request logging. Skipped under NODE_ENV=test so the test output stays clean.
if (process.env.NODE_ENV !== 'test') {
  const format = process.env.NODE_ENV === 'production' ? 'combined' : 'dev';
  app.use(morgan(format));
}

// --- API documentation ------------------------------------------------------
// Interactive Swagger UI, generated from the JSDoc @openapi blocks on the routes.
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// --- Application routes ------------------------------------------------------
app.use('/api/v1', routes);

// --- Terminal middleware (must be last) -------------------------------------
// Anything that didn't match a route becomes a 404 in our JSON envelope...
app.use(notFound);
// ...and every error (thrown, rejected, translated) funnels through here.
app.use(errorHandler);

module.exports = app;

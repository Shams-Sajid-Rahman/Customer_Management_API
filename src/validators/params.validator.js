'use strict';

const { z } = require('zod');

/**
 * Zod schemas for route path parameters.
 *
 * WHY validate params at all: our IDs are UUIDs. Validating the shape here means
 * a malformed id (e.g. "/customers/123") is rejected with a clean 400 *before*
 * it reaches the service/DB — instead of turning into a confusing "not found" or
 * a Prisma error on a bad identifier. Messages are consumer-facing (they land in
 * the 400 `details` array).
 */

const idParamSchema = z.object({
  id: z.uuid({ error: 'id must be a valid UUID' }),
});

const documentParamsSchema = z.object({
  // Nested document routes carry both the parent customer id and the document id;
  // both must be valid UUIDs.
  id: z.uuid({ error: 'id must be a valid UUID' }),
  documentId: z.uuid({ error: 'documentId must be a valid UUID' }),
});

module.exports = {
  idParamSchema,
  documentParamsSchema,
};

'use strict';

const ApiError = require('./ApiError');

/**
 * Pagination / sorting helpers for the list endpoint.
 *
 * Pure functions — no Express, no Prisma. parsePaginationParams takes a plain
 * query object (req.query) and returns normalized values; the repository decides
 * how to turn { skip, take, orderBy } into a Prisma call.
 */

// Defaults applied only when a param is ABSENT. A present-but-invalid value is
// rejected (see below) rather than silently coerced — the caller asked for
// something specific and we shouldn't quietly ignore it.
const DEFAULT_PAGE_NUMBER = 1;
const DEFAULT_PAGE_SIZE = 20;
const DEFAULT_SORT_BY = 'createdDate';
const DEFAULT_SORT_DIRECTION = 'desc';

// pageSize is capped so a client can't request a huge page and exhaust memory/DB.
const MIN_PAGE_SIZE = 1;
const MAX_PAGE_SIZE = 100;

// Whitelist of sortable columns — mirrors the fields listed in the Step 0
// contract. WHY a whitelist: sortBy is interpolated into an ORDER BY; accepting
// arbitrary field names would let a client sort by (or probe) columns we never
// intended to expose. Only these pass.
const SORTABLE_FIELDS = Object.freeze([
  'fullName',
  'email',
  'createdDate',
  'lastUpdatedDate',
  'dateOfBirth',
]);

const SORT_DIRECTIONS = Object.freeze(['asc', 'desc']);

/**
 * Parse & validate a value expected to be a positive integer.
 * Returns the parsed number, or throws ApiError.badRequest with a field detail.
 *
 * We validate the STRING form (query params always arrive as strings) so that
 * "1.5", "abc", "" and "10x" are all rejected rather than being loosely coerced
 * by parseInt (which would happily read "10x" as 10).
 */
function parseIntStrict(rawValue, fieldName) {
  const asString = String(rawValue).trim();

  // Only accept an unsigned run of digits — no signs, decimals, or trailing junk.
  if (!/^\d+$/.test(asString)) {
    throw ApiError.badRequest(`Invalid ${fieldName}: must be a positive integer`, [
      { field: fieldName, message: 'Must be a positive integer' },
    ]);
  }

  return Number(asString);
}

/**
 * Validate pagination + sorting params from req.query.
 *
 * Missing params fall back to sensible defaults; anything PRESENT but invalid
 * throws ApiError.badRequest (never silently defaults), so a client typo surfaces
 * as a clear 400 instead of returning unexpected data.
 *
 * @param {object} query  Typically req.query.
 * @returns {{
 *   pageNumber: number, pageSize: number,
 *   sortBy: string, sortDirection: 'asc'|'desc',
 *   skip: number, take: number
 * }}
 */
function parsePaginationParams(query = {}) {
  const { pageNumber, pageSize, sortBy, sortDirection } = query;

  // --- pageNumber: >= 1 ---
  let parsedPageNumber = DEFAULT_PAGE_NUMBER;
  if (pageNumber !== undefined && pageNumber !== '') {
    parsedPageNumber = parseIntStrict(pageNumber, 'pageNumber');
    if (parsedPageNumber < 1) {
      throw ApiError.badRequest('Invalid pageNumber: must be >= 1', [
        { field: 'pageNumber', message: 'Must be >= 1' },
      ]);
    }
  }

  // --- pageSize: 1..100 ---
  let parsedPageSize = DEFAULT_PAGE_SIZE;
  if (pageSize !== undefined && pageSize !== '') {
    parsedPageSize = parseIntStrict(pageSize, 'pageSize');
    if (parsedPageSize < MIN_PAGE_SIZE || parsedPageSize > MAX_PAGE_SIZE) {
      throw ApiError.badRequest(
        `Invalid pageSize: must be between ${MIN_PAGE_SIZE} and ${MAX_PAGE_SIZE}`,
        [{ field: 'pageSize', message: `Must be between ${MIN_PAGE_SIZE} and ${MAX_PAGE_SIZE}` }]
      );
    }
  }

  // --- sortBy: must be in the whitelist ---
  let parsedSortBy = DEFAULT_SORT_BY;
  if (sortBy !== undefined && sortBy !== '') {
    if (!SORTABLE_FIELDS.includes(sortBy)) {
      throw ApiError.badRequest(
        `Invalid sortBy: must be one of ${SORTABLE_FIELDS.join(', ')}`,
        [{ field: 'sortBy', message: `Must be one of: ${SORTABLE_FIELDS.join(', ')}` }]
      );
    }
    parsedSortBy = sortBy;
  }

  // --- sortDirection: asc | desc ---
  let parsedSortDirection = DEFAULT_SORT_DIRECTION;
  if (sortDirection !== undefined && sortDirection !== '') {
    if (!SORT_DIRECTIONS.includes(sortDirection)) {
      throw ApiError.badRequest("Invalid sortDirection: must be 'asc' or 'desc'", [
        { field: 'sortDirection', message: "Must be 'asc' or 'desc'" },
      ]);
    }
    parsedSortDirection = sortDirection;
  }

  return {
    pageNumber: parsedPageNumber,
    pageSize: parsedPageSize,
    sortBy: parsedSortBy,
    sortDirection: parsedSortDirection,
    // Derived values the repository feeds straight into Prisma. Kept here so the
    // skip math lives in one place and isn't re-derived per repository.
    skip: (parsedPageNumber - 1) * parsedPageSize,
    take: parsedPageSize,
  };
}

/**
 * Wrap a page of results with the metadata a client needs to render pagination.
 *
 * @param {Array} items        The rows for the current page.
 * @param {number} totalCount  Total rows matching the filter (across all pages).
 * @param {number} pageNumber  Current 1-based page.
 * @param {number} pageSize    Page size used for the query.
 */
function buildPagedResult(items, totalCount, pageNumber, pageSize) {
  // Guard against pageSize 0 (shouldn't happen post-validation, but keeps this
  // helper safe to unit-test in isolation and avoids a divide-by-zero).
  const totalPages = pageSize > 0 ? Math.ceil(totalCount / pageSize) : 0;

  return {
    items,
    pagination: {
      pageNumber,
      pageSize,
      totalCount,
      totalPages,
      hasPreviousPage: pageNumber > 1,
      hasNextPage: pageNumber < totalPages,
    },
  };
}

module.exports = {
  parsePaginationParams,
  buildPagedResult,
  // Exported so validators/tests can reuse the exact same whitelists rather than
  // duplicating the allowed values in two places (single source of truth).
  SORTABLE_FIELDS,
  SORT_DIRECTIONS,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
};

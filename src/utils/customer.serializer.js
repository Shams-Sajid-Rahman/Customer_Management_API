'use strict';

/**
 * Formats a stored date-only value into a clean "YYYY-MM-DD" string for API
 * responses.
 *
 * WHY: dateOfBirth is a @db.Date column, and Prisma returns it as a JS Date at
 * UTC midnight. Left alone, res.json() would serialize that as a full ISO
 * timestamp ("1990-05-20T00:00:00.000Z"), which is misleading — a birthdate is a
 * calendar day, not a moment in time. Reading the UTC date portion is
 * timezone-safe here precisely because the value was stored pinned to UTC midnight
 * (see the repository's toDate()).
 */
function formatDateOnly(value) {
  if (!value) return value; // null/undefined pass through unchanged
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString().slice(0, 10); // "YYYY-MM-DD"
}

/**
 * Maps a Customer entity (as returned by the repository) into its API response
 * shape. The only transformation is date-only formatting of dateOfBirth; every
 * other field passes through untouched — including the genuine timestamps
 * (createdDate, lastUpdatedDate) and the nested phones/addresses/documents, which
 * ARE points in time and should stay full ISO timestamps.
 */
function serializeCustomer(customer) {
  if (!customer) return customer;
  return {
    ...customer,
    dateOfBirth: formatDateOnly(customer.dateOfBirth),
  };
}

module.exports = { serializeCustomer, formatDateOnly };

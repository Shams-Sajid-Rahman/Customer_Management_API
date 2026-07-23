'use strict';

const prisma = require('../config/db');

/**
 * Customer repository — the ONLY customer-facing module that imports the Prisma
 * client. Everything above (services/controllers) speaks to the DB exclusively
 * through these functions, so all query/shape/transaction details stay in one place.
 */

// Fields of a Document that are safe to expose to clients. filePath is the
// server's internal on-disk location and is deliberately omitted from list/detail
// responses — clients should never see (or depend on) where we store files.
const documentPublicSelect = {
  id: true,
  customerId: true,
  type: true,
  fileName: true,
  originalName: true,
  contentType: true,
  fileSizeBytes: true,
  uploadedDate: true,
};

// The standard "full customer" shape returned by create/findById/update: the
// customer plus its phones, addresses, and (path-stripped) documents.
const customerInclude = {
  phoneNumbers: true,
  addresses: true,
  documents: { select: documentPublicSelect },
};

/**
 * dateOfBirth arrives as a validated "YYYY-MM-DD" string. Pin it to UTC midnight
 * before handing it to Prisma so the stored @db.Date column isn't shifted a day
 * by the server's local timezone. Returns undefined for undefined input so Prisma
 * simply leaves the column alone / uses its default.
 */
function toDate(value) {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Date) return value;
  return new Date(`${value}T00:00:00.000Z`);
}

// Map only the whitelisted child fields into Prisma's nested-create shape. Doing
// this explicitly (instead of spreading the raw input) means no unexpected keys
// from the request body can ever reach the DB layer.
function toPhoneCreateList(phoneNumbers = []) {
  return phoneNumbers.map((p) => ({ type: p.type, number: p.number }));
}

function toAddressCreateList(addresses = []) {
  return addresses.map((a) => ({
    type: a.type,
    line1: a.line1,
    line2: a.line2,
    city: a.city,
    state: a.state,
    postalCode: a.postalCode,
    country: a.country,
  }));
}

/**
 * Create a customer together with its phones and addresses in a SINGLE nested
 * Prisma call. WHY nested-create: Prisma wraps a nested write in one implicit
 * transaction, so either the customer and all its children are created, or none
 * are — we can't end up with a customer that has no phone/address.
 */
function create(data) {
  return prisma.customer.create({
    data: {
      fullName: data.fullName,
      email: data.email,
      dateOfBirth: toDate(data.dateOfBirth),
      nationalIdNumber: data.nationalIdNumber,
      status: data.status, // undefined -> DB default ACTIVE
      phoneNumbers: { create: toPhoneCreateList(data.phoneNumbers) },
      addresses: { create: toAddressCreateList(data.addresses) },
    },
    include: customerInclude,
  });
}

/**
 * Fetch one customer with children. documents come back WITHOUT filePath
 * (documentPublicSelect). Returns null if not found (caller decides on 404).
 */
function findById(id) {
  return prisma.customer.findUnique({
    where: { id },
    include: customerInclude,
  });
}

/**
 * Paged + filtered list. Runs the page query and the total count together in one
 * $transaction so both observe the same snapshot — the count can't drift from the
 * rows if a concurrent write lands between two separate queries.
 */
function findMany({ skip, take, sortBy, sortDirection, search, status }) {
  // Build the WHERE incrementally so we only add clauses that were requested.
  const where = {};

  if (search) {
    // Partial match on fullName. NOTE: we do NOT pass `mode: 'insensitive'` —
    // that option is unsupported on MySQL and would throw. MySQL's default
    // collation (utf8mb4_..._ci) is already case-insensitive, so a plain
    // `contains` matches "jane"/"JANE"/"Jane" alike.
    where.fullName = { contains: search };
  }

  if (status) {
    // Exact-match filter, only applied when a status was provided.
    where.status = status;
  }

  return prisma.$transaction([
    prisma.customer.findMany({
      where,
      skip,
      take,
      orderBy: { [sortBy]: sortDirection },
      include: customerInclude,
    }),
    prisma.customer.count({ where }),
  ]);
}

/**
 * Full update. PUT replaces the child collections, so we:
 *   1. delete the customer's existing phones + addresses,
 *   2. update the core fields and nested-create the new phones + addresses,
 * all inside ONE interactive $transaction. WHY all-or-nothing: if step 2 failed
 * (e.g. a duplicate phone number) after step 1 deleted the old rows, a
 * non-transactional version would leave the customer with NO phones/addresses.
 * The transaction rolls the deletes back on any failure.
 */
function update(id, data) {
  return prisma.$transaction(async (tx) => {
    await tx.phoneNumber.deleteMany({ where: { customerId: id } });
    await tx.address.deleteMany({ where: { customerId: id } });

    return tx.customer.update({
      where: { id },
      data: {
        fullName: data.fullName,
        email: data.email,
        dateOfBirth: toDate(data.dateOfBirth),
        nationalIdNumber: data.nationalIdNumber,
        status: data.status,
        phoneNumbers: { create: toPhoneCreateList(data.phoneNumbers) },
        addresses: { create: toAddressCreateList(data.addresses) },
      },
      include: customerInclude,
    });
  });
}

/**
 * Delete a customer. Child rows (phones/addresses/documents) are removed
 * automatically by the schema-level onDelete: Cascade — we don't delete them
 * here. (Files on disk are cleaned up separately by the service, since that's
 * filesystem orchestration, not a DB concern.)
 */
function remove(id) {
  return prisma.customer.delete({ where: { id } });
}

/**
 * Lightweight existence check. Selects only the id so we don't pull whole rows
 * just to answer "does this customer exist?".
 */
async function existsById(id) {
  const found = await prisma.customer.findUnique({
    where: { id },
    select: { id: true },
  });
  return found !== null;
}

/**
 * Uniqueness pre-check helper.
 *
 * WHY this lives in the repository (a pure query helper) rather than in the
 * service: the service owns the DECISION (which conflict -> which 409 message),
 * but the actual lookups are database reads, and repositories are the only layer
 * allowed to run them. So the service asks "are any of these values already
 * taken?" and this returns the raw matches; it deliberately does NOT throw —
 * turning a match into an error is a business rule, which is the service's job.
 *
 * IMPORTANT: this pre-check is a UX nicety, not the real guarantee. Between this
 * read and the subsequent write, a concurrent request could insert the same
 * email/phone/NID (a classic check-then-act race). The DB-level @unique
 * constraints are the actual safety net: the write will fail with P2002, which
 * the global error handler turns into the same 409 shape. So we get clean,
 * field-specific errors in the common case AND correctness under concurrency.
 *
 * @param {{email?:string, nationalIdNumber?:string, phoneNumbers?:Array<{number:string}>}} candidate
 * @param {string} [excludeId] customer id to ignore (used on update, so a record
 *        doesn't conflict with itself).
 */
function findConflicts({ email, nationalIdNumber, phoneNumbers }, excludeId) {
  const numbers = (phoneNumbers || []).map((p) => p.number);

  // On update, ignore the customer being updated when matching email / NID.
  const excludeCustomer = excludeId ? { id: { not: excludeId } } : {};
  // For phones, exclude rows owned by this customer (they'll be replaced anyway).
  const excludePhoneOwner = excludeId ? { customerId: { not: excludeId } } : {};

  return Promise.all([
    email
      ? prisma.customer.findFirst({
          where: { email, ...excludeCustomer },
          select: { id: true, email: true },
        })
      : null,
    nationalIdNumber
      ? prisma.customer.findFirst({
          where: { nationalIdNumber, ...excludeCustomer },
          select: { id: true, nationalIdNumber: true },
        })
      : null,
    numbers.length > 0
      ? prisma.phoneNumber.findMany({
          where: { number: { in: numbers }, ...excludePhoneOwner },
          select: { number: true, customerId: true },
        })
      : [],
  ]).then(([emailMatch, nationalIdMatch, phoneMatches]) => ({
    emailMatch,
    nationalIdMatch,
    phoneMatches,
  }));
}

module.exports = {
  create,
  findById,
  findMany,
  update,
  remove,
  existsById,
  findConflicts,
};

'use strict';

const customerRepository = require('../repositories/customer.repository');
const ApiError = require('../utils/ApiError');
const { parsePaginationParams, buildPagedResult } = require('../utils/pagination');

/**
 * CustomerService — all customer business rules live here: uniqueness enforcement,
 * existence checks, and orchestration. It talks ONLY to the repository (never
 * Prisma directly) and never touches req/res (that's the controller's job).
 *
 * Exported as a singleton instance. Call methods ON the instance
 * (customerService.createCustomer(...)) so the private #assertNoConflicts is
 * reachable via `this`.
 */
class CustomerService {
  /**
   * Throw a 409 with precise field-level details if email, nationalIdNumber, or
   * any submitted phone number already belongs to a DIFFERENT customer.
   *
   * WHY here (service) vs the repository: the repository ran the raw lookups; this
   * method applies the RULE (a match = a conflict) and crafts the client message.
   * This is the friendly-error path — the DB @unique constraints remain the true
   * race-condition safety net (a slip-through becomes a P2002 -> same 409 shape).
   *
   * @param {object} payload  validated customer body (email, nationalIdNumber, phoneNumbers[])
   * @param {string} [excludeId]  on update, the customer being updated (ignored in matches)
   */
  async #assertNoConflicts(payload, excludeId) {
    const { emailMatch, nationalIdMatch, phoneMatches } =
      await customerRepository.findConflicts(
        {
          email: payload.email,
          nationalIdNumber: payload.nationalIdNumber,
          phoneNumbers: payload.phoneNumbers,
        },
        excludeId
      );

    // Collect ALL conflicts (not just the first) so the client can fix everything
    // in one round-trip instead of discovering duplicates one at a time.
    const details = [];

    if (emailMatch) {
      details.push({ field: 'email', message: 'A customer with this email already exists' });
    }

    if (nationalIdMatch) {
      details.push({
        field: 'nationalIdNumber',
        message: 'A customer with this national ID number already exists',
      });
    }

    if (phoneMatches && phoneMatches.length > 0) {
      // De-duplicate in case the same number was matched more than once.
      const takenNumbers = [...new Set(phoneMatches.map((p) => p.number))];
      for (const number of takenNumbers) {
        details.push({
          field: 'phoneNumbers',
          message: `Phone number ${number} is already registered to another customer`,
        });
      }
    }

    if (details.length > 0) {
      throw ApiError.conflict('One or more unique fields are already in use', details);
    }
  }

  /** Create a customer after confirming its unique fields are free. */
  async createCustomer(payload) {
    // Pre-check for a clean 409; the DB constraint still guards concurrency.
    await this.#assertNoConflicts(payload);
    return customerRepository.create(payload);
  }

  /** Fetch one customer or 404. */
  async getCustomerById(id) {
    const customer = await customerRepository.findById(id);
    if (!customer) {
      throw ApiError.notFound(`Customer with id ${id} was not found`);
    }
    return customer;
  }

  /**
   * List customers with paging/sorting/filtering. Pagination parsing (and the
   * whitelist/validation of pageNumber/pageSize/sortBy/sortDirection) is delegated
   * to utils/pagination — the single source of truth for paging.
   */
  async listCustomers(query) {
    const { skip, take, pageNumber, pageSize, sortBy, sortDirection } =
      parsePaginationParams(query);

    // search/status were validated + normalized by the Zod query schema. An empty
    // search string is treated as "no search" by the repository (falsy check).
    const [items, totalCount] = await customerRepository.findMany({
      skip,
      take,
      sortBy,
      sortDirection,
      search: query.search,
      status: query.status,
    });

    return buildPagedResult(items, totalCount, pageNumber, pageSize);
  }

  /**
   * Full update. Existence is checked FIRST (so a missing customer is a clean 404,
   * not a confusing conflict/Prisma error), THEN conflicts are checked while
   * excluding this customer's own id/rows.
   */
  async updateCustomer(id, payload) {
    const exists = await customerRepository.existsById(id);
    if (!exists) {
      throw ApiError.notFound(`Customer with id ${id} was not found`);
    }

    await this.#assertNoConflicts(payload, id);
    return customerRepository.update(id, payload);
  }

  /** Delete after confirming the customer exists (clean 404 otherwise). */
  async deleteCustomer(id) {
    const exists = await customerRepository.existsById(id);
    if (!exists) {
      throw ApiError.notFound(`Customer with id ${id} was not found`);
    }

    // Children (phones/addresses/documents) cascade at the DB level.
    await customerRepository.remove(id);
  }
}

module.exports = new CustomerService();

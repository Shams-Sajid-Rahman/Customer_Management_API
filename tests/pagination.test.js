'use strict';

const {
  parsePaginationParams,
  buildPagedResult,
  SORTABLE_FIELDS,
} = require('../src/utils/pagination');

// Capture a thrown error so we can assert on its custom properties (statusCode,
// details) rather than only its message.
function capture(fn) {
  try {
    fn();
    return null;
  } catch (err) {
    return err;
  }
}

describe('parsePaginationParams', () => {
  test('applies sensible defaults when no params are provided', () => {
    const result = parsePaginationParams({});
    expect(result).toEqual({
      pageNumber: 1,
      pageSize: 20,
      sortBy: 'createdDate',
      sortDirection: 'desc',
      skip: 0,
      take: 20,
    });
  });

  test('parses valid params and derives skip/take', () => {
    const result = parsePaginationParams({
      pageNumber: '3',
      pageSize: '25',
      sortBy: 'email',
      sortDirection: 'asc',
    });
    expect(result.pageNumber).toBe(3);
    expect(result.pageSize).toBe(25);
    expect(result.sortBy).toBe('email');
    expect(result.sortDirection).toBe('asc');
    // skip = (page - 1) * size
    expect(result.skip).toBe(50);
    expect(result.take).toBe(25);
  });

  test('every whitelisted sort field is accepted', () => {
    for (const field of SORTABLE_FIELDS) {
      expect(parsePaginationParams({ sortBy: field }).sortBy).toBe(field);
    }
  });

  test.each([
    ['pageNumber below 1', { pageNumber: '0' }, 'pageNumber'],
    ['pageNumber not an integer', { pageNumber: '1.5' }, 'pageNumber'],
    ['pageNumber non-numeric', { pageNumber: 'abc' }, 'pageNumber'],
    ['pageSize above max', { pageSize: '101' }, 'pageSize'],
    ['pageSize below min', { pageSize: '0' }, 'pageSize'],
    ['pageSize with trailing junk', { pageSize: '10x' }, 'pageSize'],
    ['sortBy not in whitelist', { sortBy: 'password' }, 'sortBy'],
    ['sortDirection invalid', { sortDirection: 'up' }, 'sortDirection'],
  ])('throws 400 for %s (never silently defaults)', (_label, query, expectedField) => {
    const err = capture(() => parsePaginationParams(query));
    expect(err).not.toBeNull();
    expect(err.statusCode).toBe(400);
    expect(Array.isArray(err.details)).toBe(true);
    expect(err.details[0].field).toBe(expectedField);
  });
});

describe('buildPagedResult', () => {
  test('computes pagination metadata for a middle page', () => {
    const { items, pagination } = buildPagedResult([1, 2], 5, 1, 2);
    expect(items).toEqual([1, 2]);
    expect(pagination).toEqual({
      pageNumber: 1,
      pageSize: 2,
      totalCount: 5,
      totalPages: 3,
      hasPreviousPage: false,
      hasNextPage: true,
    });
  });

  test('last page reports hasNextPage=false and hasPreviousPage=true', () => {
    const { pagination } = buildPagedResult([5], 5, 3, 2);
    expect(pagination.totalPages).toBe(3);
    expect(pagination.hasPreviousPage).toBe(true);
    expect(pagination.hasNextPage).toBe(false);
  });

  test('guards against divide-by-zero when pageSize is 0', () => {
    const { pagination } = buildPagedResult([], 0, 1, 0);
    expect(pagination.totalPages).toBe(0);
    expect(pagination.hasNextPage).toBe(false);
  });

  test('empty result set yields zero pages', () => {
    const { pagination } = buildPagedResult([], 0, 1, 20);
    expect(pagination.totalCount).toBe(0);
    expect(pagination.totalPages).toBe(0);
  });
});

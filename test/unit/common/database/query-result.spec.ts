import { unwrapQueryRows } from '../../../../src/common/database';

describe('unwrapQueryRows', () => {
  it('returns rows from a TypeORM 1.1 UPDATE result tuple', () => {
    const rows = [{ id: 'session-id' }];

    expect(unwrapQueryRows([[...rows], 1])).toEqual(rows);
  });

  it('returns an empty list when an UPDATE matched no rows', () => {
    expect(unwrapQueryRows([[], 0])).toEqual([]);
  });

  it('preserves ordinary row arrays', () => {
    const rows = [{ id: 'enrollment-id' }, { id: 'another-id' }];

    expect(unwrapQueryRows(rows)).toEqual(rows);
  });
});

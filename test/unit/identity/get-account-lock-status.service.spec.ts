import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GetAccountLockStatusService } from '../../../src/modules/identity/services/get-account-lock-status.service';

describe('GetAccountLockStatusService', () => {
  const query = jest.fn();
  let service: GetAccountLockStatusService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new GetAccountLockStatusService({ query } as unknown as DataSource);
  });

  it('returns the latest active lock expiry as a UTC timestamp', async () => {
    query.mockResolvedValue([{ locked_until: new Date('2026-12-09T02:01:00.000Z') }]);

    await expect(service.execute('user-a', 'app-a')).resolves.toEqual({
      locked: true,
      lockedUntil: '2026-12-09T02:01:00.000Z',
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('LEFT JOIN LATERAL'),
      ['user-a', 'app-a'],
    );
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain('account.application_id = $2');
    expect(sql).toContain('account.deleted_at IS NULL');
    expect(sql).toContain('lockout.locked_until > clock_timestamp()');
    expect(sql).toContain('lockout.unlocked_at IS NULL');
    expect(sql).toContain('lockout.deleted_at IS NULL');
    expect(sql).toContain('ORDER BY lockout.locked_until DESC');
  });

  it('returns false and null when the account has no active lock', async () => {
    query.mockResolvedValue([{ locked_until: null }]);

    await expect(service.execute('user-a', 'app-a')).resolves.toEqual({
      locked: false,
      lockedUntil: null,
    });
  });

  it('uses the same not-found result for missing, deleted, or other-app accounts', async () => {
    query.mockResolvedValue([]);

    await expect(service.execute('user-a', 'app-b')).rejects.toThrow(NotFoundException);
    expect(query.mock.calls[0][0]).toContain('account.application_id = $2');
    expect(query.mock.calls[0][0]).toContain('account.deleted_at IS NULL');
  });
});

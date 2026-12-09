import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GetEmailVerificationStatusService } from '../../../src/modules/identity/services/get-email-verification-status.service';

describe('GetEmailVerificationStatusService', () => {
  const query = jest.fn();
  let service: GetEmailVerificationStatusService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new GetEmailVerificationStatusService({ query } as unknown as DataSource);
  });

  it('returns the verification timestamp for an active app-local email account', async () => {
    const verifiedAt = new Date('2026-12-09T02:00:00.000Z');
    query.mockResolvedValue([{ email: 'sam@example.test', email_verified_at: verifiedAt }]);

    await expect(service.execute('user-a', 'app-a')).resolves.toEqual({
      emailVerified: true,
      emailVerifiedAt: verifiedAt,
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('application_id = $2'),
      ['user-a', 'app-a'],
    );
    expect(query.mock.calls[0][0]).toContain('deleted_at IS NULL');
  });

  it('returns false and null for an unverified email account', async () => {
    query.mockResolvedValue([{ email: 'sam@example.test', email_verified_at: null }]);

    await expect(service.execute('user-a', 'app-a')).resolves.toEqual({
      emailVerified: false,
      emailVerifiedAt: null,
    });
  });

  it('returns false and null for an account without an email address', async () => {
    query.mockResolvedValue([{ email: null, email_verified_at: null }]);

    await expect(service.execute('user-a', 'app-a')).resolves.toEqual({
      emailVerified: false,
      emailVerifiedAt: null,
    });
  });

  it('does not mutate account data and returns the same status on repeated reads', async () => {
    const verifiedAt = new Date('2026-12-09T02:00:00.000Z');
    query.mockResolvedValue([{ email: 'sam@example.test', email_verified_at: verifiedAt }]);

    const firstRead = await service.execute('user-a', 'app-a');
    const secondRead = await service.execute('user-a', 'app-a');

    expect(secondRead).toEqual(firstRead);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls.every(([sql]) => String(sql).trimStart().startsWith('SELECT'))).toBe(true);
  });

  it('uses one not-found response for unknown, deleted, and other-app accounts', async () => {
    query.mockResolvedValue([]);

    await expect(service.execute('user-a', 'app-b')).rejects.toThrow(NotFoundException);
    expect(query.mock.calls[0][0]).toContain('application_id = $2');
    expect(query.mock.calls[0][0]).toContain('deleted_at IS NULL');
  });
});

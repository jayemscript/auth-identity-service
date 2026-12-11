import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GetAccountInfoService } from '../../../src/modules/identity/services/get-account-info.service';

describe('GetAccountInfoService', () => {
  const query = jest.fn();
  let service: GetAccountInfoService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new GetAccountInfoService({ query } as unknown as DataSource);
  });

  it('returns verified email account fields and ISO timestamps from one app-scoped query', async () => {
    query.mockResolvedValue([{
      user_id: 'user-a',
      name: 'Sam Example',
      username: 'sam',
      email: 'sam@example.com',
      login_phone_number: null,
      login_method: 'email',
      email_verified_at: new Date('2026-12-10T09:30:00.000Z'),
      login_phone_verified_at: null,
      status: 'active',
      created_at: new Date('2026-12-10T09:00:00.000Z'),
    }]);

    await expect(service.execute('user-a', 'app-a')).resolves.toEqual({
      userId: 'user-a',
      name: 'Sam Example',
      username: 'sam',
      email: 'sam@example.com',
      loginPhoneNumber: null,
      loginMethod: 'email',
      emailVerified: true,
      emailVerifiedAt: '2026-12-10T09:30:00.000Z',
      loginPhoneVerified: false,
      loginPhoneVerifiedAt: null,
      status: 'active',
      createdAt: '2026-12-10T09:00:00.000Z',
    });

    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.any(String), ['user-a', 'app-a']);
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain('account.application_id = $2');
    expect(sql).toContain('account.deleted_at IS NULL');
    expect(sql).toContain('JOIN identity.user_configs');
    expect(sql).not.toMatch(/password_hash|refresh_token|access_token|mfa|api_key/i);
  });

  it('returns false and null for an unverified email account', async () => {
    query.mockResolvedValue([{
      user_id: 'user-b',
      name: 'Unverified Example',
      username: null,
      email: 'unverified@example.com',
      login_phone_number: null,
      login_method: 'email',
      email_verified_at: null,
      login_phone_verified_at: null,
      status: 'active',
      created_at: '2026-12-10T09:00:00.000Z',
    }]);

    const result = await service.execute('user-b', 'app-a');
    expect(result.emailVerified).toBe(false);
    expect(result.emailVerifiedAt).toBeNull();
    expect(result.username).toBeNull();
  });

  it('returns a verified phone-only account and null for absent email fields', async () => {
    query.mockResolvedValue([{
      user_id: 'user-c',
      name: 'Phone Example',
      username: null,
      email: null,
      login_phone_number: '+6591234567',
      login_method: 'phone',
      email_verified_at: null,
      login_phone_verified_at: '2026-12-10T08:00:00.000Z',
      status: 'active',
      created_at: '2026-12-10T07:00:00.000Z',
    }]);

    await expect(service.execute('user-c', 'app-a')).resolves.toMatchObject({
      userId: 'user-c',
      email: null,
      emailVerified: false,
      emailVerifiedAt: null,
      loginPhoneNumber: '+6591234567',
      loginMethod: 'phone',
      loginPhoneVerified: true,
      loginPhoneVerifiedAt: '2026-12-10T08:00:00.000Z',
      username: null,
    });
  });

  it('returns the same not-found result for unknown, deleted, and other-app accounts', async () => {
    query.mockResolvedValue([]);

    for (const [userId, applicationId] of [
      ['unknown-user', 'app-a'],
      ['deleted-user', 'app-a'],
      ['account-in-another-app', 'app-b'],
    ]) {
      await expect(service.execute(userId, applicationId)).rejects.toThrow(
        new NotFoundException('No active account was found in this app.'),
      );
    }

    expect(query).toHaveBeenCalledTimes(3);
    for (const [sql] of query.mock.calls) {
      expect(String(sql)).toContain('account.application_id = $2');
      expect(String(sql)).toContain('account.deleted_at IS NULL');
    }
  });
});

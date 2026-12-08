import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
jest.mock('../../../src/auth/password-hashing', () => ({
  hashPassword: jest.fn().mockResolvedValue('hashed-phone-password'),
}));
import { hashPassword } from '../../../src/auth/password-hashing';
import { ChallengeCryptographyService } from '../../../src/modules/challenges/services/challenge-cryptography.service';
import { CompletePhoneRegistrationService } from '../../../src/modules/identity/services/complete-phone-registration.service';
import { IssuePhoneRegistrationService } from '../../../src/modules/identity/services/issue-phone-registration.service';

describe('phone registration services', () => {
  const secret = 'unit-test-challenge-secret-at-least-32-characters';
  const crypto = new ChallengeCryptographyService({
    get: jest.fn(() => secret),
  } as never);
  const appId = 'app-id';

  beforeEach(() => {
    jest.clearAllMocks();
    (hashPassword as jest.Mock).mockResolvedValue('hashed-phone-password');
  });

  it('issues a five-minute OTP bound to the app and normalized phone', async () => {
    const query = jest.fn(async (sql: string) =>
      sql.includes('apps.applications') ? [{ id: appId }] : [],
    );
    const rateLimits = { consume: jest.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 60 }) };
    const service = new IssuePhoneRegistrationService(
      { query } as unknown as DataSource,
      crypto,
      rateLimits as never,
      { checkIp: jest.fn() } as never,
    );

    const result = await service.execute({ applicationId: appId, phoneNumber: ' +6591234567 ' });
    const insert = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO auth.phone_registration_challenges'));

    expect(result).toMatchObject({
      challengeId: expect.stringMatching(/^otp_[0-9a-f-]{36}$/i),
      proof: expect.stringMatching(/^\d{6}$/),
      recipientPhone: '+6591234567',
    });
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(insert?.[1]).toEqual([
      result.challengeId,
      appId,
      '+6591234567',
      crypto.digest(result.proof),
      expect.any(Date),
    ]);
    expect(rateLimits.consume).toHaveBeenCalledTimes(1);
  });

  it('creates an account only after atomically consuming the matching code', async () => {
    const code = '123456';
    const txQuery = jest.fn(async (sql: string) => {
      if (sql.includes('FROM apps.applications')) return [{ id: appId }];
      if (sql.includes('FROM auth.phone_registration_challenges')) return [{
        challenge_id: 'otp_12345678-1234-1234-1234-123456789012',
        phone_number: '+6591234567',
        code_digest: crypto.digest(code),
        expires_at: new Date(Date.now() + 60_000),
        max_attempts: 5,
        attempt_count: 0,
        consumed_at: null,
      }];
      return [];
    });
    const tx = { query: txQuery };
    const dataSource = {
      manager: { query: jest.fn() },
      transaction: jest.fn((callback: (manager: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { execute: jest.fn() };
    const event = { execute: jest.fn() };
    const service = new CompletePhoneRegistrationService(
      dataSource as unknown as DataSource,
      crypto,
      { checkIp: jest.fn() } as never,
      audit as never,
      event as never,
    );

    const result = await service.execute({
      applicationId: appId,
      challengeId: 'otp_12345678-1234-1234-1234-123456789012',
      code,
      name: 'Alex Rivera',
      password: 'long-password',
      username: 'alex.rivera',
    });

    expect(result.userId).toEqual(expect.any(String));
    expect(txQuery).toHaveBeenCalledWith(
      expect.stringContaining('SET consumed_at = now(), code_digest ='),
      ['otp_12345678-1234-1234-1234-123456789012'],
    );
    expect(txQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO identity.users'),
      [expect.any(String), appId, 'Alex Rivera', 'alex.rivera', '+6591234567'],
    );
    expect(hashPassword).toHaveBeenCalledWith('long-password');
    expect(audit.execute).toHaveBeenCalledWith(tx, expect.objectContaining({
      applicationId: appId,
      targetUserId: result.userId,
      action: 'user.created',
    }));
    expect(event.execute).toHaveBeenCalledWith(tx, expect.objectContaining({
      applicationId: appId,
      aggregateId: result.userId,
      eventType: 'user.created',
    }));
  });

  it('rejects a wrong code without inserting a user', async () => {
    const txQuery = jest.fn(async (sql: string) => {
      if (sql.includes('FROM apps.applications')) return [{ id: appId }];
      if (sql.includes('FROM auth.phone_registration_challenges')) return [{
        challenge_id: 'otp_12345678-1234-1234-1234-123456789012',
        phone_number: '+6591234567',
        code_digest: crypto.digest('654321'),
        expires_at: new Date(Date.now() + 60_000),
        max_attempts: 5,
        attempt_count: 0,
        consumed_at: null,
      }];
      return [];
    });
    const tx = { query: txQuery };
    const service = new CompletePhoneRegistrationService(
      {
        manager: { query: jest.fn() },
        transaction: jest.fn((callback: (manager: typeof tx) => unknown) => callback(tx)),
      } as unknown as DataSource,
      crypto,
      { checkIp: jest.fn() } as never,
      { execute: jest.fn() } as never,
      { execute: jest.fn() } as never,
    );

    await expect(service.execute({
      applicationId: appId,
      challengeId: 'otp_12345678-1234-1234-1234-123456789012',
      code: '123456',
      name: 'Alex Rivera',
      password: 'long-password',
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(txQuery).toHaveBeenCalledWith(
      expect.stringContaining('SET attempt_count = $2'),
      ['otp_12345678-1234-1234-1234-123456789012', 1, false],
    );
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO identity.users'))).toBe(false);
    expect(hashPassword).not.toHaveBeenCalled();
  });
});

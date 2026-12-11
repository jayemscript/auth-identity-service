import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { DeviceVerificationController } from '../../../src/modules/auth/controllers/device-verification.controller';
import { SessionFinalizerService } from '../../../src/modules/auth/services/session-finalizer.service';
import { MfaAuthController } from '../../../src/modules/mfa/mfa-auth.controller';

jest.mock('../../../src/common/security/sign-access-token', () => ({
  signAccessToken: jest.fn().mockResolvedValue('access-token'),
}));

type PendingSignIn = {
  id: string;
  token_digest: Buffer;
  user_id: string;
  credential_version: string;
  primary_method: string;
  identifier_hash: Buffer | null;
  device_hash: Buffer | null;
  mark_device_verified: boolean;
  attempt_count: number;
  expires_at: Date;
  consumed_at: Date | null;
};

function createResponse() {
  const response = {
    statusCode: 200,
    setHeader: jest.fn(),
    status: jest.fn(),
    json: jest.fn((body: unknown) => body),
  };
  response.status.mockImplementation((statusCode: number) => {
    response.statusCode = statusCode;
    return response;
  });
  return response;
}

function createHarness() {
  process.env.LOGIN_SUBJECT_HMAC_SECRET = 'unit-test-login-secret';
  process.env.JWT_SECRET = 'unit-test-jwt-secret';

  const credential = {
    appId: 'app-a',
    appSlug: 'merchant',
    userId: 'user-a',
    credentialVersion: '7',
    loginContact: { method: 'email' as const, value: 'sam@example.test' },
    identifierHash: 'a'.repeat(64),
    ipAddress: '192.0.2.10',
  };
  const user = {
    id: 'user-a',
    name: 'Sam Example',
    email: 'sam@example.test',
    login_method: 'email',
    login_phone_number: null,
    login_phone_verified_at: null,
    credential_version: '7',
    email_verified_at: new Date('2026-12-10T09:00:00.000Z'),
    status: 'active',
    is_banned: false,
    ban_expires_at: null,
  };
  const knownDevices = new Set<string>();
  const verifiedCredentialVersions = new Map<string, string>();
  let pending: PendingSignIn | undefined;
  let pendingSequence = 0;
  const sessionInserts: unknown[][] = [];
  const deviceDigest = (deviceId: string) => createHash('sha256').update(deviceId).digest('hex');
  const devices = {
    deviceDigest: jest.fn(({ deviceId }: { deviceId: string }) => deviceDigest(deviceId)),
    isVerified: jest.fn(async (_tx: unknown, input: { deviceId: string; credentialVersion: string }) => {
      return verifiedCredentialVersions.get(deviceDigest(input.deviceId)) === input.credentialVersion;
    }),
    recognize: jest.fn(async (_tx: unknown, input: { deviceId: string }) => {
      knownDevices.add(deviceDigest(input.deviceId));
      return { deviceId: 'device-row', isNew: false };
    }),
    markVerified: jest.fn(async (_tx: unknown, input: { deviceId: string; credentialVersion: string }) => {
      verifiedCredentialVersions.set(deviceDigest(input.deviceId), input.credentialVersion);
    }),
  };

  const tx = {
    query: jest.fn(async (sql: string, parameters: unknown[] = []) => {
      if (sql.includes('apps.applications')) return [{ id: 'app-a' }];
      if (sql.includes('identity.users')) return [user];
      if (sql.includes('SELECT method, encrypted_secret, last_accepted_step')) {
        return [{ method: 'totp', encrypted_secret: Buffer.from('encrypted-secret'), last_accepted_step: null }];
      }
      if (sql.includes('SELECT method FROM auth.mfa_factors')) return [{ method: 'totp' }];
      if (sql.includes('SELECT count(*)::int AS count FROM auth.mfa_backup_codes')) return [{ count: 0 }];
      if (sql.includes('INSERT INTO auth.mfa_pending_signins')) {
        pendingSequence += 1;
        pending = {
          id: `pending-${pendingSequence}`,
          token_digest: Buffer.from(parameters[0] as Buffer),
          user_id: String(parameters[2]),
          credential_version: String(parameters[3]),
          primary_method: String(parameters[4]),
          identifier_hash: parameters[5] ? Buffer.from(parameters[5] as Buffer) : null,
          device_hash: parameters[6] ? Buffer.from(parameters[6] as Buffer) : null,
          mark_device_verified: Boolean(parameters[7]),
          attempt_count: 0,
          expires_at: new Date(Date.now() + 5 * 60_000),
          consumed_at: null,
        };
        return [];
      }
      if (sql.includes('SELECT id, credential_version, primary_method')) return pending ? [pending] : [];
      if (sql.includes('UPDATE auth.mfa_factors SET last_accepted_step')) return [];
      if (sql.includes('UPDATE auth.mfa_pending_signins SET consumed_at')) {
        if (pending) pending.consumed_at = new Date();
        return [];
      }
      if (sql.includes('INSERT INTO auth.sessions')) {
        sessionInserts.push(parameters);
        return [];
      }
      if (sql.includes('count(*)::int AS count FROM auth.sessions')) return [{ count: 0 }];
      return [];
    }),
  };
  const dataSource = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('SELECT p.user_id')) {
        return pending
          ? [{ user_id: pending.user_id, credential_version: pending.credential_version, identifier_hash: pending.identifier_hash }]
          : [];
      }
      return [];
    }),
    transaction: jest.fn((operation: (manager: typeof tx) => unknown) => operation(tx)),
  };
  const loginAttempts = {
    lockSubject: jest.fn(),
    isLocked: jest.fn().mockResolvedValue(false),
    recordSuccess: jest.fn(),
  };
  const mfaCryptography = {
    digest: jest.fn((value: string, purpose: string) => Buffer.from(`${purpose}:${value}`)),
    generatePendingToken: jest.fn(() => `pending-token-${pendingSequence + 1}`),
    decryptSecret: jest.fn(() => Buffer.from('totp-secret')),
    matchingTotpStep: jest.fn().mockResolvedValue(100),
  };
  const finalizer = new SessionFinalizerService(
    { signAsync: jest.fn().mockResolvedValue('refresh-token') } as never,
    dataSource as never,
    { checkIp: jest.fn() } as never,
    loginAttempts as never,
    devices as never,
    { execute: jest.fn() } as never,
    { execute: jest.fn() } as never,
    mfaCryptography as never,
    { consume: jest.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 60 }) } as never,
    { verifySignInCode: jest.fn() } as never,
    { consumeSignInCeremony: jest.fn() } as never,
  );
  const challengeIssue = { execute: jest.fn().mockResolvedValue({
    challengeId: 'device-challenge',
    method: 'otp',
    expiresAt: '2026-12-10T09:05:00.000Z',
    proof: '123456',
    recipientEmail: 'sam@example.test',
  }) };
  const deviceController = new DeviceVerificationController(
    { execute: jest.fn().mockResolvedValue(credential) } as never,
    finalizer,
    challengeIssue as never,
    { execute: jest.fn().mockResolvedValue({ actionToken: 'device-action-token' }) } as never,
    { execute: jest.fn(() => ({
      appId: 'app-a',
      userId: 'user-a',
      credentialVersion: '7',
      recipientEmail: 'sam@example.test',
    })) } as never,
    { run: jest.fn((_appId: string, _purpose: string, operation: () => unknown) => operation()) } as never,
  );
  const mfaController = new MfaAuthController(
    finalizer,
    { verifySignInAssertion: jest.fn() } as never,
  );
  const request = {
    applicationCredential: { appId: 'app-a' },
    header: jest.fn(() => 'merchant'),
    ip: '192.0.2.10',
  } as never;

  return {
    credential,
    dataSource,
    deviceController,
    devices,
    knownDevices,
    mfaController,
    request,
    sessionInserts,
    challengeIssue,
    finalizer,
    tx,
    user,
    verifiedCredentialVersions,
  };
}

async function getDeviceBoundMfaContinuation(
  harness: ReturnType<typeof createHarness>,
  deviceId: string,
) {
  const startResponse = createResponse();
  const startResult = await harness.deviceController.start({
    identifier: 'sam@example.test',
    password: 'correct-password',
    deviceId,
  }, harness.request, startResponse as never);
  expect(startResponse.statusCode).toBe(202);
  expect(startResult).toMatchObject({ data: { challengeId: 'device-challenge' } });
  expect(harness.devices.recognize).not.toHaveBeenCalled();
  expect(harness.devices.markVerified).not.toHaveBeenCalled();
  expect(harness.knownDevices.size).toBe(0);
  expect(harness.sessionInserts).toHaveLength(0);

  await harness.deviceController.verify(
    'device-challenge',
    { proof: '123456', deviceId },
    harness.request,
    createResponse() as never,
  );
  const completionResponse = createResponse();
  const completionResult = await harness.deviceController.complete(
    'device-challenge',
    { actionToken: 'device-action-token', deviceId },
    harness.request,
    completionResponse as never,
  );
  expect(completionResponse.statusCode).toBe(202);
  expect(completionResult).toMatchObject({
    data: { code: 'MFA_REQUIRED', pendingToken: 'pending-token-1', methods: ['totp'] },
  });
  expect(pendingDeviceHash(harness)).toEqual(Buffer.from(harness.devices.deviceDigest.mock.results[0]?.value ?? '', 'hex'));
  expect(harness.sessionInserts).toHaveLength(0);

  return 'pending-token-1';
}

function pendingDeviceHash(harness: ReturnType<typeof createHarness>) {
  const insert = harness.tx.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO auth.mfa_pending_signins'));
  return insert?.[1][6] as Buffer | undefined;
}

describe('trusted device persistence through MFA sign-in', () => {
  const deviceId = 'device_identifier_123456789012345';

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('trusts the verified device after MFA and skips email verification next time', async () => {
    const harness = createHarness();
    const pendingToken = await getDeviceBoundMfaContinuation(harness, deviceId);

    const mfaResponse = createResponse();
    await harness.mfaController.completeTotp(
      { pendingToken, code: '123456', deviceId },
      harness.request,
      mfaResponse as never,
    );

    expect(mfaResponse.statusCode).toBe(201);
    expect(harness.devices.recognize).toHaveBeenCalledWith(harness.tx, expect.objectContaining({
      applicationId: 'app-a',
      userId: 'user-a',
      deviceId,
    }));
    expect(harness.devices.markVerified).toHaveBeenCalledWith(harness.tx, expect.objectContaining({
      applicationId: 'app-a',
      userId: 'user-a',
      deviceId,
      credentialVersion: '7',
    }));
    expect(harness.knownDevices.size).toBe(1);
    expect(harness.verifiedCredentialVersions.get(harness.devices.deviceDigest.mock.results[0].value)).toBe('7');
    expect(harness.sessionInserts).toHaveLength(1);

    const nextResponse = createResponse();
    const nextSignIn = await harness.deviceController.start({
      identifier: 'sam@example.test',
      password: 'correct-password',
      deviceId,
    }, harness.request, nextResponse as never);

    expect(nextResponse.statusCode).toBe(202);
    expect(nextSignIn).toMatchObject({ data: { code: 'MFA_REQUIRED', methods: ['totp'] } });
    expect(harness.challengeIssue.execute).toHaveBeenCalledTimes(1);
    expect(harness.devices.isVerified).toHaveBeenCalledWith(harness.tx, expect.objectContaining({
      deviceId,
      credentialVersion: '7',
    }));
  });

  it.each([
    ['missing', undefined],
    ['mismatched', 'another_device_identifier_123456789'],
  ] as const)('does not trust a bound device when MFA uses a %s device ID', async (_label, completionDeviceId) => {
    const harness = createHarness();
    const pendingToken = await getDeviceBoundMfaContinuation(harness, deviceId);

    await expect(harness.mfaController.completeTotp(
      { pendingToken, code: '123456', deviceId: completionDeviceId },
      harness.request,
      createResponse() as never,
    )).rejects.toBeInstanceOf(BadRequestException);

    expect(harness.devices.markVerified).not.toHaveBeenCalled();
    expect(harness.knownDevices.size).toBe(0);
    expect(harness.verifiedCredentialVersions.size).toBe(0);
    expect(harness.sessionInserts).toHaveLength(0);
  });

  it('does not trust a device supplied for a continuation that was not device-bound', async () => {
    const harness = createHarness();
    const initialSignIn = await harness.finalizer.execute({
      appId: 'app-a',
      appSlug: 'merchant',
      userId: 'user-a',
      credentialVersion: '7',
      expectedLoginContact: { method: 'email', value: 'sam@example.test' },
      identifierHash: 'a'.repeat(64),
      recordPasswordSuccess: true,
    });
    expect(initialSignIn).toMatchObject({ kind: 'mfa-required', pendingToken: 'pending-token-1' });

    const response = createResponse();
    await harness.mfaController.completeTotp(
      { pendingToken: 'pending-token-1', code: '123456', deviceId },
      harness.request,
      response as never,
    );

    expect(response.statusCode).toBe(201);
    expect(harness.devices.recognize).not.toHaveBeenCalled();
    expect(harness.devices.markVerified).not.toHaveBeenCalled();
    expect(harness.knownDevices.size).toBe(0);
    expect(harness.verifiedCredentialVersions.size).toBe(0);
  });
});

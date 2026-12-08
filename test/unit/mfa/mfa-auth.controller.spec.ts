import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { validate } from 'class-validator';

jest.mock('../../../src/modules/auth/services/session-finalizer.service', () => ({
  SessionFinalizerService: class SessionFinalizerService {},
}));
jest.mock('../../../src/modules/mfa/mfa-passkey.service', () => ({
  MfaPasskeyService: class MfaPasskeyService {},
}));

import { MfaAuthController } from '../../../src/modules/mfa/mfa-auth.controller';
import {
  MfaBackupCodeCompleteRequestDto,
  MfaPasskeyCompleteRequestDto,
  MfaSmsCompleteRequestDto,
  MfaTotpCompleteRequestDto,
} from '../../../src/modules/mfa/mfa.dto';

describe('MfaAuthController completion routes', () => {
  const sessions = { executeMfa: jest.fn() };
  const passkeys = { verifySignInAssertion: jest.fn() };
  const controller = new MfaAuthController(sessions as never, passkeys as never);
  const request = {
    applicationCredential: { appId: 'app-id' },
    header: jest.fn(() => 'merchant'),
    ip: '127.0.0.1',
  } as never;
  const response = {
    setHeader: jest.fn(),
    status: jest.fn(() => ({ json: jest.fn((body) => body) })),
  } as never;

  beforeEach(() => {
    jest.clearAllMocks();
    sessions.executeMfa.mockResolvedValue({ userName: 'Sam', sessionId: 'session-id' });
    passkeys.verifySignInAssertion.mockResolvedValue({ verified: true, credentialId: 'credential-id', newCounter: 1 });
  });

  it.each([
    ['completeTotp', 'complete/totp'],
    ['completeSms', 'complete/sms'],
    ['completePasskey', 'complete/passkey'],
    ['completeBackupCode', 'complete/backup-code'],
  ] as const)('registers POST %s at %s with HTTP 201', (handler, path) => {
    const descriptor = Object.getOwnPropertyDescriptor(MfaAuthController.prototype, handler)!;

    expect(Reflect.getMetadata(PATH_METADATA, descriptor.value)).toBe(path);
    expect(Reflect.getMetadata(METHOD_METADATA, descriptor.value)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, descriptor.value)).toBe(201);
  });

  it('does not register the removed shared completion route', () => {
    const helper = Object.getOwnPropertyDescriptor(MfaAuthController.prototype, 'complete')!;

    expect(Reflect.getMetadata(PATH_METADATA, helper.value)).toBeUndefined();
  });

  it.each([
    [MfaTotpCompleteRequestDto, { pendingToken: 'p'.repeat(32), code: '123456' }],
    [MfaSmsCompleteRequestDto, { pendingToken: 'p'.repeat(32), challengeId: '94f38084-58be-4956-bf88-57bf4504f17c', code: '123456' }],
    [MfaPasskeyCompleteRequestDto, { pendingToken: 'p'.repeat(32), ceremonyId: '94f38084-58be-4956-bf88-57bf4504f17c', assertion: { id: 'credential' } }],
    [MfaBackupCodeCompleteRequestDto, { pendingToken: 'p'.repeat(32), code: 'backup-code' }],
  ] as const)('rejects the old method field for %p', async (Dto, body) => {
    const dto = Object.assign(new Dto(), body, { method: 'totp' });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });

    expect(errors.some((error) => error.property === 'method')).toBe(true);
  });

  it.each([
    [MfaTotpCompleteRequestDto, ['pendingToken', 'code']],
    [MfaSmsCompleteRequestDto, ['pendingToken', 'challengeId', 'code']],
    [MfaPasskeyCompleteRequestDto, ['pendingToken', 'ceremonyId', 'assertion']],
    [MfaBackupCodeCompleteRequestDto, ['pendingToken', 'code']],
  ] as const)('requires every route-specific field for %p', async (Dto, fields) => {
    const errors = await validate(new Dto());

    expect(fields.every((field) => errors.some((error) => error.property === field))).toBe(true);
  });

  it.each([
    ['completeTotp', { pendingToken: 'p'.repeat(32), code: '123456' }, 'totp'],
    ['completeSms', { pendingToken: 'p'.repeat(32), challengeId: '94f38084-58be-4956-bf88-57bf4504f17c', code: '123456' }, 'sms'],
    ['completeBackupCode', { pendingToken: 'p'.repeat(32), code: 'unused-backup-code' }, 'backup-code'],
  ] as const)('dispatches %s to the selected method', async (handler, body, method) => {
    await (controller[handler] as (body: unknown, request: unknown, response: unknown) => Promise<unknown>)(body, request, response);

    expect(sessions.executeMfa).toHaveBeenCalledWith(expect.objectContaining({
      appId: 'app-id',
      appSlug: 'merchant',
      method,
      pendingToken: body.pendingToken,
    }));
  });

  it('verifies passkey assertions and dispatches the result to shared session finalization', async () => {
    const body = {
      pendingToken: 'p'.repeat(32),
      ceremonyId: '94f38084-58be-4956-bf88-57bf4504f17c',
      assertion: { id: 'credential' },
    };

    await controller.completePasskey(body, request, response);

    expect(passkeys.verifySignInAssertion).toHaveBeenCalledWith(expect.objectContaining({
      applicationId: 'app-id',
      appSlug: 'merchant',
      pendingToken: body.pendingToken,
      ceremonyId: body.ceremonyId,
      assertion: body.assertion,
    }));
    expect(sessions.executeMfa).toHaveBeenCalledWith(expect.objectContaining({
      method: 'passkey',
      passkey: expect.objectContaining({ ceremonyId: body.ceremonyId, verified: true }),
      verificationRateLimited: false,
    }));
  });
});

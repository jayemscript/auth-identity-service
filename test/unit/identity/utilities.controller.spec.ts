import { BadRequestException, ParseUUIDPipe, UnauthorizedException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { APP_CREDENTIAL_ONLY } from '../../../src/common/security/app-credential-only.decorator';
import { ApiKeyGuard } from '../../../src/modules/auth/guards/api-key.guard';
import { UtilitiesController } from '../../../src/modules/identity/controllers/utilities.controller';

describe('UtilitiesController', () => {
  it('requires an app credential and returns a no-store success envelope', async () => {
    const execute = jest.fn().mockResolvedValue({
      emailVerified: false,
      emailVerifiedAt: null,
    });
    const controller = new UtilitiesController({ execute } as never, { execute: jest.fn() } as never, { execute: jest.fn() } as never);
    const response = { setHeader: jest.fn() };

    await expect(controller.emailVerificationStatus(
      '00000000-0000-4000-8000-000000000001',
      { applicationCredential: { appId: 'app-a' } } as never,
      response as never,
    )).resolves.toEqual({
      message: 'Email verification status returned.',
      data: { emailVerified: false, emailVerifiedAt: null },
    });

    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(execute).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', 'app-a');
    expect(Reflect.getMetadata(APP_CREDENTIAL_ONLY, UtilitiesController)).toBe(true);
    expect(Reflect.getMetadata(GUARDS_METADATA, UtilitiesController)).toEqual([ApiKeyGuard]);
  });

  it('rejects a request without the app identity installed by the credential guard', async () => {
    const controller = new UtilitiesController({ execute: jest.fn() } as never, { execute: jest.fn() } as never, { execute: jest.fn() } as never);
    const response = { setHeader: jest.fn() };

    await expect(controller.emailVerificationStatus(
      '00000000-0000-4000-8000-000000000001',
      {} as never,
      response as never,
    )).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a malformed user ID as a bad request', async () => {
    const userIdPipe = new ParseUUIDPipe();

    await expect(userIdPipe.transform('not-a-uuid', {
      type: 'param',
      metatype: String,
      data: 'userId',
    })).rejects.toThrow(BadRequestException);
  });

  it('returns lock status without caching and uses the credential guard app ID', async () => {
    const execute = jest.fn().mockResolvedValue({
      locked: true,
      lockedUntil: '2026-12-09T02:01:00.000Z',
    });
    const controller = new UtilitiesController({ execute: jest.fn() } as never, { execute } as never, { execute: jest.fn() } as never);
    const response = { setHeader: jest.fn() };

    await expect(controller.accountLockStatus(
      '00000000-0000-4000-8000-000000000001',
      { applicationCredential: { appId: 'app-a' } } as never,
      response as never,
    )).resolves.toEqual({
      message: 'Account lock status returned.',
      data: { locked: true, lockedUntil: '2026-12-09T02:01:00.000Z' },
    });

    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(execute).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001', 'app-a');
  });

  it('returns account information without caching and scopes the lookup to the credential app', async () => {
    const accountInfo = {
      userId: '00000000-0000-4000-8000-000000000001',
      name: 'Sam Example',
      username: null,
      email: 'sam@example.com',
      loginPhoneNumber: null,
      loginMethod: 'email',
      emailVerified: true,
      emailVerifiedAt: '2026-12-10T09:30:00.000Z',
      loginPhoneVerified: false,
      loginPhoneVerifiedAt: null,
      status: 'active',
      createdAt: '2026-12-10T09:00:00.000Z',
    };
    const execute = jest.fn().mockResolvedValue(accountInfo);
    const controller = new UtilitiesController(
      { execute: jest.fn() } as never,
      { execute: jest.fn() } as never,
      { execute } as never,
    );
    const response = { setHeader: jest.fn() };

    await expect(controller.accountInfo(
      accountInfo.userId,
      { applicationCredential: { appId: 'app-a' } } as never,
      response as never,
    )).resolves.toEqual({
      message: 'Account information returned.',
      data: accountInfo,
    });

    expect(response.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(execute).toHaveBeenCalledWith(accountInfo.userId, 'app-a');
  });
});

import { ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
jest.mock('../../../common/security/verify-access-token', () => ({
  verifyAccessToken: jest.fn(),
}));
import { verifyAccessToken } from '../../../common/security/verify-access-token';
import { VerifyTokenService } from './verify-token.service';

describe('VerifyTokenService', () => {
  const query = jest.fn();
  let service: VerifyTokenService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new VerifyTokenService(
      {} as JwtService,
      { query } as unknown as DataSource,
    );
  });

  it('returns inactive without a database lookup for a token of the wrong type', async () => {
    (verifyAccessToken as jest.Mock).mockResolvedValue({
      typ: 'refresh',
      aud: 'shop',
    });
    await expect(
      service.execute({ token: 'jwt', tokenType: 'access', appSlug: 'shop' }),
    ).resolves.toEqual({ active: false });
    expect(query).not.toHaveBeenCalled();
  });

  it('requires a verified user and a session owned by the requested app', async () => {
    (verifyAccessToken as jest.Mock).mockResolvedValue({
      sub: 'user-1',
      sid: 'session-1',
      aud: 'shop',
      typ: 'refresh',
      generation: 4,
      exp: 1_800_000_000,
    });
    query.mockResolvedValueOnce([{
      app_slug: 'shop',
      app_status: 'active',
      user_status: 'active',
      is_banned: false,
      ban_expires_at: null,
      login_contact_verified: true,
      refresh_generation: 4,
      revoked_at: null,
      idle_expires_at: new Date(Date.now() + 60_000),
      hard_expires_at: new Date(Date.now() + 120_000),
    }]);

    await expect(
      service.execute({
        token: 'eyJhbGciOiJIUzI1NiJ9.e30.sig',
        tokenType: 'refresh',
        appSlug: 'shop',
      }),
    ).resolves.toMatchObject({ active: true, userId: 'user-1' });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('u.application_id = s.application_id'),
      ['session-1', 'user-1'],
    );
  });

  it('returns inactive for an unverified local account', async () => {
    (verifyAccessToken as jest.Mock).mockResolvedValue({
      sub: 'user-1',
      sid: 'session-1',
      aud: 'shop',
      typ: 'access',
    });
    query.mockResolvedValueOnce([{
      app_slug: 'shop',
      app_status: 'active',
      user_status: 'active',
      is_banned: false,
      login_contact_verified: false,
      refresh_generation: 0,
      revoked_at: null,
      idle_expires_at: new Date(Date.now() + 60_000),
      hard_expires_at: new Date(Date.now() + 120_000),
    }]);
    await expect(
      service.execute({
        token: 'eyJhbGciOiJIUzI1NiJ9.e30.sig',
        tokenType: 'access',
        appSlug: 'shop',
      }),
    ).resolves.toEqual({ active: false });
  });

  it('returns 503 when live session state cannot be checked', async () => {
    (verifyAccessToken as jest.Mock).mockResolvedValue({
      sub: 'user-1',
      sid: 'session-1',
      aud: 'shop',
      typ: 'access',
    });
    query.mockRejectedValue(new Error('database offline'));
    await expect(
      service.execute({
        token: 'eyJhbGciOiJIUzI1NiJ9.e30.sig',
        tokenType: 'access',
        appSlug: 'shop',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

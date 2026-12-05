import { ServiceUnavailableException } from '@nestjs/common';
import { ChallengeCryptographyService } from '../../../src/modules/challenges/services/challenge-cryptography.service';

describe('ChallengeCryptographyService', () => {
  const service = new ChallengeCryptographyService({
    get: () => 'test-challenge-secret-which-is-long-enough',
  } as never);

  it('creates a keyed digest without storing or returning proof material', () => {
    expect(service.digest('001234')).toBe(service.digest('001234'));
    expect(service.digest('001234')).not.toBe(service.digest('001235'));
    expect(service.digest('001234')).toMatch(/^[a-f0-9]{64}$/);
  });

  it('creates six-digit OTPs and opaque token and action values', () => {
    expect(service.newProof('otp')).toMatch(/^\d{6}$/);
    expect(service.newProof('token')).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(service.newActionToken()).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(service.newChallengeId('otp')).toMatch(/^otp_[0-9a-f-]{36}$/i);
    expect(service.newChallengeId('token')).toMatch(/^token_[0-9a-f-]{36}$/i);
  });

  it('fails closed when the sole challenge secret is absent, short, or a placeholder', () => {
    for (const secret of [undefined, 'too-short', 'replace_with_random_secret_at_least_32_chars']) {
      const disabled = new ChallengeCryptographyService({ get: () => secret } as never);
      expect(() => disabled.digest('proof')).toThrow(ServiceUnavailableException);
    }
  });
});

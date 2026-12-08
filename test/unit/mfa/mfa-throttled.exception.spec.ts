import { MfaThrottledException, setMfaRetryAfterHeader } from '../../../src/modules/mfa/mfa-throttled.exception';

describe('MFA rate-limit response headers', () => {
  it('sets Retry-After to the cooldown seconds', () => {
    const response = { setHeader: jest.fn() };

    setMfaRetryAfterHeader(new MfaThrottledException(23), response as never);

    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '23');
  });

  it('does not alter headers for unrelated failures', () => {
    const response = { setHeader: jest.fn() };

    setMfaRetryAfterHeader(new Error('other failure'), response as never);

    expect(response.setHeader).not.toHaveBeenCalled();
  });
});

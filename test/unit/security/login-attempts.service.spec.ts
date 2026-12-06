import {
  LOGIN_FAILURE_THRESHOLD,
  LOGIN_FAILURE_WINDOW_MINUTES,
  LoginAttemptsService,
  lockoutDurationMinutes,
} from '../../../src/modules/security/services/login-attempts.service';

describe('LoginAttemptsService lockout rules', () => {
  it('uses ten failures in fifteen minutes and escalates lock duration', () => {
    expect(LOGIN_FAILURE_THRESHOLD).toBe(10);
    expect(LOGIN_FAILURE_WINDOW_MINUTES).toBe(15);
    expect([0, 1, 2, 10].map(lockoutDurationMinutes)).toEqual([1, 2, 5, 5]);
  });

  it.each([
    [0, 1],
    [1, 2],
    [2, 5],
  ])('records an account lock for %i prior locks with a %i minute cooldown', async (
    priorLockouts,
    expectedMinutes,
  ) => {
    const query = jest.fn()
      .mockResolvedValueOnce([]) // Persist this failed attempt.
      .mockResolvedValueOnce([{ count: LOGIN_FAILURE_THRESHOLD }])
      .mockResolvedValueOnce([{ count: priorLockouts }])
      .mockResolvedValueOnce([]); // Insert the lockout.
    const service = new LoginAttemptsService();

    await expect(service.recordFailure({ query } as never, {
      applicationId: 'app-1',
      identifierHash: 'a'.repeat(64),
      userId: 'user-1',
      threshold: LOGIN_FAILURE_THRESHOLD,
    })).resolves.toBe(true);

    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining("clock_timestamp() + ($5::int * interval '1 minute')"),
      ['app-1', 'a'.repeat(64), 'user-1', LOGIN_FAILURE_THRESHOLD, expectedMinutes],
    );
  });
});

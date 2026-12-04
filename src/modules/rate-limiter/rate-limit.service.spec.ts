import { RateLimitService } from './rate-limit.service';

describe('RateLimitService', () => {
  let service: RateLimitService;

  beforeEach(() => {
    service = new RateLimitService();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    jest.useRealTimers();
  });

  it('allows the configured count and rejects later requests until the fixed window ends', async () => {
    await expect(service.consume('app:route', 2)).resolves.toMatchObject({
      allowed: true,
    });
    await expect(service.consume('app:route', 2)).resolves.toMatchObject({
      allowed: true,
    });
    const rejected = await service.consume('app:route', 2);
    expect(rejected.allowed).toBe(false);
    expect(rejected.retryAfterSeconds).toBe(60);

    jest.advanceTimersByTime(60_001);
    await expect(service.consume('app:route', 2)).resolves.toMatchObject({
      allowed: true,
    });
  });

  it('keeps separate route counters independent', async () => {
    await service.consume('first-route', 1);
    await expect(service.consume('first-route', 1)).resolves.toMatchObject({
      allowed: false,
    });
    await expect(service.consume('second-route', 1)).resolves.toMatchObject({
      allowed: true,
    });
  });
});

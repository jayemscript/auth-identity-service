import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createClient, type RedisClientType } from 'redis';
import { RATE_LIMIT_WINDOW_MS } from './rate-limit.constants';

interface CounterWindow {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

const REDIS_FIXED_WINDOW_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
if count >= limit then
  return {0, redis.call('PTTL', KEYS[1])}
end
if count == 0 then
  redis.call('SET', KEYS[1], 1, 'PX', window)
  return {1, window}
end
count = redis.call('INCR', KEYS[1])
return {1, redis.call('PTTL', KEYS[1])}
`;

@Injectable()
export class RateLimitService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RateLimitService.name);
  private readonly counters = new Map<string, CounterWindow>();
  private redisClient?: RedisClientType;
  private cleanupTimer?: NodeJS.Timeout;
  private redisUnavailableLogged = false;

  onModuleInit(): void {
    this.cleanupTimer = setInterval(
      () => this.removeExpiredMemoryCounters(),
      RATE_LIMIT_WINDOW_MS,
    );
    this.cleanupTimer.unref();

    const redisUrl = process.env.REDIS_URL?.trim();
    if (!redisUrl) return;

    try {
      const client = createClient({
        url: redisUrl,
        password: process.env.REDIS_PASSWORD?.trim() || undefined,
        disableOfflineQueue: true,
        socket: {
          connectTimeout: 1_000,
          reconnectStrategy: (retries) =>
            Math.min(250 * 2 ** Math.min(retries, 5), 5_000),
        },
      });
      this.redisClient = client;
      client.on('error', () => this.logRedisFallback());
      client.on('ready', () => {
        if (this.redisUnavailableLogged)
          this.logger.log('Redis rate-limit counters are available again.');
        this.redisUnavailableLogged = false;
      });
      void client.connect().catch(() => this.logRedisFallback());
    } catch {
      this.logRedisFallback();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    if (this.redisClient?.isOpen) this.redisClient.destroy();
  }

  async consume(key: string, limit: number): Promise<RateLimitResult> {
    if (this.redisClient?.isReady) {
      try {
        const result = (await this.redisClient.eval(REDIS_FIXED_WINDOW_SCRIPT, {
          keys: [`auth-identity:rate-limit:v1:${key}`],
          arguments: [String(limit), String(RATE_LIMIT_WINDOW_MS)],
        })) as [number, number];
        return this.result(Number(result[0]) === 1, Number(result[1]));
      } catch {
        this.logRedisFallback();
      }
    }

    return this.consumeInMemory(key, limit);
  }

  private consumeInMemory(key: string, limit: number): RateLimitResult {
    const now = Date.now();
    let counter = this.counters.get(key);
    if (!counter || counter.resetAt <= now) {
      counter = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
      this.counters.set(key, counter);
    }

    if (counter.count >= limit)
      return this.result(false, counter.resetAt - now);

    counter.count += 1;
    return this.result(true, counter.resetAt - now);
  }

  private result(allowed: boolean, remainingMs: number): RateLimitResult {
    return {
      allowed,
      retryAfterSeconds: Math.max(1, Math.ceil(remainingMs / 1_000)),
    };
  }

  private removeExpiredMemoryCounters(): void {
    const now = Date.now();
    for (const [key, counter] of this.counters) {
      if (counter.resetAt <= now) this.counters.delete(key);
    }
  }

  private logRedisFallback(): void {
    if (this.redisUnavailableLogged) return;
    this.redisUnavailableLogged = true;
    this.logger.warn('Redis rate-limit counters are unavailable. Using process memory.');
  }
}

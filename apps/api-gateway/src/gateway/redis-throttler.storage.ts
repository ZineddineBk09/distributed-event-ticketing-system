import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerStorage } from '@nestjs/throttler';
import Redis from 'ioredis';

const INCREMENT_SCRIPT = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local pttl = redis.call("PTTL", KEYS[1])
return { current, pttl }
`;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly redis: Redis | null = null;
  private readonly memory = new Map<string, { totalHits: number; expiresAt: number }>();

  constructor(private readonly config: ConfigService) {
    const url = this.config.get<string>('REDIS_URL');
    if (url) {
      this.redis = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 });
      this.redis.on('error', () => {
        // Fallback handled in increment()
      });
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ) {
    const storageKey = `throttle:${throttlerName}:${key}`;
    if (this.redis) {
      try {
        const res = (await this.redis.eval(
          INCREMENT_SCRIPT,
          1,
          storageKey,
          String(ttl),
        )) as [number, number];
        const totalHits = Number(res[0]);
        const timeToExpire = Math.max(0, Number(res[1]));
        const isBlocked = totalHits > limit;
        if (isBlocked && blockDuration > 0 && totalHits === limit + 1) {
          await this.redis.pexpire(storageKey, blockDuration);
        }
        return {
          totalHits,
          timeToExpire,
          isBlocked,
          timeToBlockExpire: isBlocked ? timeToExpire : 0,
        };
      } catch {
        // Fall through to local memory fallback if Redis is temporarily unavailable
      }
    }

    const now = Date.now();
    const existing = this.memory.get(storageKey);
    if (!existing || existing.expiresAt <= now) {
      this.memory.set(storageKey, { totalHits: 1, expiresAt: now + ttl });
      return { totalHits: 1, timeToExpire: ttl, isBlocked: false, timeToBlockExpire: 0 };
    }
    existing.totalHits += 1;
    const remaining = Math.max(0, existing.expiresAt - now);
    const isBlocked = existing.totalHits > limit;
    return {
      totalHits: existing.totalHits,
      timeToExpire: remaining,
      isBlocked,
      timeToBlockExpire: isBlocked ? remaining : 0,
    };
  }

  async onModuleDestroy() {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
    }
  }
}

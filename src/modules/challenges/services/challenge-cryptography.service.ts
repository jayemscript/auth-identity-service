import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { ChallengeMethod } from '../challenge.types';

@Injectable()
export class ChallengeCryptographyService {
  private readonly secret?: string;

  constructor(config: ConfigService) {
    const secret = config.get<string>('CHALLENGE_SECRET')?.trim();
    if (secret && secret.length >= 32 && !secret.toLowerCase().startsWith('replace_with'))
      this.secret = secret;
  }

  digest(value: string): string {
    return createHmac('sha256', this.requireSecret()).update(value).digest('hex');
  }

  newProof(method: ChallengeMethod): string {
    return method === 'otp'
      ? randomInt(0, 1_000_000).toString().padStart(6, '0')
      : randomBytes(32).toString('base64url');
  }

  newChallengeId(method: ChallengeMethod): string { return `${method}_${randomUUID()}`; }
  newActionToken(): string { return randomBytes(32).toString('base64url'); }

  private requireSecret(): string {
    if (!this.secret)
      throw new ServiceUnavailableException('Challenge configuration is unavailable.');
    return this.secret;
  }
}

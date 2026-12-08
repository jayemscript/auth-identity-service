import { HttpException } from '@nestjs/common';
import type { Response } from 'express';

export class MfaThrottledException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super({ code: 'MFA_RATE_LIMITED', message: 'Too many MFA attempts. Wait before trying again.' }, 429);
  }
}

export function setMfaRetryAfterHeader(error: unknown, response: Response): void {
  if (error instanceof MfaThrottledException)
    response.setHeader('Retry-After', String(error.retryAfterSeconds));
}

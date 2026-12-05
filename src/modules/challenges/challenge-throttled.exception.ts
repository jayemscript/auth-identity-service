import { HttpException } from '@nestjs/common';

export class ChallengeThrottledException extends HttpException {
  constructor(readonly retryAfterSeconds = 60) {
    super({
      code: 'CHALLENGE_THROTTLED',
      message: 'A challenge was issued recently. Wait before requesting another.',
    }, 429);
  }
}

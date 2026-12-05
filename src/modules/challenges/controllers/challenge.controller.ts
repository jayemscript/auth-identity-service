import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { OptionalUserSessionGuard } from '../guards/optional-user-session.guard';
import { RequireAppCredentialOnly, RequireAppScopeFromParam } from '../../../common/security/app-scopes';
import { successResponse } from '../../../common';
import type { ChallengePurpose } from '../challenge.types';
import { isChallengePurpose } from '../challenge-purpose.registry';
import { IssueChallengeDto } from '../dtos/issue-challenge.dto';
import { VerifyChallengeDto } from '../dtos/verify-challenge.dto';
import { ChallengeIssueService } from '../services/challenge-issue.service';
import { ChallengeVerificationService } from '../services/challenge-verification.service';
import { ChallengeThrottledException } from '../challenge-throttled.exception';

type ChallengeRequest = Request & {
  applicationCredential?: { appId: string; scopes: string[]; serviceKey?: boolean };
  identity?: { userId: string; sessionId: string; appId: string };
};

@Controller('v1/challenges')
@UseGuards(ApiKeyGuard)
export class ChallengeController {
  constructor(
    private readonly issueChallenge: ChallengeIssueService,
    private readonly verifyChallenge: ChallengeVerificationService,
  ) {}

  @Post(':purpose')
  @HttpCode(202)
  @RequireAppCredentialOnly()
  @RequireAppScopeFromParam('purpose')
  @UseGuards(OptionalUserSessionGuard)
  async issue(
    @Param('purpose') rawPurpose: string,
    @Body() body: IssueChallengeDto,
    @Req() request: ChallengeRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const purpose = this.requirePurpose(rawPurpose);
    try {
      const result = await this.issueChallenge.execute({
        purpose,
        appId: request.applicationCredential?.appId ?? '',
        appSlug: request.header('x-app-id')?.toLowerCase() ?? '',
        body,
        ...(request.identity ? { session: {
          userId: request.identity.userId,
          sessionId: request.identity.sessionId,
          appSlug: request.identity.appId.toLowerCase(),
        } } : {}),
      });
      return successResponse('Challenge issuance accepted.', result);
    } catch (error) {
      if (error instanceof ChallengeThrottledException)
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
      throw error;
    }
  }

  @Post(':purpose/:challengeId/verify')
  @HttpCode(200)
  @RequireAppCredentialOnly()
  @RequireAppScopeFromParam('purpose')
  @UseGuards(OptionalUserSessionGuard)
  async verify(
    @Param('purpose') rawPurpose: string,
    @Param('challengeId') challengeId: string,
    @Body() body: VerifyChallengeDto,
    @Req() request: ChallengeRequest,
  ) {
    const result = await this.verifyChallenge.execute({
      appId: request.applicationCredential?.appId ?? '',
      purpose: this.requirePurpose(rawPurpose),
      challengeId,
      proof: body.proof,
    });
    return successResponse('Challenge proof verified.', result);
  }

  private requirePurpose(value: string): ChallengePurpose {
    if (!isChallengePurpose(value))
      throw new BadRequestException('The challenge purpose is invalid.');
    return value as ChallengePurpose;
  }
}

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
import { RequireAppCredentialOnly } from '../../../common/security/app-credential-only.decorator';
import { successResponse } from '../../../common';
import type { ChallengePurpose } from '../challenge.types';
import { isAuthChallengePurpose, isChallengePurpose } from '../challenge-purpose.registry';
import { IssueChallengeDto } from '../dtos/issue-challenge.dto';
import { VerifyChallengeDto } from '../dtos/verify-challenge.dto';
import { ChallengeIssueService } from '../services/challenge-issue.service';
import { ChallengeVerificationService } from '../services/challenge-verification.service';
import { ChallengeThrottledException } from '../challenge-throttled.exception';

type ChallengeRequest = Request & {
  applicationCredential?: { id: string; appId: string };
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
  @UseGuards(OptionalUserSessionGuard)
  async issue(
    @Param('purpose') rawPurpose: string,
    @Body() body: IssueChallengeDto,
    @Req() request: ChallengeRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const purpose = this.requirePurpose(rawPurpose);
    if (purpose === 'invitation' && !body.invitationId)
      throw new BadRequestException('An invitationId is required.');
    if (purpose !== 'invitation' && body.invitationId !== undefined)
      throw new BadRequestException('invitationId can only be used with an invitation challenge.');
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
      return successResponse(
        'Challenge request accepted. Continue with proof verification when a proof is returned.',
        result,
      );
    } catch (error) {
      if (error instanceof ChallengeThrottledException)
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
      throw error;
    }
  }

  @Post(':purpose/:challengeId/verify')
  @HttpCode(200)
  @RequireAppCredentialOnly()
  @UseGuards(OptionalUserSessionGuard)
  async verify(
    @Param('purpose') rawPurpose: string,
    @Param('challengeId') challengeId: string,
    @Body() body: VerifyChallengeDto,
    @Req() request: ChallengeRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const purpose = this.requirePurpose(rawPurpose);
    if (purpose === 'invitation' && !body.invitationId)
      throw new BadRequestException('An invitationId is required.');
    if (purpose !== 'invitation' && body.invitationId !== undefined)
      throw new BadRequestException('invitationId can only be used with an invitation challenge.');
    const result = await this.verifyChallenge.execute({
      appId: request.applicationCredential?.appId ?? '',
      purpose,
      challengeId,
      proof: body.proof,
      ...(body.invitationId ? { invitationId: body.invitationId } : {}),
      ...(request.identity ? { sessionId: request.identity.sessionId } : {}),
    });
    if (purpose === 'invitation')
      return successResponse('Invitation recipient verified.', result);
    return successResponse(
      'Challenge proof verified. Use the action token to apply the requested change.',
      result,
    );
  }

  private requirePurpose(value: string): ChallengePurpose {
    if (!isChallengePurpose(value))
      throw new BadRequestException('The challenge purpose is invalid.');
    if (isAuthChallengePurpose(value))
      throw new BadRequestException('Use the dedicated authentication challenge endpoint for this purpose.');
    return value as ChallengePurpose;
  }
}

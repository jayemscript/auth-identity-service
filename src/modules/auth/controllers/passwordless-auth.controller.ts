import { BadRequestException, Body, Controller, HttpCode, HttpStatus, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { successResponse } from '../../../common';
import { RequireAppCredentialOnly } from '../../../common/security/app-credential-only.decorator';
import { ApiKeyGuard } from '../guards/api-key.guard';
import { PasswordlessCompleteRequestDto, PasswordlessIssueRequestDto, PasswordlessProofRequestDto } from '../dtos/s02-authentication.dto';
import { ChallengeIssueService } from '../../challenges/services/challenge-issue.service';
import { ChallengeVerificationService } from '../../challenges/services/challenge-verification.service';
import { ActionTokenClaimService } from '../../challenges/services/action-token-claim.service';
import { ChallengePurposeLockService } from '../../challenges/services/challenge-purpose-lock.service';
import { SessionFinalizerService } from '../services/session-finalizer.service';
import { ChallengeThrottledException } from '../../challenges/challenge-throttled.exception';

type AppRequest = Request & { applicationCredential?: { id: string; appId: string } };

@Controller('v1/auth/passwordless')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class PasswordlessAuthController {
  constructor(
    private readonly issueChallenge: ChallengeIssueService,
    private readonly verifyChallenge: ChallengeVerificationService,
    private readonly claimAction: ActionTokenClaimService,
    private readonly challengeLock: ChallengePurposeLockService,
    private readonly sessionFinalizer: SessionFinalizerService,
  ) {}

  @Post('email-otp')
  @HttpCode(HttpStatus.ACCEPTED)
  async issueOtp(@Body() body: PasswordlessIssueRequestDto, @Req() request: AppRequest, @Res({ passthrough: true }) response: Response) {
    return this.issue('otp', body, request, response);
  }

  @Post('magic-link')
  @HttpCode(HttpStatus.ACCEPTED)
  async issueMagicLink(@Body() body: PasswordlessIssueRequestDto, @Req() request: AppRequest, @Res({ passthrough: true }) response: Response) {
    return this.issue('token', body, request, response);
  }

  @Post(':challengeId/verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @Param('challengeId') challengeId: string,
    @Body() body: PasswordlessProofRequestDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const appId = this.appId(request);
    const result = await this.challengeLock.run(appId, 'passwordless-login', () =>
      this.verifyChallenge.execute({
        appId,
        purpose: 'passwordless-login',
        challengeId,
        proof: body.proof,
        deviceId: body.deviceId,
        verifyDeviceBinding: true,
      }));
    return successResponse('Challenge proof verified. Use the action token to finish signing in.', result);
  }

  @Post(':challengeId/complete')
  async complete(
    @Param('challengeId') challengeId: string,
    @Body() body: PasswordlessCompleteRequestDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const appId = this.appId(request);
    const finalized = await this.challengeLock.run(appId, 'passwordless-login', async () => {
      const claim = this.claimAction.execute({
        appId,
        purpose: 'passwordless-login',
        challengeId,
        actionToken: body.actionToken,
        deviceId: body.deviceId,
        verifyDeviceBinding: true,
      });
      if (!claim.userId || !claim.credentialVersion)
        throw new BadRequestException('The challenge action token is invalid, expired, or already used.');
      const session = await this.sessionFinalizer.execute({
        appId: claim.appId,
        appSlug: this.appSlug(request),
        userId: claim.userId,
        credentialVersion: claim.credentialVersion,
        expectedLoginContact: { method: 'email', value: claim.recipientEmail },
        ipAddress: request.ip,
        deviceId: body.deviceId,
        staleStateIsConflict: true,
      });
      if (!session) throw new BadRequestException('The challenge action token is invalid, expired, or already used.');
      return session;
    });
    if ('kind' in finalized) {
      response.status(HttpStatus.ACCEPTED);
      return successResponse('MFA is required to finish signing in.', {
        code: 'MFA_REQUIRED',
        pendingToken: finalized.pendingToken,
        expiresAt: finalized.expiresAt,
        methods: finalized.methods,
      });
    }
    const { userName, ...tokens } = finalized;
    return successResponse(`Welcome, ${userName}! You are signed in.`, tokens);
  }

  private async issue(method: 'otp' | 'token', body: PasswordlessIssueRequestDto, request: AppRequest, response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    const appId = this.appId(request);
    try {
      const result = await this.challengeLock.run(appId, 'passwordless-login', () =>
        this.issueChallenge.execute({
          purpose: 'passwordless-login',
          appId,
          appSlug: this.appSlug(request),
          body: { email: body.email, deviceId: body.deviceId, method },
        }));
      return successResponse('Challenge request accepted. Continue with proof verification when a proof is returned.', result);
    } catch (error) {
      if (error instanceof ChallengeThrottledException)
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
      throw error;
    }
  }

  private appId(request: AppRequest): string {
    const appId = request.applicationCredential?.appId;
    if (!appId) throw new BadRequestException('A registered app credential is required.');
    return appId;
  }

  private appSlug(request: AppRequest): string {
    return request.header('x-app-id')?.trim().toLowerCase() ?? '';
  }
}

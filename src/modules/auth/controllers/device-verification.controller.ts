import { BadRequestException, Body, Controller, ForbiddenException, HttpCode, HttpStatus, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { successResponse } from '../../../common';
import { RequireAppCredentialOnly } from '../../../common/security/app-credential-only.decorator';
import { ApiKeyGuard } from '../guards/api-key.guard';
import { DeviceVerificationCompleteRequestDto, DeviceVerificationProofRequestDto, DeviceVerificationRequestDto } from '../dtos/s02-authentication.dto';
import { PasswordCredentialService } from '../services/password-credential.service';
import { SessionFinalizerService } from '../services/session-finalizer.service';
import { ChallengeIssueService } from '../../challenges/services/challenge-issue.service';
import { ChallengeVerificationService } from '../../challenges/services/challenge-verification.service';
import { ActionTokenClaimService } from '../../challenges/services/action-token-claim.service';
import { ChallengePurposeLockService } from '../../challenges/services/challenge-purpose-lock.service';
import { ChallengeThrottledException } from '../../challenges/challenge-throttled.exception';

type AppRequest = Request & { applicationCredential?: { id: string; appId: string } };

@Controller('v1/auth/device-verification')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class DeviceVerificationController {
  constructor(
    private readonly passwordCredentials: PasswordCredentialService,
    private readonly sessionFinalizer: SessionFinalizerService,
    private readonly issueChallenge: ChallengeIssueService,
    private readonly verifyChallenge: ChallengeVerificationService,
    private readonly claimAction: ActionTokenClaimService,
    private readonly challengeLock: ChallengePurposeLockService,
  ) {}

  @Post()
  async start(
    @Body() body: DeviceVerificationRequestDto,
    @Req() request: AppRequest,
    @Res() response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const credential = await this.passwordCredentials.execute({
      identifier: body.identifier,
      password: body.password,
      appId: this.appSlug(request),
      ipAddress: request.ip,
      deviceId: body.deviceId,
    });
    if (credential.loginContact.method === 'phone')
      throw new ForbiddenException('Email device verification is available only for email sign-in accounts. Use /v1/auth/login for phone sign-in.');
    const knownDeviceSession = await this.sessionFinalizer.execute({
      appId: credential.appId,
      appSlug: credential.appSlug,
      userId: credential.userId,
      credentialVersion: credential.credentialVersion,
      expectedLoginContact: credential.loginContact,
      identifierHash: credential.identifierHash,
      ipAddress: credential.ipAddress,
      deviceId: body.deviceId,
      recordPasswordSuccess: true,
      requireVerifiedDevice: true,
    });
    if (knownDeviceSession && 'kind' in knownDeviceSession) {
      return response.status(HttpStatus.ACCEPTED).json(successResponse(
        'MFA is required to finish signing in.',
        {
          code: 'MFA_REQUIRED',
          pendingToken: knownDeviceSession.pendingToken,
          expiresAt: knownDeviceSession.expiresAt,
          methods: knownDeviceSession.methods,
        },
      ));
    }
    if (knownDeviceSession) {
      const { userName, ...tokens } = knownDeviceSession;
      return response.status(HttpStatus.CREATED).json(
        successResponse(`Welcome, ${userName}! You are signed in.`, tokens),
      );
    }

    try {
      const challenge = await this.challengeLock.run(credential.appId, 'device-verification', () =>
        this.issueChallenge.execute({
          purpose: 'device-verification',
          appId: credential.appId,
          appSlug: credential.appSlug,
          body: {
            userId: credential.userId,
            credentialVersion: credential.credentialVersion,
            deviceId: body.deviceId,
            method: body.method ?? 'otp',
          },
        }));
      return response.status(HttpStatus.ACCEPTED).json(successResponse(
        'Device verification is required. Complete the challenge before using this device.',
        challenge,
      ));
    } catch (error) {
      if (error instanceof ChallengeThrottledException)
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
      throw error;
    }
  }

  @Post(':challengeId/verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @Param('challengeId') challengeId: string,
    @Body() body: DeviceVerificationProofRequestDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const appId = this.appId(request);
    const result = await this.challengeLock.run(appId, 'device-verification', () =>
      this.verifyChallenge.execute({
        appId,
        purpose: 'device-verification',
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
    @Body() body: DeviceVerificationCompleteRequestDto,
    @Req() request: AppRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const appId = this.appId(request);
    const finalized = await this.challengeLock.run(appId, 'device-verification', async () => {
      const claim = this.claimAction.execute({
        appId,
        purpose: 'device-verification',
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
        recordPasswordSuccess: true,
        markDeviceVerified: true,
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

  private appId(request: AppRequest): string {
    const appId = request.applicationCredential?.appId;
    if (!appId) throw new BadRequestException('A registered app credential is required.');
    return appId;
  }

  private appSlug(request: AppRequest): string {
    return request.header('x-app-id')?.trim().toLowerCase() ?? '';
  }
}

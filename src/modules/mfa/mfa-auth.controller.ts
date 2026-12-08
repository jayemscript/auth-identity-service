import {
  BadRequestException,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Body,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { successResponse } from '../../common';
import { RequireAppCredentialOnly } from '../../common/security/app-credential-only.decorator';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { SessionFinalizerService } from '../auth/services/session-finalizer.service';
import {
  MfaBackupCodeCompleteRequestDto,
  MfaPasskeyCompleteRequestDto,
  MfaSmsCompleteRequestDto,
  MfaTotpCompleteRequestDto,
} from './mfa.dto';
import { setMfaRetryAfterHeader } from './mfa-throttled.exception';
import { MfaPasskeyService } from './mfa-passkey.service';

type AppRequest = Request & { applicationCredential?: { appId: string } };
type MfaMethod = 'totp' | 'sms' | 'passkey' | 'backup-code';
type MfaCompleteBody = {
  pendingToken: string;
  deviceId?: string;
  code?: string;
  challengeId?: string;
  ceremonyId?: string;
  assertion?: Record<string, unknown>;
};

@Controller('v1/auth/mfa')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class MfaAuthController {
  constructor(
    private readonly sessions: SessionFinalizerService,
    private readonly passkeys: MfaPasskeyService,
  ) {}

  @Post('complete/totp')
  @HttpCode(HttpStatus.CREATED)
  async completeTotp(
    @Body() body: MfaTotpCompleteRequestDto,
    @Req() request: AppRequest,
    @Res() response: Response,
  ) {
    return this.complete('totp', body, request, response);
  }

  @Post('complete/sms')
  @HttpCode(HttpStatus.CREATED)
  async completeSms(
    @Body() body: MfaSmsCompleteRequestDto,
    @Req() request: AppRequest,
    @Res() response: Response,
  ) {
    return this.complete('sms', body, request, response);
  }

  @Post('complete/passkey')
  @HttpCode(HttpStatus.CREATED)
  async completePasskey(
    @Body() body: MfaPasskeyCompleteRequestDto,
    @Req() request: AppRequest,
    @Res() response: Response,
  ) {
    return this.complete('passkey', body, request, response);
  }

  @Post('complete/backup-code')
  @HttpCode(HttpStatus.CREATED)
  async completeBackupCode(
    @Body() body: MfaBackupCodeCompleteRequestDto,
    @Req() request: AppRequest,
    @Res() response: Response,
  ) {
    return this.complete('backup-code', body, request, response);
  }

  private async complete(
    method: MfaMethod,
    body: MfaCompleteBody,
    request: AppRequest,
    response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const appId = request.applicationCredential?.appId;
    const appSlug = request.header('x-app-id')?.trim().toLowerCase();
    if (!appId || !appSlug) throw new BadRequestException('A registered app credential and X-App-Id are required.');
    try {
      let passkey: { ceremonyId: string; credentialId?: string; newCounter?: number; verified: boolean } | undefined;
      let verificationRateLimited = false;
      if (method === 'passkey') {
        if (!body.ceremonyId || !body.assertion)
          throw new BadRequestException('A passkey ceremony ID and assertion are required.');
        const result = await this.passkeys.verifySignInAssertion({
          applicationId: appId,
          appSlug,
          pendingToken: body.pendingToken,
          ceremonyId: body.ceremonyId,
          assertion: body.assertion,
        });
        passkey = {
          ceremonyId: body.ceremonyId,
          ...result,
        };
        verificationRateLimited = Boolean(result.rateLimited);
      }
      const { userName, ...tokens } = await this.sessions.executeMfa({
        appId,
        appSlug,
        pendingToken: body.pendingToken,
        method,
        code: body.code,
        challengeId: body.challengeId,
        deviceId: body.deviceId,
        ipAddress: request.ip,
        passkey,
        verificationRateLimited,
      });
      return response.status(HttpStatus.CREATED).json(successResponse(`Welcome, ${userName}! You are signed in.`, tokens));
    } catch (error) {
      setMfaRetryAfterHeader(error, response);
      throw error;
    }
  }
}

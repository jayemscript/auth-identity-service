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
import { MfaCompleteRequestDto } from './mfa.dto';
import { setMfaRetryAfterHeader } from './mfa-throttled.exception';
import { MfaPasskeyService } from './mfa-passkey.service';

type AppRequest = Request & { applicationCredential?: { appId: string } };

@Controller('v1/auth/mfa')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class MfaAuthController {
  constructor(
    private readonly sessions: SessionFinalizerService,
    private readonly passkeys: MfaPasskeyService,
  ) {}

  @Post('complete')
  @HttpCode(HttpStatus.CREATED)
  async complete(
    @Body() body: MfaCompleteRequestDto,
    @Req() request: AppRequest,
    @Res() response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const appId = request.applicationCredential?.appId;
    const appSlug = request.header('x-app-id')?.trim().toLowerCase();
    if (!appId || !appSlug) throw new BadRequestException('A registered app credential and X-App-Id are required.');
    try {
      let passkey: { ceremonyId: string; credentialId?: string; newCounter?: number; verified: boolean } | undefined;
      let verificationRateLimited = false;
      if (body.method === 'passkey') {
        if (!body.ceremonyId || !body.assertion) {
          passkey = { ceremonyId: body.ceremonyId ?? '', verified: false };
        } else {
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
      }
      const { userName, ...tokens } = await this.sessions.executeMfa({
        appId,
        appSlug,
        pendingToken: body.pendingToken,
        method: body.method,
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

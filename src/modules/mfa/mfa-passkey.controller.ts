import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { successResponse } from '../../common';
import { RequireAppCredentialOnly } from '../../common/security/app-credential-only.decorator';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { UserSessionGuard } from '../auth/guards/user-session.guard';
import { MfaPasswordRequestDto, PasskeyEnrollConfirmRequestDto, PasskeyOptionsRequestDto } from './mfa.dto';
import { MfaPasskeyService } from './mfa-passkey.service';
import { setMfaRetryAfterHeader } from './mfa-throttled.exception';

type MfaRequest = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; sessionId: string; appId: string };
};

@Controller('v1/mfa/passkey')
@UseGuards(ApiKeyGuard, UserSessionGuard)
@RequireAppCredentialOnly()
export class MfaPasskeyManagementController {
  constructor(private readonly passkeys: MfaPasskeyService) {}

  @Post('options')
  async options(
    @Body() body: MfaPasswordRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    return successResponse('Use these WebAuthn creation options with the app origin configured for this app.',
      await this.passkeys.registrationOptions({ ...identity, password: body.password }));
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  async confirm(
    @Body() body: PasskeyEnrollConfirmRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    try {
      return successResponse('The passkey registration was confirmed.',
        await this.passkeys.confirmRegistration({ ...identity, ceremonyId: body.ceremonyId, response: body.response }));
    } catch (error) {
      setMfaRetryAfterHeader(error, response);
      throw error;
    }
  }

  private identity(request: MfaRequest) {
    if (!request.applicationCredential?.appId || !request.identity)
      throw new BadRequestException('A registered app credential and user session are required.');
    return {
      applicationId: request.applicationCredential.appId,
      appSlug: request.identity.appId,
      userId: request.identity.userId,
      sessionId: request.identity.sessionId,
    };
  }
}

@Controller('v1/auth/mfa/passkey')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class MfaPasskeySignInController {
  constructor(private readonly passkeys: MfaPasskeyService) {}

  @Post('options')
  @HttpCode(HttpStatus.OK)
  async options(
    @Body() body: PasskeyOptionsRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const applicationId = request.applicationCredential?.appId;
    const appSlug = request.header('x-app-id')?.trim().toLowerCase();
    if (!applicationId || !appSlug) throw new BadRequestException('A registered app credential and X-App-Id are required.');
    return successResponse('Use these WebAuthn request options, then submit the assertion to the MFA completion route.',
      await this.passkeys.authenticationOptions({ applicationId, appSlug, pendingToken: body.pendingToken }));
  }
}

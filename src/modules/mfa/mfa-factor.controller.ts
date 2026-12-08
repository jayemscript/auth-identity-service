import {
  Body,
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import {
  MfaPasswordRequestDto,
  TotpConfirmRequestDto,
  TotpEnrollRequestDto,
} from './mfa.dto';
import { MfaFactorService } from './mfa-factor.service';
import { setMfaRetryAfterHeader } from './mfa-throttled.exception';

type MfaRequest = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; sessionId: string; appId: string };
};

@Controller('v1/mfa')
@UseGuards(ApiKeyGuard, UserSessionGuard)
@RequireAppCredentialOnly()
export class MfaFactorController {
  constructor(private readonly factors: MfaFactorService) {}

  @Get()
  async status(@Req() request: MfaRequest, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    const data = await this.factors.status({ applicationId: identity.applicationId, userId: identity.userId });
    return successResponse('Here is your MFA status.', data);
  }

  @Post('totp/enroll')
  async enrollTotp(
    @Body() body: TotpEnrollRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    const result = await this.factors.startTotpEnrollment({
      ...identity,
      password: body.password,
      appSlug: identity.appSlug,
    });
    return successResponse('Scan the authenticator setup URI, then confirm two consecutive codes.', result);
  }

  @Post('totp/confirm')
  async confirmTotp(
    @Body() body: TotpConfirmRequestDto,
    @Req() request: MfaRequest,
    @Res() response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    let result: Awaited<ReturnType<MfaFactorService['confirmTotpEnrollment']>>;
    try {
      result = await this.factors.confirmTotpEnrollment({
        ...identity,
        enrollmentId: body.enrollmentId,
        code: body.code,
      });
    } catch (error) {
      setMfaRetryAfterHeader(error, response);
      throw error;
    }
    if ('confirmed' in result) {
      return response.status(HttpStatus.ACCEPTED).json(successResponse(
        'First code confirmed. Wait for the next authenticator code and submit it to finish enrollment.',
        result,
      ));
    }
    const message = result.backupCodes.length
      ? 'MFA is enabled. Save these backup codes now; they will not be shown again.'
      : 'The authenticator method is enabled. Your existing backup codes are unchanged.';
    return response.status(HttpStatus.OK).json(successResponse(message, result));
  }

  @Post('backup-codes/regenerate')
  @HttpCode(HttpStatus.OK)
  async regenerate(
    @Body() body: MfaPasswordRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    return successResponse(
      'Your backup codes were replaced. Save the new codes; the previous codes no longer work.',
      await this.factors.regenerateBackupCodes({ ...identity, password: body.password }),
    );
  }

  @Post('disable')
  @HttpCode(HttpStatus.OK)
  async disable(
    @Body() body: MfaPasswordRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    return successResponse(
      'All MFA methods and backup codes have been removed. Sign in again to create a new session.',
      await this.factors.disable({ ...identity, password: body.password }),
    );
  }

  @Post('methods/:method/remove')
  @HttpCode(HttpStatus.OK)
  async removeMethod(
    @Param('method') method: string,
    @Body() body: MfaPasswordRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    if (method !== 'totp' && method !== 'sms' && method !== 'passkey')
      throw new BadRequestException('The MFA method must be totp, sms, or passkey.');
    const identity = this.identity(request);
    return successResponse(
      'The MFA method was removed. Sign in again with one of the remaining methods.',
      await this.factors.removeMethod({ ...identity, password: body.password, method }),
    );
  }

  private identity(request: MfaRequest) {
    if (!request.applicationCredential?.appId || !request.identity)
      throw new BadRequestException('A registered app credential and user session are required.');
    return {
      applicationId: request.applicationCredential.appId,
      userId: request.identity.userId,
      sessionId: request.identity.sessionId,
      appSlug: request.identity.appId,
    };
  }
}

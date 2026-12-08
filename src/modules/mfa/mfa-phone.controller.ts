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
import { setMfaRetryAfterHeader } from './mfa-throttled.exception';
import { MfaPhoneService } from './mfa-phone.service';
import { SmsConfirmRequestDto, SmsEnrollRequestDto, SmsIssueRequestDto } from './mfa.dto';

type MfaRequest = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; sessionId: string };
};

@Controller('v1/mfa/sms')
@UseGuards(ApiKeyGuard, UserSessionGuard)
@RequireAppCredentialOnly()
export class MfaPhoneManagementController {
  constructor(private readonly phones: MfaPhoneService) {}

  @Post('enroll')
  @HttpCode(HttpStatus.ACCEPTED)
  async enroll(
    @Body() body: SmsEnrollRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const identity = this.identity(request);
    const result = await this.phones.startEnrollment({
      ...identity,
      password: body.password,
      phoneNumber: body.phoneNumber,
    });
    return successResponse('Phone code issued. Deliver it to the phone and confirm it to enable SMS MFA.', result);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  async confirm(
    @Body() body: SmsConfirmRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    try {
      const result = await this.phones.confirmEnrollment({ ...this.identity(request), ...body });
      return successResponse(
        result.backupCodes.length
          ? 'SMS MFA is enabled. Save these backup codes now; they will not be shown again.'
          : 'SMS MFA is enabled. Your existing backup codes are unchanged.',
        result,
      );
    } catch (error) {
      setMfaRetryAfterHeader(error, response);
      throw error;
    }
  }

  private identity(request: MfaRequest) {
    const applicationId = request.applicationCredential?.appId;
    if (!applicationId || !request.identity)
      throw new BadRequestException('A registered app credential and user session are required.');
    return {
      applicationId,
      userId: request.identity.userId,
      sessionId: request.identity.sessionId,
    };
  }
}

@Controller('v1/auth/mfa/sms')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class MfaPhoneSignInController {
  constructor(private readonly phones: MfaPhoneService) {}

  @Post('issue')
  @HttpCode(HttpStatus.ACCEPTED)
  async issue(
    @Body() body: SmsIssueRequestDto,
    @Req() request: MfaRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const applicationId = request.applicationCredential?.appId;
    if (!applicationId) throw new BadRequestException('A registered app credential is required.');
    try {
      const result = await this.phones.issueSignInCode({ applicationId, pendingToken: body.pendingToken });
      return successResponse('Phone code issued. Deliver it to the verified phone, then complete MFA.', result);
    } catch (error) {
      setMfaRetryAfterHeader(error, response);
      throw error;
    }
  }
}

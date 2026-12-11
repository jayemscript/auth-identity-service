import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { successResponse } from '../../../common';
import { RequireAppCredentialOnly } from '../../../common/security';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { GetEmailVerificationStatusService } from '../services/get-email-verification-status.service';
import { GetAccountLockStatusService } from '../services/get-account-lock-status.service';
import { GetAccountInfoService } from '../services/get-account-info.service';

type UtilityRequest = Request & {
  applicationCredential?: { appId: string };
};

@Controller('v1/utilities')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class UtilitiesController {
  constructor(
    private readonly getEmailVerificationStatus: GetEmailVerificationStatusService,
    private readonly getAccountLockStatus: GetAccountLockStatusService,
    private readonly getAccountInfo: GetAccountInfoService,
  ) {}

  @Get('email-verification-status/:userId')
  async emailVerificationStatus(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: UtilityRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const result = await this.getEmailVerificationStatus.execute(userId, this.applicationId(request));
    return successResponse('Email verification status returned.', result);
  }

  @Get('account-lock-status/:userId')
  async accountLockStatus(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: UtilityRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const result = await this.getAccountLockStatus.execute(userId, this.applicationId(request));
    return successResponse('Account lock status returned.', result);
  }

  @Get('account-info/:userId')
  async accountInfo(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: UtilityRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const result = await this.getAccountInfo.execute(userId, this.applicationId(request));
    return successResponse('Account information returned.', result);
  }

  private applicationId(request: UtilityRequest): string {
    const applicationId = request.applicationCredential?.appId;
    if (!applicationId)
      throw new UnauthorizedException('A registered app credential is required.');
    return applicationId;
  }
}

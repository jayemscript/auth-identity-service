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

type UtilityRequest = Request & {
  applicationCredential?: { appId: string };
};

@Controller('v1/utilities')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class UtilitiesController {
  constructor(private readonly getEmailVerificationStatus: GetEmailVerificationStatusService) {}

  @Get('email-verification-status/:userId')
  async emailVerificationStatus(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() request: UtilityRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const applicationId = request.applicationCredential?.appId;
    if (!applicationId)
      throw new UnauthorizedException('A registered app credential is required.');

    const result = await this.getEmailVerificationStatus.execute(userId, applicationId);
    return successResponse('Email verification status returned.', result);
  }
}

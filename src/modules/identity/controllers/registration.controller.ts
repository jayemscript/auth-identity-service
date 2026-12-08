import {
  Body,
  HttpCode,
  HttpStatus,
  Controller,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { RegisterUserService } from '../services/register-user.service';
import { RegisterUserDto } from '../dtos';
import { successResponse } from '../../../common';
import { RequireAppCredentialOnly } from '../../../common/security';
import { ChallengeActionDto } from '../../challenges/dtos/challenge-action.dto';
import { EmailVerificationApplyService } from '../../challenges/services/email-verification-apply.service';
import { IssuePhoneRegistrationService } from '../services/issue-phone-registration.service';
import { CompletePhoneRegistrationService } from '../services/complete-phone-registration.service';
import { PhoneRegistrationCompleteDto, PhoneRegistrationIssueDto } from '../dtos/phone-registration.dto';
import { ChallengeThrottledException } from '../../challenges/challenge-throttled.exception';
import type { Response } from 'express';

type RegistrationRequest = Request & {
  applicationCredential?: {
    appId: string;
  };
};

@Controller('v1/registration')
@UseGuards(ApiKeyGuard)
export class RegistrationController {
  constructor(
    private readonly registerUser: RegisterUserService,
    private readonly verifyEmailChallenge: EmailVerificationApplyService,
    private readonly issuePhoneRegistration: IssuePhoneRegistrationService,
    private readonly completePhoneRegistration: CompletePhoneRegistrationService,
  ) {}

  @Post()
  async register(
    @Body() body: RegisterUserDto,
    @Req() request: RegistrationRequest,
  ) {
    const result = await this.registerUser.execute({
      ...body,
      source: 'registration',
      applicationId: request.applicationCredential?.appId ?? '',
      ipAddress: request.ip,
    });
    return successResponse('Your account was created.', result);
  }

  @Put(':userId/email-verification')
  @RequireAppCredentialOnly()
  async verifyEmail(
    @Param('userId') userId: string,
    @Body() body: ChallengeActionDto,
    @Req() request: RegistrationRequest,
  ) {
    const result = await this.verifyEmailChallenge.execute({
      userId,
      appId: request.applicationCredential?.appId ?? '',
      challengeId: body.challengeId,
      actionToken: body.actionToken,
    });
    return successResponse('The email address was verified for this app.', result);
  }

  @Post('phone/issue')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequireAppCredentialOnly()
  async issuePhone(
    @Body() body: PhoneRegistrationIssueDto,
    @Req() request: RegistrationRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    try {
      const result = await this.issuePhoneRegistration.execute({
        applicationId: request.applicationCredential?.appId ?? '',
        phoneNumber: body.phoneNumber,
        ipAddress: request.ip,
      });
      return successResponse('Phone registration code issued. Deliver it to the recipient phone, then complete registration.', result);
    } catch (error) {
      if (error instanceof ChallengeThrottledException)
        response.setHeader('Retry-After', String(error.retryAfterSeconds));
      throw error;
    }
  }

  @Post('phone/complete')
  @HttpCode(HttpStatus.CREATED)
  @RequireAppCredentialOnly()
  async completePhone(
    @Body() body: PhoneRegistrationCompleteDto,
    @Req() request: RegistrationRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const result = await this.completePhoneRegistration.execute({
      ...body,
      applicationId: request.applicationCredential?.appId ?? '',
      ipAddress: request.ip,
    });
    return successResponse('Your phone account was created.', result);
  }

}

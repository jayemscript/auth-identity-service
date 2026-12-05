import {
  Body,
  Controller,
  Param,
  Post,
  Put,
  Req,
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

}

import {
  Body,
  Controller,
  ForbiddenException,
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
import {
  RequireAnyAppScopes,
  RequireAppCredentialOnly,
  RequireAppScopes,
} from '../../../common/security';
import { ChallengeActionDto } from '../../challenges/dtos/challenge-action.dto';
import { EmailVerificationApplyService } from '../../challenges/services/email-verification-apply.service';

type RegistrationRequest = Request & {
  applicationCredential?: {
    appId: string;
    scopes: string[];
    serviceKey?: boolean;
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
  @RequireAnyAppScopes('users:register', 'users:create')
  async register(
    @Body() body: RegisterUserDto,
    @Req() request: RegistrationRequest,
  ) {
    this.assertEmailVerificationScope(request, body.verifiedEmail);
    const result = await this.registerUser.execute({
      ...body,
      source: 'registration',
      applicationId: request.applicationCredential?.appId ?? '',
      ipAddress: request.ip,
    });
    return successResponse('Your account was created.', result);
  }

  @Put(':userId/email-verification')
  @RequireAppScopes('users:verify-email')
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

  private assertEmailVerificationScope(
    request: RegistrationRequest,
    verifiedEmail?: string,
  ): void {
    if (
      verifiedEmail &&
      !request.applicationCredential?.serviceKey &&
      !request.applicationCredential?.scopes.includes('users:verify-email')
    )
      throw new ForbiddenException(
        'This API credential cannot verify email addresses.',
      );
  }
}

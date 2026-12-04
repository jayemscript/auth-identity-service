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
import { RegisterUserDto, VerifyRegistrationEmailDto } from '../dtos';
import { successResponse } from '../../../common';
import {
  RequireAnyAppScopes,
  RequireAppScopes,
} from '../../../common/security';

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
  constructor(private readonly registerUser: RegisterUserService) {}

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
  async verifyEmail(
    @Param('userId') userId: string,
    @Body() body: VerifyRegistrationEmailDto,
    @Req() request: RegistrationRequest,
  ) {
    const result = await this.registerUser.verifyEmail({
      userId,
      verifiedEmail: body.verifiedEmail,
      applicationId: request.applicationCredential?.appId ?? '',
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

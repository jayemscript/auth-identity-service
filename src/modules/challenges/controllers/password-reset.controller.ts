import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireAppCredentialOnly, RequireAppScopes } from '../../../common/security/app-scopes';
import { successResponse } from '../../../common';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { OptionalUserSessionGuard } from '../guards/optional-user-session.guard';
import { IdentityAppGuard } from '../guards/identity-app.guard';
import { PasswordResetActionDto } from '../dtos/challenge-action.dto';
import { PasswordResetApplyService } from '../services/password-reset-apply.service';

type RequestWithIdentity = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; sessionId: string; appId: string };
};

@Controller('v1/identity/password-reset')
@UseGuards(ApiKeyGuard)
export class PasswordResetController {
  constructor(private readonly resetPassword: PasswordResetApplyService) {}

  @Post()
  @HttpCode(200)
  @RequireAppCredentialOnly()
  @RequireAppScopes('users:reset-password')
  @UseGuards(IdentityAppGuard, OptionalUserSessionGuard)
  async apply(@Body() body: PasswordResetActionDto, @Req() request: RequestWithIdentity) {
    const result = await this.resetPassword.execute({
      appId: request.applicationCredential?.appId ?? '',
      challengeId: body.challengeId,
      actionToken: body.actionToken,
      newPassword: body.newPassword,
      ...(request.identity ? { sessionId: request.identity.sessionId } : {}),
    });
    return successResponse('The password was changed.', result);
  }
}

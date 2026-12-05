import { Body, Controller, HttpCode, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireAppCredentialOnly, RequireAppScopes } from '../../../common/security/app-scopes';
import { successResponse } from '../../../common';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { UserSessionGuard } from '../../auth/guards/user-session.guard';
import { EmailChangeActionDto } from '../dtos/challenge-action.dto';
import { EmailChangeApplyService } from '../services/email-change-apply.service';
import { IdentityAppGuard } from '../guards/identity-app.guard';

type RequestWithIdentity = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; sessionId: string; appId: string };
};

@Controller('v1/identity/email')
@UseGuards(ApiKeyGuard, IdentityAppGuard, UserSessionGuard)
export class EmailChangeController {
  constructor(private readonly changeEmail: EmailChangeApplyService) {}

  @Patch()
  @HttpCode(200)
  @RequireAppCredentialOnly()
  @RequireAppScopes('users:change-email')
  async apply(@Body() body: EmailChangeActionDto, @Req() request: RequestWithIdentity) {
    const result = await this.changeEmail.execute({
      appId: request.applicationCredential?.appId ?? '',
      userId: request.identity!.userId,
      sessionId: request.identity!.sessionId,
      challengeId: body.challengeId,
      actionToken: body.actionToken,
      newEmail: body.newEmail,
    });
    return successResponse('The email address was changed.', result);
  }
}

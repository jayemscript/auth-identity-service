import { Body, Controller, HttpCode, Patch, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireAppCredentialOnly, RequireAppScopes } from '../../../common/security/app-scopes';
import { successResponse } from '../../../common';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { UserSessionGuard } from '../../auth/guards/user-session.guard';
import { UsernameChangeActionDto } from '../dtos/challenge-action.dto';
import { UsernameChangeApplyService } from '../services/username-change-apply.service';
import { IdentityAppGuard } from '../guards/identity-app.guard';

type RequestWithIdentity = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; sessionId: string; appId: string };
};

@Controller('v1/identity/username')
@UseGuards(ApiKeyGuard, IdentityAppGuard, UserSessionGuard)
export class UsernameChangeController {
  constructor(private readonly changeUsername: UsernameChangeApplyService) {}

  @Patch()
  @HttpCode(200)
  @RequireAppCredentialOnly()
  @RequireAppScopes('users:change-username')
  async apply(@Body() body: UsernameChangeActionDto, @Req() request: RequestWithIdentity) {
    const result = await this.changeUsername.execute({
      appId: request.applicationCredential?.appId ?? '',
      userId: request.identity!.userId,
      sessionId: request.identity!.sessionId,
      challengeId: body.challengeId,
      actionToken: body.actionToken,
      newUsername: body.newUsername,
    });
    return successResponse('The username was changed.', result);
  }
}

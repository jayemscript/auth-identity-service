import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireAppCredentialOnly, RequireAppScopes } from '../../../common/security/app-scopes';
import { successResponse } from '../../../common';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { OptionalUserSessionGuard } from '../guards/optional-user-session.guard';
import { AccountRecoveryActionDto } from '../dtos/challenge-action.dto';
import { AccountRecoveryApplyService } from '../services/account-recovery-apply.service';

type RequestWithCredential = Request & {
  applicationCredential?: { appId: string };
};

@Controller('v1/identity/account-recovery')
@UseGuards(ApiKeyGuard)
export class AccountRecoveryController {
  constructor(private readonly recoverAccount: AccountRecoveryApplyService) {}

  @Post()
  @HttpCode(200)
  @RequireAppCredentialOnly()
  @RequireAppScopes('users:restore-account')
  @UseGuards(OptionalUserSessionGuard)
  async apply(@Body() body: AccountRecoveryActionDto, @Req() request: RequestWithCredential) {
    const result = await this.recoverAccount.execute({
      appId: request.applicationCredential?.appId ?? '',
      challengeId: body.challengeId,
      actionToken: body.actionToken,
      email: body.email,
      newPassword: body.newPassword,
      currentPassword: body.currentPassword,
    });
    return successResponse('The account access was restored.', result);
  }
}

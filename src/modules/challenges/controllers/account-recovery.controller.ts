import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireAppCredentialOnly } from '../../../common/security/app-credential-only.decorator';
import { successResponse } from '../../../common';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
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
  async apply(@Body() body: AccountRecoveryActionDto, @Req() request: RequestWithCredential) {
    const result = await this.recoverAccount.execute({
      appId: request.applicationCredential?.appId ?? '',
      challengeId: body.challengeId,
      actionToken: body.actionToken,
      newPassword: body.newPassword,
    });
    return successResponse('This app account was restored.', result);
  }
}

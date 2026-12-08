import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireAppCredentialOnly } from '../../../common/security/app-credential-only.decorator';
import { successResponse } from '../../../common';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { ChallengeActionDto } from '../dtos/challenge-action.dto';
import { AccountUnlockApplyService } from '../services/account-unlock-apply.service';

type RequestWithCredential = Request & {
  applicationCredential?: { appId: string };
};

@Controller('v1/identity/account-unlock')
@UseGuards(ApiKeyGuard)
export class AccountUnlockController {
  constructor(private readonly unlockAccount: AccountUnlockApplyService) {}

  @Post()
  @HttpCode(200)
  @RequireAppCredentialOnly()
  async apply(@Body() body: ChallengeActionDto, @Req() request: RequestWithCredential) {
    const result = await this.unlockAccount.execute({
      appId: request.applicationCredential?.appId ?? '',
      challengeId: body.challengeId,
      actionToken: body.actionToken,
    });
    return successResponse('This app account was unlocked. Sign in with your password.', result);
  }
}

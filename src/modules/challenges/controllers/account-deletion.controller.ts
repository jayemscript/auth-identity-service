import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { RequireAppCredentialOnly } from '../../../common/security/app-credential-only.decorator';
import { successResponse } from '../../../common';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { UserSessionGuard } from '../../auth/guards/user-session.guard';
import { ChallengeActionDto } from '../dtos/challenge-action.dto';
import { AccountDeletionApplyService } from '../services/account-deletion-apply.service';

type RequestWithIdentity = Request & {
  applicationCredential?: { appId: string };
  identity?: { userId: string; sessionId: string; appId: string };
};

@Controller('v1/identity/account-deletion')
@UseGuards(ApiKeyGuard, UserSessionGuard)
export class AccountDeletionController {
  constructor(private readonly deleteAccount: AccountDeletionApplyService) {}

  @Post()
  @HttpCode(200)
  @RequireAppCredentialOnly()
  async apply(@Body() body: ChallengeActionDto, @Req() request: RequestWithIdentity) {
    const result = await this.deleteAccount.execute({
      appId: request.applicationCredential?.appId ?? '',
      userId: request.identity!.userId,
      sessionId: request.identity!.sessionId,
      challengeId: body.challengeId,
      actionToken: body.actionToken,
    });
    return successResponse('The account was deleted.', result);
  }
}

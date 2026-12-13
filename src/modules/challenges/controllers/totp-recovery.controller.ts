import { Body, Controller, Get, HttpCode, HttpException, Inject, Param, Post, Req, Res, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { successResponse } from '../../../common';
import { RequireAppCredentialOnly } from '../../../common/security/app-credential-only.decorator';
import { ApiKeyGuard } from '../../auth/guards/api-key.guard';
import { TotpRecoveryService } from '../../mfa/totp-recovery.service';
import { DataSource } from 'typeorm';
import { setMfaRetryAfterHeader } from '../../mfa/mfa-throttled.exception';

type RecoveryRequest = Request & { applicationCredential?: { appId: string } };
function rethrowRecoveryError(error: unknown): never {
  if (error instanceof HttpException) throw error;
  throw new ServiceUnavailableException('TOTP recovery is temporarily unavailable.');
}
@Controller('v1/challenges/totp-recovery')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class TotpRecoveryChallengeController {
  constructor(private readonly recovery: TotpRecoveryService) {}
  @Post() @HttpCode(202)
  async issue(@Body() body: { pendingToken?: string; deviceId?: string } | undefined, @Req() req: RecoveryRequest, @Res({passthrough:true}) res: Response) {
    res.setHeader('Cache-Control','no-store');
    try { return successResponse('Recovery code issued.', await this.recovery.issue(req.applicationCredential!.appId,body?.pendingToken ?? '',body?.deviceId)); }
    catch(error) { setMfaRetryAfterHeader(error,res); rethrowRecoveryError(error); }
  }
  @Post(':challengeId/verify') @HttpCode(200)
  async verify(@Param('challengeId') id:string,@Body() body:{pendingToken?:string;proof?:string;deviceId?:string} | undefined,@Req() req:RecoveryRequest,@Res({passthrough:true}) res:Response){
    res.setHeader('Cache-Control','no-store');
    try { return successResponse('Email verified. Set up your new authenticator.',await this.recovery.verify(req.applicationCredential!.appId,id,body?.pendingToken ?? '',body?.proof ?? '',body?.deviceId)); }
    catch(error) { setMfaRetryAfterHeader(error,res); rethrowRecoveryError(error); }
  }
}

@Controller('v1/mfa/totp/recovery')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class TotpRecoveryConfirmController {
  constructor(private readonly recovery:TotpRecoveryService){}
  @Post('confirm')
  async confirm(@Body() body:{recoveryId?:string;code?:string;deviceId?:string} | undefined,@Req() req:RecoveryRequest,@Res() res:Response){
    res.setHeader('Cache-Control','no-store');
    let result: Awaited<ReturnType<TotpRecoveryService['confirm']>>;
    try { result=await this.recovery.confirm(req.applicationCredential!.appId,body?.recoveryId ?? '',body?.code ?? '',body?.deviceId); }
    catch(error) { setMfaRetryAfterHeader(error,res); rethrowRecoveryError(error); }
    if('confirmed' in result) return res.status(202).json(successResponse('First code confirmed. Wait for the next authenticator code.',result));
    return res.status(200).json(successResponse('Authenticator replaced. Sign in again.',result));
  }
}

@Controller('v1/mfa/totp/recovery/notifications')
@UseGuards(ApiKeyGuard)
@RequireAppCredentialOnly()
export class TotpRecoveryNotificationsController {
  constructor(@Inject(DataSource) private readonly db: DataSource){}
  @Get() async list(@Req() req:RecoveryRequest,@Res({passthrough:true}) res:Response){
    res.setHeader('Cache-Control','no-store');
    try {
      const rows=await this.db.query(`SELECT id AS "notificationId",user_id AS "userId",recipient_email AS "recipientEmail",recovered_at AS "recoveredAt" FROM auth.mfa_recovery_notifications WHERE application_id=$1 AND acknowledged_at IS NULL ORDER BY created_at LIMIT 100`,[req.applicationCredential!.appId]);
      return successResponse('Pending MFA recovery notifications.',rows);
    } catch(error) { rethrowRecoveryError(error); }
  }
  @Post(':notificationId/ack') @HttpCode(200)
  async acknowledge(@Param('notificationId') id:string,@Req() req:RecoveryRequest,@Res({passthrough:true}) res:Response){
    res.setHeader('Cache-Control','no-store');
    try {
      await this.db.query(`UPDATE auth.mfa_recovery_notifications SET acknowledged_at=COALESCE(acknowledged_at,now()) WHERE id=$1 AND application_id=$2`,[id,req.applicationCredential!.appId]);
      return successResponse('Notification acknowledged.',{notificationId:id});
    } catch(error) { rethrowRecoveryError(error); }
  }
}

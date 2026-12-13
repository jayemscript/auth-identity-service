import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SecurityModule } from '../security';
import { EventsModule } from '../events/events.module';
import { RateLimiterModule } from '../rate-limiter';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { UserSessionGuard } from '../auth/guards/user-session.guard';
import { ChallengeController } from './controllers/challenge.controller';
import { AccountDeletionController } from './controllers/account-deletion.controller';
import { AccountRecoveryController } from './controllers/account-recovery.controller';
import { AccountUnlockController } from './controllers/account-unlock.controller';
import { EmailChangeController } from './controllers/email-change.controller';
import { PasswordResetController } from './controllers/password-reset.controller';
import { UsernameChangeController } from './controllers/username-change.controller';
import { OptionalUserSessionGuard } from './guards/optional-user-session.guard';
import { ActionTokenClaimService } from './services/action-token-claim.service';
import { AccountDeletionApplyService } from './services/account-deletion-apply.service';
import { AccountRecoveryApplyService } from './services/account-recovery-apply.service';
import { AccountUnlockApplyService } from './services/account-unlock-apply.service';
import { ChallengeCryptographyService } from './services/challenge-cryptography.service';
import { ChallengeIssueService } from './services/challenge-issue.service';
import { ChallengeStoreService } from './services/challenge-store.service';
import { ChallengeVerificationService } from './services/challenge-verification.service';
import { EmailChangeApplyService } from './services/email-change-apply.service';
import { EmailVerificationApplyService } from './services/email-verification-apply.service';
import { PasswordResetApplyService } from './services/password-reset-apply.service';
import { UsernameChangeApplyService } from './services/username-change-apply.service';
import { ChallengeOtpRepository } from './repositories/challenge-otp.repository';
import { PasswordlessAuthController } from '../auth/controllers/passwordless-auth.controller';
import { DeviceVerificationController } from '../auth/controllers/device-verification.controller';
import { ChallengePurposeLockService } from './services/challenge-purpose-lock.service';
import { MfaModule } from '../mfa/mfa.module';
import { MfaFactorController } from '../mfa/mfa-factor.controller';
import { MfaAuthController } from '../mfa/mfa-auth.controller';
import { TrustedDeviceController } from '../mfa/trusted-device.controller';
import { MfaPhoneManagementController, MfaPhoneSignInController } from '../mfa/mfa-phone.controller';
import { MfaPasskeyManagementController, MfaPasskeySignInController } from '../mfa/mfa-passkey.controller';
import { TotpRecoveryService } from '../mfa/totp-recovery.service';
import { TotpRecoveryChallengeController, TotpRecoveryConfirmController, TotpRecoveryNotificationsController } from './controllers/totp-recovery.controller';

@Module({
  imports: [AuthModule, SecurityModule, EventsModule, RateLimiterModule, MfaModule],
  controllers: [
    // Register the static totp-recovery routes before the generic :purpose challenge routes.
    TotpRecoveryChallengeController,
    ChallengeController,
    PasswordResetController,
    EmailChangeController,
    UsernameChangeController,
    AccountDeletionController,
    AccountRecoveryController,
    AccountUnlockController,
    PasswordlessAuthController,
    DeviceVerificationController,
    MfaFactorController,
    MfaAuthController,
    TrustedDeviceController,
    MfaPhoneManagementController,
    MfaPhoneSignInController,
    MfaPasskeyManagementController,
    MfaPasskeySignInController,
    TotpRecoveryConfirmController,
    TotpRecoveryNotificationsController,
  ],
  providers: [
    ApiKeyGuard,
    UserSessionGuard,
    OptionalUserSessionGuard,
    ChallengeCryptographyService,
    ChallengeStoreService,
    ChallengeOtpRepository,
    ChallengePurposeLockService,
    ChallengeIssueService,
    ChallengeVerificationService,
    ActionTokenClaimService,
    EmailVerificationApplyService,
    PasswordResetApplyService,
    EmailChangeApplyService,
    UsernameChangeApplyService,
    AccountDeletionApplyService,
    AccountRecoveryApplyService,
    AccountUnlockApplyService,
    TotpRecoveryService,
  ],
  exports: [EmailVerificationApplyService, ChallengeCryptographyService],
})
export class ChallengesModule {}

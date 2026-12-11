import { Module } from '@nestjs/common';
import { RegistrationController } from './controllers/registration.controller';
import { RegisterUserService } from './services/register-user.service';
import { CheckAppAccessService } from './services/check-app-access.service';
import { AppAccessController } from './controllers/app-access.controller';
import { ApiKeyGuard } from '../auth/guards/api-key.guard';
import { SecurityModule } from '../security';
import { EventsModule } from '../events/events.module';
import { AuthModule } from '../auth/auth.module';
import { ChallengesModule } from '../challenges';
import { IssuePhoneRegistrationService } from './services/issue-phone-registration.service';
import { CompletePhoneRegistrationService } from './services/complete-phone-registration.service';
import { UtilitiesController } from './controllers/utilities.controller';
import { GetEmailVerificationStatusService } from './services/get-email-verification-status.service';
import { GetAccountLockStatusService } from './services/get-account-lock-status.service';
import { GetAccountInfoService } from './services/get-account-info.service';

@Module({
  imports: [SecurityModule, EventsModule, AuthModule, ChallengesModule],
  controllers: [
    RegistrationController,
    AppAccessController,
    UtilitiesController,
  ],
  providers: [
    RegisterUserService,
    CheckAppAccessService,
    IssuePhoneRegistrationService,
    CompletePhoneRegistrationService,
    GetEmailVerificationStatusService,
    GetAccountLockStatusService,
    GetAccountInfoService,
    ApiKeyGuard,
  ],
})
export class IdentityModule {}

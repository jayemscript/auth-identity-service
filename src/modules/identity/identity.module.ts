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

@Module({
  imports: [SecurityModule, EventsModule, AuthModule, ChallengesModule],
  controllers: [
    RegistrationController,
    AppAccessController,
  ],
  providers: [
    RegisterUserService,
    CheckAppAccessService,
    ApiKeyGuard,
  ],
})
export class IdentityModule {}

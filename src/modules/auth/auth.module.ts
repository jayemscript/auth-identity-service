import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './controllers/auth.controller';
import { ApiKeyGuard } from './guards/api-key.guard';
import { LoginService } from './services/login.service';
import { VerifyTokenService } from './services/verify-token.service';
import { RefreshSessionService } from './services/refresh-session.service';
import { ListSessionsService } from './services/list-sessions.service';
import { RevokeSessionsService } from './services/revoke-sessions.service';
import { UserSessionGuard } from './guards/user-session.guard';
import { SessionsController } from './controllers/sessions.controller';
import { JwksController } from './controllers/jwks.controller';
import { SecurityModule } from '../security';
import { EventsModule } from '../events/events.module';

@Module({
  imports: [JwtModule.register({}), SecurityModule, EventsModule],
  controllers: [AuthController, SessionsController, JwksController],
  providers: [
    ApiKeyGuard,
    LoginService,
    VerifyTokenService,
    RefreshSessionService,
    ListSessionsService,
    RevokeSessionsService,
    UserSessionGuard,
  ],
  exports: [JwtModule],
})
export class AuthModule {}

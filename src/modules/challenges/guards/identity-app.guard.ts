import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Request } from 'express';
import { PolicyResolverService } from '../../policies';

type RequestWithCredential = Request & {
  applicationCredential?: { appId: string };
};

@Injectable()
export class IdentityAppGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly policies: PolicyResolverService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithCredential>();
    const appId = request.applicationCredential?.appId;
    if (!appId) throw new ForbiddenException('An app-scoped credential is required.');
    try {
      const policy = await this.policies.execute(this.dataSource.manager, appId);
      if (policy['identity.management'] !== true)
        throw new ForbiddenException('This operation is available only through the designated identity app.');
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new ServiceUnavailableException('App policy could not be checked. Try again shortly.');
    }
  }
}

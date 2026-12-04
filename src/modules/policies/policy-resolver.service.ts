import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { resolveEffectivePolicy } from '../apps/repositories/application-policy.repository';

type QueryManager = Pick<EntityManager, 'query'>;

@Injectable()
export class PolicyResolverService {
  async execute(manager: QueryManager, applicationId: string) {
    return resolveEffectivePolicy(manager, applicationId);
  }
}

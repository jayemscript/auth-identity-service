import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { ActionTokenClaim, ChallengeOperation, TokenChallenge, VerifiedChallenge } from '../challenge.types';

const MAX_MEMORY_ENTRIES = 10_000;

interface ActionEntry {
  digest: string;
  claim: ActionTokenClaim;
}

/** Short lived token proofs and all action tokens are process-local by design. */
@Injectable()
export class ChallengeStoreService {
  private readonly proofs = new Map<string, TokenChallenge>();
  private readonly actions = new Map<string, ActionEntry>();
  private readonly proofIdsBySubject = new Map<string, Set<string>>();
  private readonly actionIdsBySubject = new Map<string, Set<string>>();

  issueToken(input: TokenChallenge): string {
    this.invalidate(input.appId, input.purpose, input.userId, input.target);
    if (this.size() >= MAX_MEMORY_ENTRIES) this.prune(Date.now());
    if (this.size() >= MAX_MEMORY_ENTRIES)
      throw new ServiceUnavailableException('Challenge memory is at capacity. Try again shortly.');
    this.proofs.set(input.id, { ...input });
    this.index(this.proofIdsBySubject, input.id, subjectKey(input));
    return input.id;
  }

  verifyToken(input: {
    id: string;
    appId: string;
    purpose: string;
    digest: string;
    sessionId?: string;
    target?: string;
    deviceBinding?: { deviceDigest: string | null };
    now: number;
  }): VerifiedChallenge | undefined {
    const entry = this.proofs.get(input.id);
    if (!entry || entry.expiresAt <= input.now || entry.appId !== input.appId ||
      entry.purpose !== input.purpose || entry.decoy ||
      (input.target !== undefined && entry.target !== input.target) ||
      (entry.sessionId && entry.sessionId !== input.sessionId) ||
      (input.deviceBinding && (entry.data.deviceDigest ?? null) !== input.deviceBinding.deviceDigest)) return undefined;
    if (!safeDigestEqual(entry.proofDigest, input.digest)) {
      entry.attempts += 1;
      if (entry.attempts >= entry.maxAttempts) this.removeProof(entry.id, entry);
      return undefined;
    }
    this.removeProof(entry.id, entry);
    return { operation: operationFrom(entry), expiresAt: entry.expiresAt };
  }

  saveAction(input: {
    id: string;
    digest: string;
    operation: ChallengeOperation;
    expiresAt: number;
  }): void {
    if (this.size() >= MAX_MEMORY_ENTRIES) this.prune(Date.now());
    if (this.size() >= MAX_MEMORY_ENTRIES)
      throw new ServiceUnavailableException('Challenge memory is at capacity. Try again shortly.');
    const previous = this.actions.get(input.id);
    if (previous) this.removeAction(input.id, previous);
    this.actions.set(input.id, {
      digest: input.digest,
      claim: { ...input.operation, expiresAt: input.expiresAt },
    });
    this.index(this.actionIdsBySubject, input.id, subjectKey(input.operation));
  }

  claimAction(input: {
    id: string;
    appId: string;
    purpose: string;
    digest: string;
    sessionId?: string;
    deviceBinding?: { deviceDigest: string | null };
    now: number;
  }): ActionTokenClaim | undefined {
    const entry = this.actions.get(input.id);
    if (!entry || entry.claim.expiresAt <= input.now || entry.claim.appId !== input.appId ||
      entry.claim.purpose !== input.purpose || !safeDigestEqual(entry.digest, input.digest) ||
      (entry.claim.sessionId && entry.claim.sessionId !== input.sessionId) ||
      (input.deviceBinding && (entry.claim.data.deviceDigest ?? null) !== input.deviceBinding.deviceDigest)) return undefined;
    this.removeAction(input.id, entry);
    return { ...entry.claim, data: { ...entry.claim.data } };
  }

  invalidate(appId: string, purpose: string, userId: string | null, target?: string | null): void {
    const key = subjectKey({ appId, purpose, userId, target: target ?? null });
    for (const id of this.proofIdsBySubject.get(key) ?? []) this.proofs.delete(id);
    for (const id of this.actionIdsBySubject.get(key) ?? []) this.actions.delete(id);
    this.proofIdsBySubject.delete(key);
    this.actionIdsBySubject.delete(key);
  }

  findProofOperation(input: { id: string; appId: string; purpose: string }): ChallengeOperation | undefined {
    const entry = this.proofs.get(input.id);
    if (!entry || entry.appId !== input.appId || entry.purpose !== input.purpose) return undefined;
    return operationFrom(entry);
  }

  findActionOperation(input: { id: string; appId: string; purpose: string }): ActionTokenClaim | undefined {
    const entry = this.actions.get(input.id);
    if (!entry || entry.claim.appId !== input.appId || entry.claim.purpose !== input.purpose)
      return undefined;
    return { ...entry.claim, data: { ...entry.claim.data } };
  }

  private prune(now: number): void {
    for (const [id, entry] of this.proofs)
      if (entry.expiresAt <= now) this.removeProof(id, entry);
    for (const [id, entry] of this.actions)
      if (entry.claim.expiresAt <= now) this.removeAction(id, entry);
  }

  private size(): number { return this.proofs.size + this.actions.size; }

  private index(index: Map<string, Set<string>>, id: string, key: string): void {
    const ids = index.get(key) ?? new Set<string>();
    ids.add(id);
    index.set(key, ids);
  }

  private removeProof(id: string, entry: TokenChallenge): void {
    this.proofs.delete(id);
    this.removeIndex(this.proofIdsBySubject, id, subjectKey(entry));
  }

  private removeAction(id: string, entry: ActionEntry): void {
    this.actions.delete(id);
    this.removeIndex(this.actionIdsBySubject, id, subjectKey(entry.claim));
  }

  private removeIndex(index: Map<string, Set<string>>, id: string, key: string): void {
    const ids = index.get(key);
    ids?.delete(id);
    if (ids?.size === 0) index.delete(key);
  }
}

function subjectKey(subject: { appId: string; purpose: string; userId: string | null; target?: string | null }): string {
  const subjectId = subject.purpose === 'invitation' ? subject.target : subject.userId;
  return `${subject.appId}\u0000${subject.purpose}\u0000${subjectId ?? ''}`;
}

function operationFrom(entry: TokenChallenge): ChallengeOperation {
  return {
    purpose: entry.purpose,
    appId: entry.appId,
    userId: entry.userId,
    recipientEmail: entry.recipientEmail,
    credentialVersion: entry.credentialVersion,
    sessionId: entry.sessionId,
    target: entry.target,
    data: { ...entry.data },
    decoy: entry.decoy,
  };
}

function safeDigestEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return leftBuffer.length === rightBuffer.length && leftBuffer.length > 0 &&
    timingSafeEqual(leftBuffer, rightBuffer);
}

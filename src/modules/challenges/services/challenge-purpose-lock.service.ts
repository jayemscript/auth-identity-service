import { Injectable } from '@nestjs/common';

/** Serializes challenge issue, verify, and completion for one app/purpose within this process. */
@Injectable()
export class ChallengePurposeLockService {
  private readonly tails = new Map<string, Promise<void>>();

  async run<T>(appId: string, purpose: string, task: () => Promise<T>): Promise<T> {
    const key = `${appId}\u0000${purpose}`;
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => gate);
    this.tails.set(key, tail);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}

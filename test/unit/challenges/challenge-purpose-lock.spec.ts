import { ChallengePurposeLockService } from '../../../src/modules/challenges/services/challenge-purpose-lock.service';

describe('ChallengePurposeLockService', () => {
  it('serializes issue, verify, and completion for the same app and purpose', async () => {
    const lock = new ChallengePurposeLockService();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

    const first = lock.run('app-a', 'passwordless-login', async () => {
      order.push('issue-start');
      await firstGate;
      order.push('issue-end');
    });
    const second = lock.run('app-a', 'passwordless-login', async () => {
      order.push('verify');
    });
    const otherPurpose = lock.run('app-a', 'device-verification', async () => {
      order.push('other-purpose');
    });

    await otherPurpose;
    expect(order).toEqual(['issue-start', 'other-purpose']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['issue-start', 'other-purpose', 'issue-end', 'verify']);
  });
});

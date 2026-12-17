/** In-process per-PR lock so decision-apply and a full round never run two CLIs for the same key. */

const locks = new Map<string, Promise<void>>();

export type CareAgentLockRelease = () => void;

/** Returns a release fn when the key is free; null when another agent already holds it. */
export function tryAcquireCareAgentLock(prKey: string): CareAgentLockRelease | null {
  if (locks.has(prKey)) {
    return null;
  }
  let release!: CareAgentLockRelease;
  const held = new Promise<void>((resolve) => {
    release = () => {
      if (locks.get(prKey) === held) {
        locks.delete(prKey);
      }
      resolve();
    };
  });
  locks.set(prKey, held);
  return release;
}

export function resetCareAgentLocksForTests(): void {
  locks.clear();
}

export function isCareAgentLockedForTests(prKey: string): boolean {
  return locks.has(prKey);
}

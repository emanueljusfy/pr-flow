/** In-process per-PR lock so decision-apply and a full round never run two CLIs for the same key. */

/** On globalThis: decision-apply (app bundle) and cron rounds (instrumentation bundle) must share it. */
const globalKey = "__prFlowCareAgentLocks" as const;
type GlobalWithCareLocks = typeof globalThis & { [globalKey]?: Map<string, Promise<void>> };

function lockMap(): Map<string, Promise<void>> {
  const scope = globalThis as GlobalWithCareLocks;
  scope[globalKey] ??= new Map();
  return scope[globalKey];
}

export type CareAgentLockRelease = () => void;

/** Returns a release fn when the key is free; null when another agent already holds it. */
export function tryAcquireCareAgentLock(prKey: string): CareAgentLockRelease | null {
  const locks = lockMap();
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
  lockMap().clear();
}

export function isCareAgentLockedForTests(prKey: string): boolean {
  return lockMap().has(prKey);
}

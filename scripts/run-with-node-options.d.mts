export const DEFAULT_MAX_OLD_SPACE_SIZE_MB: string;

export function readHeapSizeFromEnvFile(root: string): string | undefined;

export function buildNodeOptions(env?: NodeJS.Dict<string>): string;

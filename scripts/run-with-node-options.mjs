#!/usr/bin/env node
/**
 * Ensures NODE_OPTIONS has --experimental-sqlite and a heap cap before Next starts.
 * Next.js `next dev` otherwise raises --max-old-space-size to ~50% of host RAM.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as z from "zod";

export const DEFAULT_MAX_OLD_SPACE_SIZE_MB = "12288";

const heapMbSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, "PR_FLOW_MAX_OLD_SPACE_SIZE must be a positive integer (MB)");

function hasFlag(tokens, names) {
  return tokens.some((token) => names.some((name) => token === name || token.startsWith(`${name}=`)));
}

export function readHeapSizeFromEnvFile(root) {
  const file = path.join(root, ".env");
  if (!fs.existsSync(file)) return undefined;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq).trim() !== "PR_FLOW_MAX_OLD_SPACE_SIZE") continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return undefined;
}

export function buildNodeOptions(env = process.env) {
  const tokens = (env.NODE_OPTIONS ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!tokens.includes("--experimental-sqlite")) {
    tokens.push("--experimental-sqlite");
  }

  if (!hasFlag(tokens, ["--max-old-space-size", "--max_old_space_size"])) {
    const raw = env.PR_FLOW_MAX_OLD_SPACE_SIZE?.trim() || DEFAULT_MAX_OLD_SPACE_SIZE_MB;
    const parsed = heapMbSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`PR_FLOW_MAX_OLD_SPACE_SIZE must be a positive integer (MB), got: ${raw}`);
    }
    tokens.push(`--max-old-space-size=${parsed.data}`);
  }

  return tokens.join(" ");
}

function resolveCommand(command, root) {
  if (command === "next") {
    return path.join(root, "node_modules", ".bin", "next");
  }
  return command;
}

function run() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error("Usage: node scripts/run-with-node-options.mjs <command> [args...]");
    process.exit(1);
  }

  const env = { ...process.env };
  if (!env.PR_FLOW_MAX_OLD_SPACE_SIZE?.trim()) {
    const fromFile = readHeapSizeFromEnvFile(root);
    if (fromFile) env.PR_FLOW_MAX_OLD_SPACE_SIZE = fromFile;
  }

  const [command, ...commandArgs] = args;
  const child = spawn(resolveCommand(command, root), commandArgs, {
    cwd: root,
    env: {
      ...env,
      NODE_OPTIONS: buildNodeOptions(env)
    },
    stdio: "inherit"
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (!child.killed) child.kill(signal);
    });
  }

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  run();
}

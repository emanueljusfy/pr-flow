import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { agentProcessEnv } from "@/modules/pr-ai-review/lib/agent-env";

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;

export type CommandRunnerOptions = {
  cwd?: string;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  /** When set, streams stdout/stderr chunks as they arrive using spawn. */
  onChunk?: (chunk: string, stream: "stdout" | "stderr") => void;
};

export type CommandRunner = (
  command: string,
  args: string[],
  options?: CommandRunnerOptions
) => Promise<{ stdout: string; stderr: string; code: number }>;

function runStreaming(
  command: string,
  args: string[],
  options: CommandRunnerOptions
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: (options.env as NodeJS.ProcessEnv | undefined) ?? agentProcessEnv(),
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const timer =
      typeof options.timeoutMs === "number" && options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill("SIGTERM");
          }, options.timeoutMs)
        : null;

    const finish = (result: { stdout: string; stderr: string; code: number }) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      resolve(result);
    };

    const append = (current: string, chunk: string): string =>
      current.length >= MAX_OUTPUT_BYTES ? current : current + chunk.slice(0, MAX_OUTPUT_BYTES - current.length);

    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout = append(stdout, chunk);
      try {
        options.onChunk?.(chunk, "stdout");
      } catch {
        // Callback errors must not abort the child process.
      }
    });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = append(stderr, chunk);
      try {
        options.onChunk?.(chunk, "stderr");
      } catch {
        // Callback errors must not abort the child process.
      }
    });

    child.on("error", (error: NodeJS.ErrnoException) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      if (error.code === "ENOENT") {
        const missing = new Error(`command_not_found:${command}`);
        (missing as Error & { reason: string }).reason = "agent_not_found";
        reject(missing);
        return;
      }
      resolve({ stdout, stderr: stderr || error.message, code: 1 });
    });

    child.on("close", (code, signal) => {
      const exitCode = typeof code === "number" ? code : timedOut || signal === "SIGTERM" ? 124 : 1;
      finish({ stdout, stderr, code: exitCode });
    });
  });
}

export async function defaultCommandRunner(
  command: string,
  args: string[],
  options?: CommandRunnerOptions
): Promise<{ stdout: string; stderr: string; code: number }> {
  if (options?.onChunk) {
    return runStreaming(command, args, options);
  }
  try {
    const result = await execFileAsync(command, args, {
      cwd: options?.cwd,
      timeout: options?.timeoutMs,
      env: (options?.env as NodeJS.ProcessEnv | undefined) ?? agentProcessEnv(),
      maxBuffer: MAX_OUTPUT_BYTES
    });
    return { stdout: result.stdout, stderr: result.stderr, code: 0 };
  } catch (error) {
    const err = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      killed?: boolean;
      signal?: string;
    };

    if (err.code === "ENOENT") {
      const missing = new Error(`command_not_found:${command}`);
      (missing as Error & { reason: string }).reason = "agent_not_found";
      throw missing;
    }

    const code =
      typeof err.code === "number"
        ? err.code
        : err.killed || err.signal === "SIGTERM"
          ? 124
          : 1;

    return {
      stdout: typeof err.stdout === "string" ? err.stdout : "",
      stderr: typeof err.stderr === "string" ? err.stderr : err.message,
      code
    };
  }
}

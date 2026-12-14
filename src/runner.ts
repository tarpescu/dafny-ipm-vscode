import { spawn } from "node:child_process";
import { AnalysisResult, clean, parseConditionsOutput } from "./parser";

export interface Invocation {
  command: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
}

// Run the non-interactive Python backend once and collect all {:ipm} verification
// conditions with their (line, column) positions. Never prompts for user input.
export function runAnalysis(
  processSpec: Invocation,
  timeout: number,
  signal: AbortSignal,
  onOutput?: (chunk: string) => void,
): Promise<AnalysisResult> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(processSpec.command, processSpec.args, {
      cwd: processSpec.cwd,
      env: processSpec.env,
      windowsHide: true,
      stdio: "pipe",
    });

    let stdout = "";
    let diagnostic = "";
    let finished = false;
    let failure: Error | undefined;
    let killTimer: NodeJS.Timeout | undefined;

    function abortProcess(error: Error) {
      failure ??= error;
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {
        // ignore
      }
      killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }, 2000);
    }

    const onAbort = () => abortProcess(new Error("Analiză anulată."));
    const timer = setTimeout(
      () => abortProcess(new Error("Backendul IPM nu a răspuns la timp.")),
      timeout,
    );

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
      diagnostic = (diagnostic + chunk).slice(-4000);
      onOutput?.(chunk);
    });

    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      diagnostic = (diagnostic + chunk).slice(-4000);
      onOutput?.(chunk);
    });

    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "EOF") {
        abortProcess(error);
      }
    });

    child.on("error", error => {
      failure ??= error;
    });

    child.on("close", code => {
      finished = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      signal.removeEventListener("abort", onAbort);

      if (failure) {
        reject(failure);
        return;
      }

      const parsed = parseConditionsOutput(stdout);
      if (code === 0 && parsed) {
        resolve(parsed);
        return;
      }

      const tail = clean(diagnostic).trim().slice(-1000);
      if (code !== 0) {
        reject(new Error(`Backendul IPM s-a oprit cu codul ${code ?? "necunoscut"}.\n${tail}`));
        return;
      }
      reject(new Error(`Backendul IPM nu a returnat rezultatul JSON cu condițiile {:ipm}.\n${tail}`));
    });

    signal.addEventListener("abort", onAbort, { once: true });

    // Deliver input payload (if any) and close stdin immediately — non-interactive!
    if (processSpec.input) {
      child.stdin.end(processSpec.input);
    } else {
      child.stdin.end();
    }
  });
}

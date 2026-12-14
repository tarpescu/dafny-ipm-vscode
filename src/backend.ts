import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { AnalysisResult } from "./parser";
import { Invocation, runAnalysis } from "./runner";

export interface BackendOptions {
  localBackendPath: string;
  pythonScriptsDir?: string;
  extensionPath?: string;
  dockerCommand: string;
  container: string;
  prototypeDir: string;
  timeoutMs: number;
  noSolve?: boolean;
}

const OVERLAY_SCRIPTS = ["dafny-incipm.py", "smtinc.py", "ipm_locations.py"] as const;

export function resolvePythonScriptsDir(configured = "", extensionPath = ""): string {
  const candidates: string[] = [];
  if (configured.trim()) candidates.push(configured.trim());
  if (extensionPath) candidates.push(resolve(extensionPath, "..", "aipmda-work"));

  for (const dir of candidates) {
    if (OVERLAY_SCRIPTS.every(name => existsSync(join(dir, name)))) {
      return dir;
    }
  }
  return "";
}

export function localAnalysisCommand(
  localPath: string,
  sourcePath: string,
  scriptsDir = "",
  noSolve = false,
): Invocation {
  const bin = join(localPath, "venv", "Scripts");
  const scriptPath = scriptsDir ? join(scriptsDir, "dafny-incipm.py") : join(localPath, "workdir", "dafny-incipm.py");
  const args = ["-u", scriptPath, "--dump-json"];
  if (noSolve) args.push("--no-solve");
  args.push(basename(sourcePath));
  return {
    command: join(bin, "python.exe"),
    args,
    cwd: dirname(sourcePath),
    env: { ...process.env, PATH: bin + delimiter + (process.env.PATH ?? ""), PYTHONUTF8: "1" },
  };
}

async function runningContainer(config: BackendOptions, signal: AbortSignal): Promise<string> {
  if (config.container) return config.container;
  try {
    const info = await promisify(execFile)(
      config.dockerCommand,
      ["inspect", "--type", "container", "--format", "{{.State.Running}}", "ipm-work"],
      { signal, windowsHide: true, timeout: 4000 },
    );
    return info.stdout.trim() === "true" ? "ipm-work" : "";
  } catch {
    signal.throwIfAborted();
    return "";
  }
}

async function buildDockerInvocation(
  source: string,
  config: BackendOptions,
  container: string,
  scriptsDir: string,
): Promise<Invocation> {
  const extraFlags = config.noSolve ? " --no-solve" : "";
  const lines: string[] = [Buffer.from(source, "utf8").toString("base64")];

  let shellScript: string;
  if (scriptsDir) {
    // Stage the local modified Python scripts alongside proof.dfy in a temp dir
    // and reuse dafny-ipm.yaml from the container's prototypeDir — no Docker rebuild needed.
    for (const file of OVERLAY_SCRIPTS) {
      const content = await readFile(join(scriptsDir, file));
      lines.push(content.toString("base64"));
    }
    shellScript = [
      "set -eu",
      "d=$(mktemp -d)",
      'trap \'rm -rf "$d"\' EXIT',
      'IFS= read -r b_dfy && printf %s "$b_dfy" | base64 -d > "$d/proof.dfy"',
      'IFS= read -r b_main && printf %s "$b_main" | base64 -d > "$d/dafny-incipm.py"',
      'IFS= read -r b_smt && printf %s "$b_smt" | base64 -d > "$d/smtinc.py"',
      'IFS= read -r b_loc && printf %s "$b_loc" | base64 -d > "$d/ipm_locations.py"',
      'ln -sf "$(pwd)/dafny-ipm.yaml" "$d/dafny-ipm.yaml"',
      `python -u "$d/dafny-incipm.py" --dump-json${extraFlags} "$d/proof.dfy"`,
    ].join("\n");
  } else {
    shellScript = [
      "set -eu",
      "d=$(mktemp -d)",
      'trap \'rm -rf "$d"\' EXIT',
      'IFS= read -r b_dfy && printf %s "$b_dfy" | base64 -d > "$d/proof.dfy"',
      `python -u dafny-incipm.py --dump-json${extraFlags} "$d/proof.dfy"`,
    ].join("\n");
  }

  const input = lines.join("\n") + "\n";

  if (container) {
    return {
      command: config.dockerCommand,
      args: ["exec", "-i", "-w", config.prototypeDir, container, "sh", "-c", shellScript],
      input,
    };
  }

  return {
    command: config.dockerCommand,
    args: [
      "run",
      "--rm",
      "--interactive",
      "--pull=never",
      "--workdir",
      config.prototypeDir,
      "aipmda",
      "sh",
      "-c",
      shellScript,
    ],
    input,
  };
}

// Run the non-interactive backend on the current editor source (as written, no body
// emptying and no tactic replay) and return all {:ipm} verification conditions.
export async function analyzeFile(
  source: string,
  config: BackendOptions,
  signal: AbortSignal,
  onOutput?: (chunk: string) => void,
): Promise<AnalysisResult> {
  const scriptsDir = resolvePythonScriptsDir(config.pythonScriptsDir ?? "", config.extensionPath ?? "");

  if (config.localBackendPath) {
    const session = await mkdtemp(join(tmpdir(), "dafny-ipm-"));
    try {
      const path = join(session, "proof.dfy");
      await writeFile(path, source, "utf8");
      const invocation = localAnalysisCommand(config.localBackendPath, path, scriptsDir, Boolean(config.noSolve));
      return await runAnalysis(invocation, config.timeoutMs, signal, onOutput);
    } finally {
      await rm(session, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }

  const container = await runningContainer(config, signal);
  const invocation = await buildDockerInvocation(source, config, container, scriptsDir);
  return runAnalysis(invocation, config.timeoutMs, signal, onOutput);
}

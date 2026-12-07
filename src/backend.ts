import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { promisify } from "node:util";
import { IpmLemma, extractTactics, withEmptyBody } from "./proofScript";
import { Invocation, runProof } from "./runner";

export interface BackendOptions {
  localBackendPath: string;
  dockerCommand: string;
  container: string;
  prototypeDir: string;
  timeoutMs: number;
}

export function sessionCommand(localPath: string, source: string, terminal: boolean, docker = "docker"): Invocation {
  if (localPath) {
    const bin = join(localPath, "venv", "Scripts");
    return {
      command: join(bin, "python.exe"), args: ["-u", join(localPath, "workdir", "dafny-incipm.py"), basename(source)],
      cwd: dirname(source), env: { ...process.env, PATH: bin + delimiter + (process.env.PATH ?? ""), PYTHONUTF8: "1" },
    };
  }
  // Docker parses --mount as CSV, including quotes in paths with commas.
  const mount = 'type=bind,"source=' + source.replaceAll('"', '""') + '",target=/mnt/input.dfy,readonly';
  return { command: docker, args: ["run", "--rm", "--interactive", ...(terminal ? ["--tty"] : []),
    "--pull=never", "--workdir", "/app/workdir", "--mount", mount, "aipmda", "sh", "-c",
    "cp /mnt/input.dfy /tmp/proof.dfy && exec python -u /app/workdir/dafny-incipm.py /tmp/proof.dfy"] };
}

async function runningContainer(config: BackendOptions, signal: AbortSignal): Promise<string> {
  if (config.container) return config.container;
  // Also support the running ipm-work container used by prototype/hover.
  try {
    const info = await promisify(execFile)(config.dockerCommand, ["inspect", "--type", "container", "--format", "{{.State.Running}}", "ipm-work"],
      { signal, windowsHide: true, timeout: 4000 });
    return info.stdout.trim() === "true" ? "ipm-work" : "";
  } catch {
    signal.throwIfAborted();
    return "";
  }
}

export async function replay(source: string, lemma: IpmLemma, config: BackendOptions, signal: AbortSignal,
  onOutput?: (chunk: string) => void) {
  const steps = extractTactics(source, lemma);
  const empty = withEmptyBody(source, lemma);
  const container = config.localBackendPath ? "" : await runningContainer(config, signal);
  if (container) {
    // Stage the editor buffer inside the container. An existing /work bind mount
    // is optional. The source is data on stdin, never part of the shell command.
    const script = [
      'set -eu', 'd=$(mktemp -d)', 'trap \'rm -rf "$d"\' EXIT',
      'IFS= read -r payload', 'printf %s "$payload" | base64 -d > "$d/proof.dfy"',
      'python -u dafny-incipm.py "$d/proof.dfy"',
    ].join("\n");
    return runProof({ command: config.dockerCommand, args: ["exec", "-i", "-w", config.prototypeDir, container, "sh", "-c", script],
      input: Buffer.from(empty).toString("base64") + "\n" }, steps, config.timeoutMs, signal, onOutput);
  }

  const session = await mkdtemp(join(tmpdir(), "dafny-ipm-"));
  try {
    const path = join(session, "proof.dfy");
    await writeFile(path, empty, "utf8");
    return await runProof(sessionCommand(config.localBackendPath, path, false, config.dockerCommand), steps, config.timeoutMs, signal, onOutput);
  } finally {
    await rm(session, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

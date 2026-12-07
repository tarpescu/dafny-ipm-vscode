import { spawn } from "node:child_process";
import { ACTIVE_PROMPT, clean, parseFinalProof, parseGoalList, parseLastState, ProofState, waitingForInput } from "./parser";
import { TacticStep } from "./proofScript";

export interface Invocation {
  command: string;
  args: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string;
}

export interface RunResult {
  initial: ProofState | null;
  steps: { step: TacticStep; state: ProofState | null }[];
  finished: boolean;
}

export function runProof(processSpec: Invocation, tactics: TacticStep[], timeout: number, signal: AbortSignal,
  onOutput?: (chunk: string) => void): Promise<RunResult> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(processSpec.command, processSpec.args, {
      cwd: processSpec.cwd, env: processSpec.env, windowsHide: true, stdio: "pipe",
    });
    const result: RunResult = { initial: null, steps: [], finished: false };
    let sent = 0;
    let readingList = false;
    let stopping = false;
    let failure: Error | undefined;
    let turn = "";
    let diagnostic = "";
    let timer: NodeJS.Timeout;
    let killTimer: NodeJS.Timeout;

    function stop(error?: Error) {
      if (error) failure ??= error;
      if (stopping) return;
      stopping = true;
      clearTimeout(timer);
      if (child.stdin.writable) child.stdin.end(":quit\n");
      // Give the REPL a chance to release Dafny, Boogie and the session directory.
      killTimer = setTimeout(() => child.kill(), 2500);
    }
    const abort = () => stop(new Error("Sesiune anulată."));
    const armTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop(new Error("Backendul IPM nu a răspuns la timp.")), timeout);
    };
    function send(line: string) {
      turn = "";
      child.stdin.write(line + "\n");
      armTimer();
    }
    function receive(text: string) {
      onOutput?.(text);
      diagnostic = (diagnostic + text).slice(-3000);
      if (stopping) return;
      turn += text;
      if (!waitingForInput(turn)) return;
      const output = clean(turn);
      // A redraw of the previous prompt is not an answer to a new command.
      if (!output.includes("current goal:")) return;
      const problem = output.match(/^(?:Error while processing file:|\[.*?\] Error:|Traceback \(most recent call last\):|Error:).+$/m);
      if (problem) { stop(new Error(problem[0])); return; }
      if (!readingList && output.includes(ACTIVE_PROMPT)) {
        readingList = true;
        send(":show");
        return;
      }
      const state = readingList ? parseGoalList(output) : parseLastState(output);
      readingList = false;
      if (!state) { stop(new Error("Backendul nu a returnat starea obiectivelor.")); return; }
      if (sent === 0) result.initial = state;
      else result.steps.push({ step: tactics[sent - 1], state });
      if (sent === tactics.length) stop();
      else send(tactics[sent++].tactic);
    }

    child.stdout.setEncoding("utf8").on("data", receive);
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      onOutput?.(text);
      diagnostic = (diagnostic + text).slice(-3000);
    });
    child.stdin.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE" && error.code !== "EOF") stop(error);
    });
    child.on("error", error => { failure ??= error; });
    child.on("close", code => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal.removeEventListener("abort", abort);
      if (!failure && !stopping && code === 0 && parseFinalProof(turn) !== null) {
        result.finished = true;
        if (sent) result.steps.push({ step: tactics[sent - 1], state: null });
      } else if (!failure && (!stopping || code !== 0)) {
        const where = sent ? " după linia " + (tactics[sent - 1].line + 1) : "";
        failure = new Error("Backendul s-a oprit" + where + ".\n" + clean(diagnostic).trim().slice(-1000));
      }
      if (failure) reject(failure);
      else resolve(result);
    });
    signal.addEventListener("abort", abort, { once: true });
    armTimer();
    if (processSpec.input) child.stdin.write(processSpec.input);
  });
}

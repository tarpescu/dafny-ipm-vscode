import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { replay } from "../backend";
import { renderSnapshot } from "../navigatorView";
import { parseGoalList, ProofState } from "../parser";
import { extractTactics, findIpmLemma, withEmptyBody } from "../proofScript";
import { runProof } from "../runner";
import { buildTimeline, diffHypotheses, stepAtLine } from "../timeline";

const example = readFileSync(join(__dirname, "../../examples/example1.dfy"), "utf8");
const lemma = findIpmLemma(example)!;
const tactics = extractTactics(example, lemma);
const state = (count: number, hypotheses: string[] = []): ProofState => ({
  goalsRemaining: count, hypotheses, goal: "G", otherGoals: Array.from({ length: count - 1 }, (_, i) => "Goal " + (i + 2) + ": G"),
});

test("generated Dafny proof replays as case and two bare assertions at their original lines", () => {
  assert.equal(lemma.name, "m");
  assert.equal(tactics.length, 3);
  assert.match(tactics[0].tactic, /^case .*% 2 == 0/);
  for (const step of tactics.slice(1)) {
    assert.match(step.tactic, /^assert /);
    assert.doesNotMatch(step.tactic, /by|[{}]/);
    assert.match(example.split("\n")[step.line], /assert /);
  }
  assert.equal(withEmptyBody(example, lemma).split("\n").length, example.split("\n").length);
});

test("comments, strings, multiline and nested proof blocks", () => {
  const source = '/* {:ipm} /* { */ } */\nlemma m(s:string)\n ensures {:ipm} s != "{"\n{\n assert\n s != ";}" by { /* ok */ }\n}';
  const target = findIpmLemma(source)!;
  assert.equal(target.ipmLine, 2);
  assert.deepEqual(extractTactics(source, target), [{ line: 4, tactic: 'assert s != ";}"' }]);
  const unsupported = source.replace("/* ok */", "assert true;");
  assert.throws(() => extractTactics(unsupported, findIpmLemma(unsupported)!), /linia 5/);
});

test(":show uses the full goal list before the active-only redraw", () => {
  const section = "current goal:\nhypotheses\n   A\ngoal\n   G\n";
  const raw = "2 goal(s) remaining\n" + section + "Goal 2: G\n=== Working on proof index: 0 ===\n" +
    "1 goal(s) remaining\n" + section + "[Fallback] Switching to standard input\nEnter a tactic:";
  assert.deepEqual(parseGoalList(raw), state(2, ["A"]));
});

test("set literals and later specifications stay in the staged copy", () => {
  const source = "lemma m(x:int)\n ensures {:ipm} x in {0, 1}\n ensures x >= 0\n{ assert x >= 0; }";
  const target = findIpmLemma(source)!;
  assert.equal(target.firstLine, 3);
  assert.match(withEmptyBody(source, target), /x in \{0, 1\}/);
  assert.deepEqual(extractTactics(source, target), [{ line: 3, tactic: "assert x >= 0" }]);
});

test("successive contexts, branch navigation and completion", () => {
  assert.deepEqual(diffHypotheses(["A", "B"], ["B", "C", "C"]), { removed: ["A"], added: ["C"] });
  const states = [state(2, ["even"]), state(1, ["odd"]), null];
  const trace = buildTimeline(lemma, { initial: state(1), steps: tactics.map((step, i) => ({ step, state: states[i] })), finished: true });
  assert.deepEqual(trace.branches.map(b => b.firstActive), [0, 1, 2]);
  assert.equal(stepAtLine(trace.frames, tactics[1].line), 2);
  assert.deepEqual(trace.frames[2].changes, { added: ["odd"], removed: ["even"] });
  assert.deepEqual(trace.frames[3].active, []);
  const view = renderSnapshot(trace, 2, "<proof>.dfy");
  assert.match(view, /&lt;proof&gt;\.dfy/);
  assert.match(view, /data-status="closed"/);
  assert.match(view, /data-key="branch-2" data-step="2"/);
  assert.match(view, /1 obiectiv deschis/);
  assert.match(renderSnapshot(trace, 3, "proof.dfy"), /0 obiective deschise/);
});

test("incomplete scripts stay open and nested case splits keep their parents", () => {
  const trace = buildTimeline(lemma, { initial: state(1), steps: [
    { step: { line: 4, tactic: "case (p)" }, state: state(2, ["p"]) },
    { step: { line: 5, tactic: "case (q)" }, state: state(3, ["p", "q"]) },
  ], finished: false });
  assert.deepEqual(trace.branches.map(b => b.parent), [null, 0, 0, 1, 1]);
  assert.ok(trace.frames[2].pending.includes(2));
  assert.match(renderSnapshot(trace, 2, "m.dfy"), /3 obiective deschise/);
});

test("backend exit without a completed proof never closes a goal", async () => {
  await assert.rejects(runProof({ command: process.execPath, args: ["-e", "process.exit(1)"] },
    [], 3000, new AbortController().signal), /Backendul s-a oprit/);
});

test("a case split solved immediately records both closed branches", () => {
  const trace = buildTimeline(lemma, { initial: state(1), finished: true,
    steps: [{ step: { line: 4, tactic: "case ((x > 0))" }, state: null }] });
  assert.deepEqual(trace.branches.map(b => b.label), ["m", "x > 0", "!(x > 0)"]);
  assert.deepEqual(trace.frames[1].active, []);
  assert.deepEqual(trace.frames[1].pending, []);
});

test("partial and automatically discharged sessions are distinguished", async () => {
  const prompt = "Enter a tactic (e.g., assert <expression>, :help, :quit): ";
  const shown = "1 goal(s) remaining\ncurrent goal:\nhypotheses\ngoal\n   G\n" + prompt;
  const partial = "process.stdout.write(" + JSON.stringify(shown) + "); process.stdin.once('data', d => process.exit(d.toString().trim() === ':quit' ? 0 : 1));";
  const complete = "console.log('Proof 0 of G:\\n');";
  const play = (script: string) => runProof({ command: process.execPath, args: ["-e", script] }, [], 4000, new AbortController().signal);
  assert.equal((await play(partial)).finished, false);
  assert.equal((await play(complete)).finished, true);
});

const native = process.env.DAFNY_IPM_TEST_BACKEND;
test("real reference backend replays the parity proof", { skip: !native }, async () => {
  const run = await replay(example, lemma, { localBackendPath: native!, dockerCommand: "docker",
    container: "", prototypeDir: "/app/workdir", timeoutMs: 60000 }, new AbortController().signal);
  const trace = buildTimeline(lemma, run);
  assert.equal(run.finished, true);
  assert.deepEqual(trace.frames.map(f => f.state?.goalsRemaining ?? 0), [1, 2, 1, 0]);
  assert.ok(trace.frames[2].changes.added.length);
  assert.ok(trace.frames[2].changes.removed.length);
});

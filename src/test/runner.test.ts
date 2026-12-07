import { strict as assert } from "node:assert";
import { resolve } from "node:path";
import { test } from "node:test";
import { runProof } from "../runner";

test("the original IPM prompt handles redraws and split output between tactics", async () => {
  const script = resolve(__dirname, "../../src/test/fake-docker.js");
  const steps = [
    { line: 10, tactic: "case (x % 2 == 0)" },
    { line: 11, tactic: "assert A" },
    { line: 13, tactic: "assert B" },
  ];
  const run = await runProof({ command: process.execPath, args: [script] },
    steps, 5000, new AbortController().signal);

  assert.equal(run.initial?.goal, "(((x * (x + 1)) % 2) == 0)");
  assert.deepEqual(run.initial?.hypotheses, []);
  assert.equal(run.steps.length, 3);
  assert.deepEqual(run.steps[0].state?.hypotheses, ["(0 == (x % 2))"]);
  assert.equal(run.steps[0].state?.goalsRemaining, 2);
  assert.deepEqual(run.steps[1].state?.hypotheses, ["¬((0 == (x % 2)))"]);
  assert.equal(run.steps[2].state, null);
  assert.equal(run.finished, true);
});

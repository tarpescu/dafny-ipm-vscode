import { strict as assert } from "node:assert";
import { resolve } from "node:path";
import { test } from "node:test";
import { runAnalysis } from "../runner";

test("runAnalysis runs non-interactively and parses all {:ipm} conditions with (line, col)", async () => {
  const script = resolve(__dirname, "../../src/test/fake-docker.js");
  const result = await runAnalysis(
    { command: process.execPath, args: [script] },
    5000,
    new AbortController().signal,
  );

  assert.equal(result.conditions.length, 3);
  assert.equal(result.conditions[0].lemma, "m");
  assert.equal(result.conditions[0].line, 2);
  assert.equal(result.conditions[0].column, 17);
  assert.deepEqual(result.conditions[0].hypotheses, ["(0 == (x % 2))"]);
  assert.equal(result.conditions[0].status, "proved");

  assert.equal(result.conditions[1].lemma, "m");
  assert.equal(result.conditions[1].line, 2);
  assert.deepEqual(result.conditions[1].hypotheses, ["¬((0 == (x % 2)))"]);
  assert.equal(result.conditions[1].status, "unproved");

  assert.equal(result.conditions[2].lemma, "n");
  assert.equal(result.conditions[2].kind, "assert");
  assert.equal(result.conditions[2].line, 11);
  assert.equal(result.conditions[2].column, 16);
  assert.equal(result.conditions[2].goal, "((y * y) >= y)");
});

test("runAnalysis rejects cleanly when backend exits with error", async () => {
  await assert.rejects(
    runAnalysis(
      { command: process.execPath, args: ["-e", "process.stderr.write('boom'); process.exit(1)"] },
      3000,
      new AbortController().signal,
    ),
    /Backendul IPM s-a oprit cu codul 1/,
  );
});

test("runAnalysis rejects when JSON markers are absent", async () => {
  await assert.rejects(
    runAnalysis(
      { command: process.execPath, args: ["-e", "console.log('just text')"] },
      3000,
      new AbortController().signal,
    ),
    /nu a returnat rezultatul JSON/,
  );
});

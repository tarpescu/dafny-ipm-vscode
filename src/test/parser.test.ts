// Run with: npm test
import * as assert from "assert";
import {
  clean,
  conditionIndexAtPosition,
  conditionsAtPosition,
  JSON_END_MARKER,
  JSON_START_MARKER,
  parseConditionsOutput,
  parseFinalProof,
  parseLastState,
  waitingForInput,
} from "../parser";
import { FINAL_TEXT, STATE_TEXT } from "./sample";

assert.strictEqual(clean("\x1b[33mgoal\x1b[0m\r\n"), "goal\n");

// Structured JSON parsing (non-interactive --dump-json mode)
const rawJson = [
  "\x1b[36mStarting Dafny...\x1b[0m",
  "Identified 2 proof obligations in the SMT-LIB file.",
  JSON_START_MARKER,
  JSON.stringify({
    file: "multi.dfy",
    conditions: [
      {
        id: 0,
        activeIndex: 0,
        marker: "original",
        vcId: "Impl$$_module.__default.m",
        lemma: "m",
        kind: "ensures",
        line: 3,
        col: 18,
        endLine: 3,
        endCol: 38,
        clauseLine: 3,
        clauseCol: 3,
        sourceExpr: "x * (x + 1) % 2 == 0",
        goal: "(((x * (x + 1)) % 2) == 0)",
        hypotheses: ["(x >= 0)"],
        status: "unproved",
      },
      {
        id: 1,
        activeIndex: 1,
        marker: "original",
        vcId: "Impl$$_module.__default.m",
        lemma: "m",
        kind: "ensures",
        line: 4,
        col: 18,
        endLine: 4,
        endCol: 25,
        clauseLine: 4,
        clauseCol: 3,
        sourceExpr: "x == x",
        goal: "(x == x)",
        hypotheses: [],
        status: "proved",
      },
    ],
  }),
  JSON_END_MARKER,
].join("\n");

const parsed = parseConditionsOutput(rawJson);
assert.ok(parsed, "JSON conditions output should be parsed");
assert.strictEqual(parsed.file, "multi.dfy");
assert.strictEqual(parsed.conditions.length, 2);
// 1-based -> 0-based conversion
assert.strictEqual(parsed.conditions[0].line, 2);
assert.strictEqual(parsed.conditions[0].column, 17);
assert.strictEqual(parsed.conditions[0].clauseLine, 2);
assert.strictEqual(parsed.conditions[0].clauseColumn, 2);
assert.strictEqual(parsed.conditions[0].status, "unproved");
assert.strictEqual(parsed.conditions[1].line, 3);
assert.strictEqual(parsed.conditions[1].status, "proved");

// Exact (line, column) correspondence
assert.strictEqual(conditionsAtPosition(parsed.conditions, 2, 20).length, 1);
assert.strictEqual(conditionsAtPosition(parsed.conditions, 2, 20)[0].id, 0);
assert.strictEqual(conditionsAtPosition(parsed.conditions, 3, 20)[0].id, 1);
assert.strictEqual(conditionsAtPosition(parsed.conditions, 0, 0).length, 0);
assert.strictEqual(conditionIndexAtPosition(parsed.conditions, 3, 5), 1);
assert.strictEqual(conditionIndexAtPosition(parsed.conditions, 10, 0), -1);

// Two distinct conditions on the same line pick the one at the cursor's column
const sameLine = parseConditionsOutput(
  `${JSON_START_MARKER}\n${JSON.stringify({
    file: "inline.dfy",
    conditions: [
      { id: 0, line: 5, col: 16, endLine: 5, endCol: 21, clauseLine: 5, clauseCol: 3, goal: "a > 0", hypotheses: ["H1"], status: "proved" },
      { id: 1, line: 5, col: 37, endLine: 5, endCol: 42, clauseLine: 5, clauseCol: 24, goal: "b > 0", hypotheses: ["H2"], status: "unproved" },
    ],
  })}\n${JSON_END_MARKER}`,
)!;
assert.strictEqual(conditionsAtPosition(sameLine.conditions, 4, 17)[0].goal, "a > 0");
assert.strictEqual(conditionsAtPosition(sameLine.conditions, 4, 38)[0].goal, "b > 0");

// Missing markers -> null
assert.strictEqual(parseConditionsOutput("no json here"), null);

// Legacy helpers still pass
const state = parseLastState(STATE_TEXT);
assert.ok(state, "state should be parsed");
assert.strictEqual(state.goalsRemaining, 2);
assert.deepStrictEqual(state.hypotheses, ["(x >= 0)"]);
assert.strictEqual(state.goal, "(((x * (x + 1)) % 2) == 0)");
assert.deepStrictEqual(state.otherGoals, ["Goal 2: (y > 0)"]);
assert.strictEqual(parseLastState(STATE_TEXT.split("Enter a tactic")[0]), null);

const proof = parseFinalProof(FINAL_TEXT);
assert.ok(proof && proof.startsWith("if (x % 2 == 0)"));
assert.strictEqual(parseFinalProof("Proof 0 of ((x > 0) ==>\n  (x >= 0)):\nassert true;\n"), "assert true;");

const P = "Enter a tactic (e.g., assert <expression>, :help, :quit): ";
assert.strictEqual(waitingForInput(STATE_TEXT), true);
assert.strictEqual(waitingForInput("\r" + P), false);
assert.strictEqual(waitingForInput("\r" + P + "case (x > 0)\n"), false);
assert.strictEqual(waitingForInput("\r" + P + "case (x > 0)\n\n1 goal(s) remaining\n" + P), true);
assert.strictEqual(waitingForInput("partial output"), false);
assert.strictEqual(waitingForInput("1 goal(s) remaining\n\x1b[0m" + P + "\x1b[?7h\r\x1b[58C"), true);

console.log("parser tests passed");

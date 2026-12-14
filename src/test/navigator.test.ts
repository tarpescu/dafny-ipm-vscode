import { strict as assert } from "node:assert";
import { resolve } from "node:path";
import { test } from "node:test";
import { resolvePythonScriptsDir } from "../backend";
import { formatHoverMarkdown, renderConditionsView } from "../navigatorView";
import { AnalysisResult, conditionsAtPosition, VerificationCondition } from "../parser";

const sampleConditions: VerificationCondition[] = [
  {
    id: 0,
    activeIndex: 0,
    marker: "original",
    vcId: "Impl$$_module.__default.m",
    lemma: "m",
    kind: "ensures",
    line: 2,
    column: 17,
    endLine: 2,
    endColumn: 37,
    clauseLine: 2,
    clauseColumn: 2,
    sourceExpr: "x * (x + 1) % 2 == 0",
    goal: "(((x * (x + 1)) % 2) == 0)",
    hypotheses: ["(0 == (x % 2))"],
    status: "proved",
    branchIndex: 1,
    branchCount: 2,
  },
  {
    id: 1,
    activeIndex: 0,
    marker: "original",
    vcId: "Impl$$_module.__default.m",
    lemma: "m",
    kind: "ensures",
    line: 2,
    column: 17,
    endLine: 2,
    endColumn: 37,
    clauseLine: 2,
    clauseColumn: 2,
    sourceExpr: "x * (x + 1) % 2 == 0",
    goal: "(((x * (x + 1)) % 2) == 0)",
    hypotheses: ["¬((0 == (x % 2)))"],
    status: "unproved",
    branchIndex: 2,
    branchCount: 2,
  },
  {
    id: 2,
    activeIndex: 1,
    marker: "inv_i",
    vcId: "Impl$$_module.__default.loopLemma",
    lemma: "loopLemma",
    kind: "invariant",
    line: 14,
    column: 21,
    endLine: 14,
    endColumn: 31,
    clauseLine: 14,
    clauseColumn: 4,
    sourceExpr: "i % 2 == 0",
    goal: "((i % 2) == 0)",
    hypotheses: ["(i == 0)"],
    status: "proved",
  },
];

test("renderConditionsView displays all {:ipm} conditions, coordinates, status, hypotheses and goal", () => {
  const analysis: AnalysisResult = { file: "demo.dfy", conditions: sampleConditions };
  const html = renderConditionsView(analysis, 1, "<demo>.dfy");
  assert.match(html, /&lt;demo&gt;\.dfy/);
  assert.match(html, /L3:C18/);
  assert.match(html, /L15:C22/);
  assert.match(html, /loopLemma/);
  assert.match(html, /Condiția 2 din 3/);
  assert.match(html, /1 nedemonstrată · 2 demonstrate/);
  assert.match(html, /¬\(\(0 == \(x % 2\)\)\)/);
  assert.match(html, /data-key="cond-2" data-step="2"/);
});

test("formatHoverMarkdown renders both branches when multiple VCs share one (line, col)", () => {
  const matched = conditionsAtPosition(sampleConditions, 2, 20);
  assert.equal(matched.length, 2);
  const md = formatHoverMarkdown(matched);
  assert.match(md, /Condiția 1\/2/);
  assert.match(md, /Condiția 2\/2/);
  assert.match(md, /Linia 3, Coloana 18/);
  assert.match(md, /\(0 == \(x % 2\)\)/);
  assert.match(md, /¬\(\(0 == \(x % 2\)\)\)/);
  assert.match(md, /---/);
});

test("formatHoverMarkdown renders single invariant condition with clear label", () => {
  const matched = conditionsAtPosition(sampleConditions, 14, 22);
  assert.equal(matched.length, 1);
  const md = formatHoverMarkdown(matched);
  assert.match(md, /invariant · inițializare/);
  assert.match(md, /Linia 15, Coloana 22/);
  assert.match(md, /Demonstrat/);
});

test("resolvePythonScriptsDir auto-detects sibling ../aipmda-work directory", () => {
  const extensionRoot = resolve(__dirname, "../..");
  const found = resolvePythonScriptsDir("", extensionRoot);
  assert.ok(found.endsWith("aipmda-work"), `Expected ../aipmda-work, got: ${found}`);
});

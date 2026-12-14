import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  extractTactics,
  findAllIpmAnnotations,
  findIpmLemma,
  hasIpmAnnotations,
  withEmptyBody,
} from "../proofScript";

test("findAllIpmAnnotations finds every {:ipm} across multiple lemmas and ignores comments/strings", () => {
  const source = [
    "/* lemma dummy() ensures {:ipm} false {} */",
    "lemma n(y: int)",
    "  ensures {:ipm} y * y >= y",
    "{",
    '  var s := "{:ipm}";',
    "  // assert {:ipm} false;",
    "  assert {:ipm} y == y;",
    "}",
    "lemma m(x: int)",
    "  ensures {:ipm} x * (x + 1) % 2 == 0",
    "  ensures {:ipm} x + 0 == x",
    "{",
    "  while x > 0",
    "    invariant {:ipm} x >= 0",
    "  {",
    "    x := x - 1;",
    "  }",
    "}",
  ].join("\n");

  assert.equal(hasIpmAnnotations(source), true);
  const anns = findAllIpmAnnotations(source);
  assert.equal(anns.length, 5);
  assert.deepEqual(
    anns.map(a => ({ kind: a.kind, line: a.line })),
    [
      { kind: "ensures", line: 2 },
      { kind: "assert", line: 6 },
      { kind: "ensures", line: 9 },
      { kind: "ensures", line: 10 },
      { kind: "invariant", line: 13 },
    ],
  );
});

test("hasIpmAnnotations returns false when {:ipm} only appears inside comments or strings", () => {
  const source = [
    "// ensures {:ipm} true",
    "/* /* assert {:ipm} true; */ */",
    'lemma m() { var s := "{:ipm}"; }',
  ].join("\n");
  assert.equal(hasIpmAnnotations(source), false);
});

test("legacy findIpmLemma and extractTactics remain functional", () => {
  const source = [
    "/* lemma dummy() ensures {:ipm} false {} */",
    "lemma m(x: int)",
    "  ensures {:ipm} x == x",
    "{",
    "  // assert false;",
    "  assert x == x;",
    "}",
  ].join("\n");
  const lemma = findIpmLemma(source);
  assert.ok(lemma);
  assert.equal(lemma.ipmLine, 2);
  assert.deepEqual(extractTactics(source, lemma), [{ line: 5, tactic: "assert x == x" }]);
  const empty = withEmptyBody(source, lemma);
  assert.equal(empty.slice(lemma.bodyStart + 1, lemma.bodyEnd).trim(), "");
});

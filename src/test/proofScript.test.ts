import { strict as assert } from "node:assert";
import { test } from "node:test";
import { extractTactics, findIpmLemma, withEmptyBody } from "../proofScript";

test("a specification inside a comment is ignored and emptying the body preserves source positions", () => {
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
  assert.equal(lemma.firstLine, 3);
  assert.equal(lemma.lastLine, 6);
  assert.deepEqual(extractTactics(source, lemma), [{ line: 5, tactic: "assert x == x" }]);
  const empty = withEmptyBody(source, lemma);
  assert.deepEqual(empty.split("\n").map(line => line.length), source.split("\n").map(line => line.length));
  assert.equal(empty.slice(lemma.bodyStart + 1, lemma.bodyEnd).trim(), "");
});

test("if, else if, assert and assume retain their text and original line", () => {
  const source = [
    "lemma m(x: int) ensures {:ipm} x == x {",
    "  if x > 0 {",
    "    assert x >= 0;",
    "  } else if (x < 0) {",
    "    assume x < 0;",
    "  } else {",
    "    assert x == 0;",
    "  }",
    "}",
  ].join("\n");
  const lemma = findIpmLemma(source)!;
  assert.deepEqual(extractTactics(source, lemma), [
    { line: 1, tactic: "case (x > 0)" },
    { line: 2, tactic: "assert x >= 0" },
    { line: 3, tactic: "case (x < 0)" },
    { line: 4, tactic: "assume x < 0" },
    { line: 6, tactic: "assert x == 0" },
  ]);
});

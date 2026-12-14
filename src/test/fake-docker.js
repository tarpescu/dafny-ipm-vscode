#!/usr/bin/env node
// Pretends to be non-interactive `dafny-incipm.py --dump-json` for runner.test.ts.
// Prints noisy Dafny/Boogie logs followed by structured JSON between markers,
// and exits immediately without reading any interactive tactics.
const payload = {
  file: "/tmp/proof.dfy",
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
      endCol: 42,
      clauseLine: 3,
      clauseCol: 3,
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
      line: 3,
      col: 18,
      endLine: 3,
      endCol: 42,
      clauseLine: 3,
      clauseCol: 3,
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
      marker: "original",
      vcId: "Impl$$_module.__default.n",
      lemma: "n",
      kind: "assert",
      line: 12,
      col: 17,
      endLine: 12,
      endCol: 27,
      clauseLine: 12,
      clauseCol: 3,
      sourceExpr: "y * y >= y",
      goal: "((y * y) >= y)",
      hypotheses: ["(y >= 0)"],
      status: "proved",
    },
  ],
};

process.stdout.write("\x1b[36mStarting Dafny: dotnet Dafny.dll verify /tmp/proof.dfy\x1b[0m\n");
process.stdout.write("Identified 3 proof obligations in the SMT-LIB file.\n");
process.stdout.write("<<<IPM_JSON_START>>>\n");
process.stdout.write(JSON.stringify(payload) + "\n");
process.stdout.write("<<<IPM_JSON_END>>>\n");
process.exit(0);

// Turns the output of dafny-incipm.py into structured verification condition data.
// This file does not depend on VS Code, so it can be tested with plain Node.

export const JSON_START_MARKER = "<<<IPM_JSON_START>>>";
export const JSON_END_MARKER = "<<<IPM_JSON_END>>>";

export type ConditionStatus = "proved" | "unproved" | "unknown";

export interface VerificationCondition {
  id: number;
  activeIndex: number;
  marker: string;        // "original" | "wf" | "inv_i" | "inv_m"
  vcId: string;
  lemma: string;
  kind: string;          // "ensures" | "assert" | "invariant" | "decreases" | "requires" | "wf" | ...
  line: number;          // 0-based line of expression start
  column: number;        // 0-based column of expression start
  endLine: number;       // 0-based line of expression end
  endColumn: number;     // 0-based column of expression end
  clauseLine: number;    // 0-based line of clause keyword (ensures/assert/invariant/...)
  clauseColumn: number;  // 0-based column of clause keyword
  sourceExpr: string;
  goal: string;
  hypotheses: string[];
  status: ConditionStatus;
  branchIndex?: number;
  branchCount?: number;
}

export interface AnalysisResult {
  file: string;
  conditions: VerificationCondition[];
}

// Legacy REPL types retained for parser compatibility.
export const PROMPT = "Enter a tactic";
export const ACTIVE_PROMPT = "=== Working on proof index:";

export interface ProofState {
  goalsRemaining: number | null;
  hypotheses: string[];
  goal: string;
  otherGoals: string[];
}

// Remove colour codes (colorama) and carriage returns.
export function clean(raw: string): string {
  return raw
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .replace(/\r\n?/g, "\n");
}

function toZeroBased(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1 ? Math.floor(value) - 1 : fallback;
}

function toStatus(value: unknown): ConditionStatus {
  if (value === "proved" || value === "unproved" || value === "unknown") return value;
  return "unknown";
}

// Parse the structured JSON emitted by `dafny-incipm.py --dump-json`.
export function parseConditionsOutput(rawText: string): AnalysisResult | null {
  const text = clean(rawText);
  const start = text.lastIndexOf(JSON_START_MARKER);
  if (start < 0) return null;
  const jsonStart = start + JSON_START_MARKER.length;
  const end = text.indexOf(JSON_END_MARKER, jsonStart);
  if (end < 0) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(jsonStart, end).trim());
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.conditions)) return null;

  const conditions: VerificationCondition[] = record.conditions
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item, idx) => {
      const line = toZeroBased(item.line, 0);
      const column = toZeroBased(item.col ?? item.column, 0);
      const endLine = toZeroBased(item.endLine, line);
      const endColumn = toZeroBased(item.endCol ?? item.endColumn, column);
      const clauseLine = toZeroBased(item.clauseLine, line);
      const clauseColumn = toZeroBased(item.clauseCol ?? item.clauseColumn, column);
      const hypotheses = Array.isArray(item.hypotheses)
        ? item.hypotheses.map(h => String(h).trim()).filter(Boolean)
        : [];
      const cond: VerificationCondition = {
        id: typeof item.id === "number" ? item.id : idx,
        activeIndex: typeof item.activeIndex === "number" ? item.activeIndex : -1,
        marker: typeof item.marker === "string" ? item.marker : "original",
        vcId: typeof item.vcId === "string" ? item.vcId : "",
        lemma: typeof item.lemma === "string" ? item.lemma : "",
        kind: typeof item.kind === "string" ? item.kind : "original",
        line,
        column,
        endLine: Math.max(line, endLine),
        endColumn: endLine === line ? Math.max(column, endColumn) : endColumn,
        clauseLine: Math.min(clauseLine, line),
        clauseColumn,
        sourceExpr: typeof item.sourceExpr === "string" ? item.sourceExpr : "",
        goal: typeof item.goal === "string" ? item.goal : "",
        hypotheses,
        status: toStatus(item.status),
      };
      if (typeof item.branchIndex === "number") cond.branchIndex = item.branchIndex;
      if (typeof item.branchCount === "number") cond.branchCount = item.branchCount;
      return cond;
    });

  return {
    file: typeof record.file === "string" ? record.file : "",
    conditions,
  };
}

function positionInSpan(
  line: number,
  column: number,
  startLine: number,
  startCol: number,
  endLine: number,
  endCol: number,
): boolean {
  if (line < startLine || line > endLine) return false;
  if (line === startLine && column < startCol) return false;
  if (line === endLine && column > endCol) return false;
  return true;
}

// Match the verification condition(s) corresponding to a 0-based (line, column) in the editor.
// Returns all conditions sharing that exact location (e.g. inv_i + inv_m, or if/else splits).
export function conditionsAtPosition(
  conditions: readonly VerificationCondition[],
  line: number,
  column: number,
): VerificationCondition[] {
  if (!conditions.length) return [];

  // 1. Exact span match covering [clauseLine:clauseColumn .. endLine:endColumn]
  const exact = conditions.filter(c =>
    positionInSpan(line, column, c.clauseLine, c.clauseColumn, c.endLine, c.endColumn),
  );
  if (exact.length) {
    // If multiple distinct spans overlap (unlikely), pick the tightest one and all siblings at its (line, col).
    if (exact.length === 1) return exact;
    const uniqueAnchors = new Set(exact.map(c => `${c.line}:${c.column}`));
    if (uniqueAnchors.size === 1) return exact;
    const best = exact.reduce((a, b) =>
      Math.abs(a.column - column) <= Math.abs(b.column - column) ? a : b,
    );
    return exact.filter(c => c.line === best.line && c.column === best.column);
  }

  // 2. Line match (cursor on indentation or trailing `;`/comment of a condition line)
  const onLine = conditions.filter(c => line >= c.clauseLine && line <= c.endLine);
  if (!onLine.length) return [];

  const uniqueAnchors = new Set(onLine.map(c => `${c.line}:${c.column}`));
  if (uniqueAnchors.size === 1) return onLine;

  // Multiple distinct conditions on the same line: pick the one(s) closest to `column`.
  const best = onLine.reduce((a, b) => {
    const distA = column < a.clauseColumn ? a.clauseColumn - column : column > a.endColumn ? column - a.endColumn : 0;
    const distB = column < b.clauseColumn ? b.clauseColumn - column : column > b.endColumn ? column - b.endColumn : 0;
    return distA <= distB ? a : b;
  });
  return onLine.filter(c => c.line === best.line && c.column === best.column);
}

// Find the index of the first condition matching (line, column), or -1 if none.
export function conditionIndexAtPosition(
  conditions: readonly VerificationCondition[],
  line: number,
  column: number,
): number {
  const matched = conditionsAtPosition(conditions, line, column);
  if (!matched.length) return -1;
  return conditions.indexOf(matched[0]);
}

// Legacy REPL parsing helpers (kept for backwards compatibility)
export function parseLastState(rawText: string): ProofState | null {
  const text = clean(rawText);
  const start = text.lastIndexOf("current goal:");
  if (start < 0) return null;
  const end = text.indexOf(PROMPT, start);
  if (end < 0) return null;

  const before = text.slice(0, start);
  const remainingMatches = [...before.matchAll(/(\d+) goal\(s\) remaining/g)];
  const goalsRemaining = remainingMatches.length
    ? parseInt(remainingMatches[remainingMatches.length - 1][1], 10)
    : null;

  const lines = text.slice(start, end).split("\n").map(l => l.trim());
  const hypotheses: string[] = [];
  const goalLines: string[] = [];
  const otherGoals: string[] = [];
  let section: "none" | "hyp" | "goal" = "none";

  for (const line of lines) {
    if (line === "" || line.startsWith("current goal:")) continue;
    if (line === "hypotheses") { section = "hyp"; continue; }
    if (line === "goal") { section = "goal"; continue; }
    if (/^Goal \d+:/.test(line)) { otherGoals.push(line); continue; }
    if (/^(Solver check status|Current goal not yet proved|\[Fallback\]|\[DEBUG|=== Working on)/.test(line)) {
      section = "none";
      continue;
    }
    if (section === "hyp") hypotheses.push(line);
    else if (section === "goal") goalLines.push(line);
  }

  return goalLines.length ? { goalsRemaining, hypotheses, goal: goalLines.join(" "), otherGoals } : null;
}

export function parseGoalList(output: string): ProofState | null {
  const redraw = output.indexOf(ACTIVE_PROMPT);
  return parseLastState(redraw < 0 ? output : output.slice(0, redraw) + PROMPT);
}

export function parseFinalProof(rawText: string): string | null {
  const text = clean(rawText);
  const match = /^Proof \d+ of [\s\S]*?:\n([\s\S]*)$/m.exec(text);
  if (!match) return null;
  const body = match[1].replace(/\n[^\n]*[#$] *$/, "");
  return body.replace(/\n{3,}/g, "\n\n").trimEnd();
}

export function waitingForInput(rawTurn: string): boolean {
  const text = clean(rawTurn);
  const last = text.lastIndexOf(PROMPT);
  if (last < 0 || !/^Enter a tactic[^\n]*:\s*$/.test(text.slice(last))) return false;
  const before = text
    .slice(0, last)
    .replace(/Enter a tactic[^\n]*/g, "")
    .replace(/Warning: Input is not a terminal[^\n]*/g, "");
  return before.trim().length > 0;
}

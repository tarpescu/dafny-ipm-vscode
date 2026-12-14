export interface IpmLemma {
  name: string;
  ipmLine: number;
  firstLine: number;
  lastLine: number;
  bodyStart: number;
  bodyEnd: number;
}

export interface IpmAnnotation {
  index: number;
  kind: string;
  attribute: "ipm" | "ipm_wf";
  line: number; // 0-based line of {:ipm}
  column: number; // 0-based column of {:ipm}
}

export interface TacticStep {
  line: number;
  tactic: string;
}

// Replace comments without moving source offsets. Dafny block comments can nest.
export function maskComments(source: string): string {
  const chars = source.split("");
  let depth = 0;
  let quoted = false;
  let verbatim = false;
  for (let i = 0; i < chars.length; i++) {
    if (!depth && verbatim) {
      if (chars[i] === '"') {
        if (chars[i + 1] === '"') i++;
        else verbatim = false;
      }
    } else if (!depth && quoted) {
      if (chars[i] === "\\") i++;
      else if (chars[i] === '"') quoted = false;
    } else if (!depth && source.startsWith('@"', i)) {
      verbatim = true;
      i++;
    } else if (!depth && chars[i] === '"') {
      quoted = true;
    } else if (!depth && source.startsWith("//", i)) {
      while (i < chars.length && chars[i] !== "\n") chars[i++] = " ";
    } else if (source.startsWith("/*", i)) {
      depth++;
      chars[i] = chars[++i] = " ";
    } else if (depth && source.startsWith("*/", i)) {
      depth--;
      chars[i] = chars[++i] = " ";
    } else if (depth && chars[i] !== "\n") {
      chars[i] = " ";
    }
  }
  return chars.join("");
}

function structuralText(code: string): string {
  return code.replace(/@"(?:""|[^"])*"|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'/g, literal =>
    literal.replace(/[^\n]/g, "~"),
  );
}

function lineColAt(source: string, offset: number): { line: number; column: number } {
  const prefix = source.slice(0, offset);
  const lastNl = prefix.lastIndexOf("\n");
  const line = prefix.split("\n").length - 1;
  const column = lastNl < 0 ? offset : offset - lastNl - 1;
  return { line, column };
}

function lineAt(source: string, offset: number): number {
  return source.slice(0, offset).split("\n").length - 1;
}

function closingBrace(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "{") depth++;
    if (code[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

const CLAUSE_WORDS = new Set(["ensures", "assert", "invariant", "decreases", "requires", "var", "assume", "expect"]);

function detectClauseKind(code: string, attrStart: number): string {
  let pos = attrStart;
  while (true) {
    let j = pos - 1;
    while (j >= 0 && /\s/.test(code[j])) j--;
    if (j < 0) return "other";
    if (code[j] === "}") {
      let k = j - 1;
      let depth = 1;
      while (k >= 0 && depth > 0) {
        if (code[k] === "}") depth++;
        else if (code[k] === "{") depth--;
        k--;
      }
      const open = k + 1;
      if (open >= 0 && code[open + 1] === ":") {
        pos = open;
        continue;
      }
      return "other";
    }
    if (/[A-Za-z0-9_]/.test(code[j])) {
      let k = j;
      while (k >= 0 && /[A-Za-z0-9_]/.test(code[k])) k--;
      const word = code.slice(k + 1, j + 1);
      return CLAUSE_WORDS.has(word) ? word : "other";
    }
    return "other";
  }
}

// Find ALL {:ipm} and {:ipm_wf} annotations in the file (across all lemmas/methods/functions).
export function findAllIpmAnnotations(source: string): IpmAnnotation[] {
  const code = structuralText(maskComments(source));
  const pattern = /\{:\s*(ipm_wf|ipm)\s*\}/g;
  const found: IpmAnnotation[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    const attribute = match[1] as "ipm" | "ipm_wf";
    const { line, column } = lineColAt(code, match.index);
    const kind = attribute === "ipm_wf" ? "wf" : detectClauseKind(code, match.index);
    found.push({ index: found.length, kind, attribute, line, column });
  }
  return found;
}

export function hasIpmAnnotations(source: string): boolean {
  return findAllIpmAnnotations(source).length > 0;
}

export function findIpmLemma(source: string): IpmLemma | undefined {
  const code = structuralText(maskComments(source));
  const annotation = /\bensures\s*(?:\{:(?!\s*ipm\b)[^}]*\}\s*)*(\{:\s*ipm\s*\})/.exec(code);
  if (!annotation) return;
  const declarations = [...code.slice(0, annotation.index).matchAll(/\blemma\s+(?:\{:[^}]*\}\s*)*([\w']+)/g)];
  const name = declarations.at(-1)?.[1];
  if (!name) return;
  const ipmOffset = annotation.index + annotation[0].length - annotation[1].length;
  let open = code.indexOf("{", annotation.index + annotation[0].length);
  while (open >= 0) {
    const end = closingBrace(code, open);
    if (end < 0) return;
    const next = code.slice(end + 1).trimStart();
    // A set literal in a postcondition can end immediately before the real
    // proof body, an operator or a further specification clause.
    const specificationContinues = (next.length > 0 && "{[(.,+*/%=<>!&|^-".includes(next[0])) ||
      /^(?:ensures|requires|reads|modifies|decreases|in)\b/.test(next);
    if (code[open + 1] !== ":" && !specificationContinues) {
      return { name, ipmLine: lineAt(code, ipmOffset), firstLine: lineAt(code, open),
        lastLine: lineAt(code, end), bodyStart: open, bodyEnd: end };
    }
    open = code.indexOf("{", end + 1);
  }
}

export function withEmptyBody(source: string, lemma: IpmLemma): string {
  const body = source.slice(lemma.bodyStart + 1, lemma.bodyEnd).replace(/[^\r\n]/g, " ");
  return source.slice(0, lemma.bodyStart + 1) + body + source.slice(lemma.bodyEnd);
}

// Replay the source in order. An empty generated "by {}" is just an assertion;
// a nonempty proof block has its own semantics and must not be silently discarded.
export function extractTactics(source: string, lemma: IpmLemma): TacticStep[] {
  const body = maskComments(source).slice(lemma.bodyStart + 1, lemma.bodyEnd);
  const code = structuralText(body);
  const tokens = /\s+|[{};]|\b(?:else|if|assert|assume)\b/gy;
  const endAssertion = /;|\bby\s*\{/g;
  const steps: TacticStep[] = [];
  let offset = 0;
  while (offset < code.length) {
    tokens.lastIndex = offset;
    const token = tokens.exec(code)?.[0];
    const line = () => lemma.firstLine + lineAt(body, offset);
    if (!token) throw new Error("Instrucțiune IPM nerecunoscută la linia " + (line() + 1) + ".");
    const start = tokens.lastIndex;
    if (token === "if") {
      const end = code.indexOf("{", start);
      if (end < 0) throw new Error("Condiție incompletă la linia " + (line() + 1) + ".");
      const condition = body.slice(start, end).trim().replace(/\r?\n\s*/g, " ");
      steps.push({ line: line(), tactic: "case " + (condition.startsWith("(") && condition.endsWith(")") ? condition : "(" + condition + ")") });
      offset = end + 1;
    } else if (token === "assert" || token === "assume") {
      endAssertion.lastIndex = start;
      const end = endAssertion.exec(code);
      if (!end) throw new Error("Aserțiune incompletă la linia " + (line() + 1) + ".");
      const expression = body.slice(start, end.index).trim().replace(/\r?\n\s*/g, " ");
      steps.push({ line: line(), tactic: token + " " + expression });
      offset = endAssertion.lastIndex;
      if (end[0] !== ";") {
        const close = closingBrace(code, offset - 1);
        if (close < 0 || code.slice(offset, close).trim()) {
          throw new Error("Blocul «by» conține pași care nu pot fi redați de backend la linia " + (steps.at(-1)!.line + 1) + ".");
        }
        offset = close + 1;
      }
    } else {
      offset = start;
    }
  }
  return steps;
}

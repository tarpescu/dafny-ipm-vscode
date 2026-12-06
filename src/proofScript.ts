export interface IpmLemma {
  name: string;
  ipmLine: number;
  firstLine: number;
  lastLine: number;
  bodyStart: number;
  bodyEnd: number;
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
  for (let i = 0; i < chars.length; i++) {
    if (!depth && quoted) {
      if (chars[i] === "\\") i++;
      else if (chars[i] === '"') quoted = false;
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
  return code.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])'/g, literal => literal.replace(/[^\n]/g, "~"));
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

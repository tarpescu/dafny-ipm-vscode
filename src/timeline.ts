import { ProofState } from "./parser";
import { IpmLemma } from "./proofScript";
import { RunResult } from "./runner";

export function diffHypotheses(before: readonly string[], after: readonly string[]) {
  const old = new Set(before);
  const current = new Set(after);
  return { added: [...current].filter(h => !old.has(h)), removed: [...old].filter(h => !current.has(h)) };
}

export interface Snapshot {
  line: number;
  tactic?: string;
  state: ProofState | null; // null only when the backend printed a completed proof
  changes: ReturnType<typeof diffHypotheses>;
  active: number[];
  pending: number[];
}

export interface Branch {
  parent: number | null;
  label: string;
  created: number;
  firstActive?: number;
}

export interface Timeline {
  lemma: IpmLemma;
  frames: Snapshot[];
  branches: Branch[];
}

function caseLabels(tactic: string): string[] {
  let condition = tactic.slice(5).trim();
  while (condition.startsWith("(") && condition.endsWith(")")) {
    let depth = 0;
    let close = 0;
    for (; close < condition.length; close++) {
      if (condition[close] === "(") depth++;
      if (condition[close] === ")" && --depth === 0) break;
    }
    if (close !== condition.length - 1) break;
    condition = condition.slice(1, -1).trim();
  }
  return [condition, "!(" + condition + ")"];
}

export function buildTimeline(lemma: IpmLemma, run: RunResult): Timeline {
  const branches: Branch[] = [{ parent: null, label: lemma.name, created: 0 }];
  const frames: Snapshot[] = [];
  let frontier = [0];
  const visits = [{ line: lemma.ipmLine, tactic: undefined as string | undefined, state: run.initial },
    ...run.steps.map(({ step, state }) => ({ ...step, state }))];
  for (const [index, visit] of visits.entries()) {
    const { state, tactic } = visit;
    const count = state ? state.goalsRemaining ?? (1 + state.otherGoals.length) : 0;
    const increase = count - frontier.length;
    const split = tactic?.startsWith("case ") && (increase === 1 || count === 0);
    if (increase > 0 || split) {
      const parent = frontier.shift() ?? 0;
      const labels = split && tactic ? caseLabels(tactic) : undefined;
      const goals = state ? [state.goal, ...state.otherGoals.map(g => g.replace(/^Goal \d+:\s*/, ""))] : [];
      const children = Array.from({ length: labels?.length ?? increase + 1 }, (_, i) => {
        const label = labels?.[i] ?? (goals[i] || "Obiectiv " + (i + 1));
        branches.push({ parent, label, created: index });
        return branches.length - 1;
      });
      frontier.unshift(...children);
    }
    if (frontier.length > count) {
      // Tactics operate on the first open goal. A case split that leaves the
      // count unchanged gives no identity for its surviving child.
      frontier = frontier.slice(frontier.length - count);
    }

    const active = new Set<number>();
    const pending = new Set<number>();
    frontier.forEach((leaf, position) => {
      let id: number | null = leaf;
      while (id !== null) {
        if (position === 0) {
          active.add(id);
          branches[id].firstActive ??= index;
        } else {
          pending.add(id);
        }
        id = branches[id].parent;
      }
    });
    const preceding = frames.at(-1)?.state?.hypotheses ?? [];
    frames.push({ ...visit, changes: diffHypotheses(preceding, state?.hypotheses ?? []),
      active: [...active], pending: [...pending] });
  }
  return { lemma, frames, branches };
}

export function stepAtLine(frames: Snapshot[], line: number): number {
  let index = frames.length - 1;
  while (index > 0 && frames[index].line > line) index--;
  return index;
}

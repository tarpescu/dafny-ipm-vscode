import { randomBytes } from "node:crypto";
import type { Webview } from "vscode";
import { Snapshot, Timeline } from "./timeline";

function escapeHtml(value: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, c => entities[c]);
}

function renderBranches(trace: Timeline, index: number): string {
  const frame = trace.frames[index];
  const children = trace.branches.map(() => [] as number[]);
  trace.branches.forEach((branch, id) => {
    if (branch.created <= index && branch.parent !== null) children[branch.parent].push(id);
  });
  function node(id: number): string {
    const item = trace.branches[id];
    const target = item.firstActive ?? item.created;
    const line = trace.frames[target].line + 1;
    const label = escapeHtml(item.label);
    let status = "closed", caption = "Închis", mark = "✓";
    if (frame.active.includes(id)) {
      status = children[id].length ? "working" : "active";
      caption = children[id].length ? "În lucru" : "Activ";
      mark = "●";
    } else if (frame.pending.includes(id)) {
      status = "waiting";
      caption = "În așteptare";
      mark = "○";
    }
    const subtree = children[id].length ? `<ul>${children[id].map(node).join("")}</ul>` : "";
    return `<li>
      <button class="branch" data-key="branch-${id}" data-step="${target}" data-status="${status}"
        title="Mergi la linia ${line}" aria-label="${label}, ${caption}, linia ${line}">
        <code>${label}</code><small><span aria-hidden="true">${mark}</span> ${caption}</small>
      </button>${subtree}
    </li>`;
  }
  return `<ul class="tree">${node(0)}</ul>`;
}

function renderHypotheses(frame: Snapshot, index: number): string {
  if (!frame.state) return "";
  const fact = (value: string, kind: "added" | "removed" | "current"): string => {
    const label = { added: "Adăugată", removed: "Eliminată", current: "" }[kind];
    const sign = { added: "+", removed: "−", current: "·" }[kind];
    return `<li class="fact ${kind}"><span class="sign" aria-hidden="true">${sign}</span>
      <span class="sr">${label}</span><code>${escapeHtml(value)}</code></li>`;
  };
  const rows = [
    ...frame.changes.removed.map(h => fact(h, "removed")),
    ...frame.state.hypotheses.map(h => fact(h, index && frame.changes.added.includes(h) ? "added" : "current")),
  ];
  return `<h2 class="hyp-title">${index ? "Ipoteze și schimbări" : "Ipoteze inițiale"}</h2>
    ${rows.length ? `<ul class="facts">${rows.join("")}</ul>` : '<p class="muted">Nicio ipoteză activă.</p>'}`;
}

export function renderSnapshot(trace: Timeline, index: number, filename: string): string {
  const frame = trace.frames[index];
  const total = trace.frames.length;
  const count = frame.state ? frame.state.goalsRemaining ?? 1 + frame.state.otherGoals.length : 0;
  const goal = frame.state?.goal ?? trace.frames[0].state?.goal;
  const nav = (key: string, text: string, target: number) =>
    `<button data-key="${key}" data-step="${target}"${target < 0 || target >= total ? " disabled" : ""}>${text}</button>`;
  return `<header>
    <div class="file"><span class="proof-symbol" aria-hidden="true">⊢</span><strong>${escapeHtml(filename)}</strong>
      <span class="muted">›</span><code>${escapeHtml(trace.lemma.name)}</code></div>
    <button class="line" data-key="line" data-step="${index}">După linia ${frame.line + 1}</button>
  </header>
  <section>
    <div class="section-title"><h2>Ramuri</h2><span class="counter">${count} ${count === 1 ? "obiectiv deschis" : "obiective deschise"}</span></div>
    ${renderBranches(trace, index)}
  </section>
  <section>
    <h2>${frame.state ? "De demonstrat" : "Proprietate demonstrată"}</h2>
    ${goal ? `<code class="goal">${escapeHtml(goal)}</code>` : "<p>Toate obiectivele sunt închise.</p>"}
    ${renderHypotheses(frame, index)}
  </section>
  <footer><span class="muted" role="status">Pasul ${index + 1} din ${total}</span>
    <div class="actions">${nav("prev", "Înapoi", index - 1)}${nav("next", "Înainte", index + 1)}</div>
  </footer>`;
}

export function statusMarkup(message: string, retry = false): string {
  return `<p class="message" role="status">${escapeHtml(message)}</p>
    ${retry ? '<button data-key="retry" data-retry>Reîncearcă</button>' : ""}`;
}

export function webviewShell(webview: Webview, stylesheet: string, script: string): string {
  const nonce = randomBytes(16).toString("hex");
  return `<!doctype html><html lang="ro"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
    <link rel="stylesheet" href="${escapeHtml(stylesheet)}"><title>Navigator de demonstrație</title>
  </head><body><main id="proof" aria-label="Navigator de demonstrație"></main>
    <script nonce="${nonce}" src="${escapeHtml(script)}"></script></body></html>`;
}

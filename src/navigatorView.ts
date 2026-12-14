import { randomBytes } from "node:crypto";
import type { Webview } from "vscode";
import { AnalysisResult, ConditionStatus, VerificationCondition } from "./parser";

function escapeHtml(value: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, c => entities[c]);
}

export function markerLabel(cond: VerificationCondition): string {
  if (cond.marker === "inv_i") return "invariant · inițializare";
  if (cond.marker === "inv_m") return "invariant · menținere";
  if (cond.marker === "wf") return "well-formedness";
  return cond.kind || "ipm";
}

export function statusInfo(status: ConditionStatus): { css: string; caption: string; mark: string } {
  if (status === "proved") return { css: "closed", caption: "Demonstrat", mark: "✓" };
  if (status === "unproved") return { css: "active", caption: "Nedemonstrat", mark: "○" };
  return { css: "waiting", caption: "Necunoscut", mark: "·" };
}

export function formatHoverMarkdown(conditions: readonly VerificationCondition[]): string {
  return conditions
    .map((cond, idx) => {
      const st = statusInfo(cond.status);
      const parts: string[] = [];
      const prefix = conditions.length > 1 ? `Condiția ${idx + 1}/${conditions.length} · ` : "";
      const lemmaPart = cond.lemma ? ` · \`${cond.lemma}\`` : "";
      parts.push(
        `**Dafny IPM** · ${prefix}Linia ${cond.line + 1}, Coloana ${cond.column + 1}${lemmaPart} · ${markerLabel(cond)} (${st.mark} ${st.caption})`,
      );
      parts.push("\n**De demonstrat**\n```dafny\n" + (cond.goal || cond.sourceExpr) + "\n```");
      if (cond.hypotheses.length) {
        parts.push("\n**Ipoteze**\n```dafny\n" + cond.hypotheses.join("\n") + "\n```");
      } else {
        parts.push("\n**Ipoteze**\n_Nicio ipoteză activă._");
      }
      return parts.join("\n");
    })
    .join("\n\n---\n\n");
}

function renderConditionList(conditions: readonly VerificationCondition[], selectedIndex: number): string {
  const items = conditions.map((cond, idx) => {
    const isSelected = idx === selectedIndex;
    const st = statusInfo(cond.status);
    const loc = `L${cond.line + 1}:C${cond.column + 1}`;
    const lemmaPart = cond.lemma ? `${cond.lemma} · ` : "";
    const branchPart = cond.branchCount ? ` (${cond.branchIndex}/${cond.branchCount})` : "";
    const meta = `${lemmaPart}${markerLabel(cond)}${branchPart} · ${loc}`;
    const preview = cond.goal || cond.sourceExpr || "(obiectiv)";
    return `<li>
      <button class="cond-item${isSelected ? " selected" : ""}" data-key="cond-${idx}" data-step="${idx}" data-status="${st.css}"
        title="Mergi la linia ${cond.line + 1}, coloana ${cond.column + 1}"
        aria-label="${escapeHtml(meta)}, ${st.caption}">
        <span class="cond-head">
          <span class="cond-meta">${escapeHtml(meta)}</span>
          <small class="cond-badge"><span aria-hidden="true">${st.mark}</span> ${st.caption}</small>
        </span>
        <code class="cond-preview">${escapeHtml(preview)}</code>
      </button>
    </li>`;
  });
  return `<ul class="cond-list">${items.join("")}</ul>`;
}

function renderHypotheses(hypotheses: readonly string[]): string {
  const rows = hypotheses.map(
    h => `<li class="fact current"><span class="sign" aria-hidden="true">·</span><code>${escapeHtml(h)}</code></li>`,
  );
  return `<h2 class="hyp-title">Ipoteze (${hypotheses.length})</h2>
    ${rows.length ? `<ul class="facts">${rows.join("")}</ul>` : '<p class="muted">Nicio ipoteză activă.</p>'}`;
}

export function renderConditionsView(analysis: AnalysisResult, selectedIndex: number, filename: string): string {
  const conditions = analysis.conditions;
  if (!conditions.length) {
    return `<header>
      <div class="file"><span class="proof-symbol" aria-hidden="true">⊢</span><strong>${escapeHtml(filename)}</strong></div>
    </header>
    <p class="message" role="status">Nu s-au găsit condiții de verificare marcate cu {:ipm}.</p>`;
  }

  const index = Math.max(0, Math.min(selectedIndex, conditions.length - 1));
  const current = conditions[index];
  const total = conditions.length;
  const provedCount = conditions.filter(c => c.status === "proved").length;
  const unprovedCount = conditions.filter(c => c.status === "unproved").length;
  const st = statusInfo(current.status);
  const summary =
    unprovedCount > 0
      ? `${unprovedCount} ${unprovedCount === 1 ? "nedemonstrată" : "nedemonstrate"} · ${provedCount} ${provedCount === 1 ? "demonstrată" : "demonstrate"}`
      : `${total} ${total === 1 ? "condiție" : "condiții"}`;

  const nav = (key: string, text: string, target: number) =>
    `<button data-key="${key}" data-step="${target}"${target < 0 || target >= total ? " disabled" : ""}>${text}</button>`;

  const branchLabel = current.branchCount ? ` · Ramura ${current.branchIndex}/${current.branchCount}` : "";

  return `<header>
    <div class="file"><span class="proof-symbol" aria-hidden="true">⊢</span><strong>${escapeHtml(filename)}</strong>
      ${current.lemma ? `<span class="muted">›</span><code>${escapeHtml(current.lemma)}</code>` : ""}</div>
    <button class="line" data-key="line" data-step="${index}">Linia ${current.line + 1}, Col ${current.column + 1}</button>
  </header>
  <section>
    <div class="section-title">
      <h2>Condiții {:ipm}</h2>
      <span class="counter">${escapeHtml(summary)}</span>
    </div>
    ${renderConditionList(conditions, index)}
  </section>
  <section>
    <div class="section-title">
      <h2>De demonstrat (${escapeHtml(markerLabel(current))}${escapeHtml(branchLabel)})</h2>
      <span class="counter" data-status="${st.css}">${st.mark} ${st.caption}</span>
    </div>
    <code class="goal">${escapeHtml(current.goal || current.sourceExpr)}</code>
    ${renderHypotheses(current.hypotheses)}
  </section>
  <footer>
    <span class="muted" role="status">Condiția ${index + 1} din ${total}</span>
    <div class="actions">${nav("prev", "Anterioara", index - 1)}${nav("next", "Următoarea", index + 1)}</div>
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
    <link rel="stylesheet" href="${escapeHtml(stylesheet)}"><title>Dafny IPM · Condiții de demonstrare</title>
  </head><body><main id="proof" aria-label="Condiții de demonstrare Dafny IPM"></main>
    <script nonce="${nonce}" src="${escapeHtml(script)}"></script></body></html>`;
}

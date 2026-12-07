// This file is compiled as a browser script; it has no Node or extension-host imports.
declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

(() => {
  const host = acquireVsCodeApi();
  const root = document.getElementById("proof")!;
  let revision = 0;
  window.addEventListener("message", (event: MessageEvent) => {
    const message = event.data;
    if (message?.type !== "render" || typeof message.html !== "string") return;
    const focusKey = (document.activeElement as HTMLElement)?.dataset.key;
    revision = message.revision;
    // Markup is generated in the extension; all document and backend text is escaped.
    root.innerHTML = message.html;
    if (focusKey) {
      const controls = Array.from(root.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      (controls.find(b => b.dataset.key === focusKey) ?? controls.find(b => b.dataset.key === "line"))?.focus();
    }
  });
  root.addEventListener("click", event => {
    const button = (event.target as Element)?.closest<HTMLButtonElement>("button");
    if (!button || button.disabled) return;
    if (button.hasAttribute("data-retry")) host.postMessage({ type: "retry", revision });
    else if (button.hasAttribute("data-step")) host.postMessage({ type: "jump", revision, index: Number(button.dataset.step) });
  });
  window.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const key = event.key === "ArrowLeft" ? "prev" : "next";
    const button = root.querySelector<HTMLButtonElement>('[data-key="' + key + '"]');
    if (button && !button.disabled) { event.preventDefault(); button.click(); }
  });
  host.postMessage({ type: "ready" });
})();

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { replay } from "./backend";
import { renderSnapshot, statusMarkup, webviewShell } from "./navigatorView";
import { clean } from "./parser";
import { findIpmLemma, IpmLemma } from "./proofScript";
import { buildTimeline, stepAtLine, Timeline } from "./timeline";

interface Cached {
  version: number;
  abort: AbortController;
  promise: Promise<Timeline>;
}

export class ProofNavigator implements vscode.HoverProvider, vscode.Disposable {
  private readonly cache = new Map<vscode.TextDocument, Cached>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly log = vscode.window.createOutputChannel("Dafny IPM");
  private readonly rawLogs = new Map<string, AbortSignal>();
  private readonly checkpoints: vscode.TextEditorDecorationType;
  private readonly current: vscode.TextEditorDecorationType;
  private document?: vscode.TextDocument;
  private column = vscode.ViewColumn.One;
  private panel?: vscode.WebviewPanel;
  private trace?: Timeline;
  private selected = 0;
  private revision = 0;
  private timer?: NodeJS.Timeout;
  private markup = "";

  constructor(private readonly extension: vscode.Uri) {
    const icon = (name: string) => vscode.Uri.joinPath(extension, "media", name);
    this.checkpoints = vscode.window.createTextEditorDecorationType({ gutterIconPath: icon("checkpoint.svg"), gutterIconSize: "contain" });
    this.current = vscode.window.createTextEditorDecorationType({
      gutterIconPath: icon("current.svg"), gutterIconSize: "contain", isWholeLine: true,
      backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"),
      borderWidth: "0 0 0 2px", borderStyle: "solid", borderColor: new vscode.ThemeColor("focusBorder"),
    });
    this.subscriptions.push(this.checkpoints, this.current, this.log,
      vscode.languages.registerHoverProvider({ scheme: "file", pattern: "**/*.dfy" }, this),
      vscode.commands.registerCommand("dafnyIpm.openNavigator", (uri?: vscode.Uri) => this.open(uri)),
      vscode.commands.registerCommand("dafnyIpm.nextStep", () => this.jump(this.selected + 1)),
      vscode.commands.registerCommand("dafnyIpm.previousStep", () => this.jump(this.selected - 1)),
      vscode.window.onDidChangeTextEditorSelection(({ textEditor, selections }) => {
        if (textEditor.document !== this.document || !this.trace || !selections.length) return;
        const line = selections[0].active.line;
        if (line < this.trace.lemma.ipmLine || line > this.trace.lemma.lastLine || line === this.trace.frames[this.selected].line) return;
        const next = stepAtLine(this.trace.frames, line);
        if (next !== this.selected) this.display(next);
      }),
      vscode.window.onDidChangeVisibleTextEditors(() => this.decorate()),
      vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
        if (!contentChanges.length) return;
        this.drop(document);
        if (this.document === document) this.schedule();
      }),
      vscode.workspace.onDidCloseTextDocument(document => {
        this.drop(document);
        if (document === this.document) this.panel?.dispose();
      }),
      vscode.workspace.onDidChangeConfiguration(event => {
        if (!event.affectsConfiguration("dafnyIpm")) return;
        for (const document of this.cache.keys()) this.drop(document);
        if (this.document) this.schedule();
      }),
    );
  }

  private drop(document: vscode.TextDocument) {
    this.cache.get(document)?.abort.abort();
    this.cache.delete(document);
  }

  private sessionLog(document: vscode.TextDocument, signal: AbortSignal) {
    this.log.appendLine(`\n=== ${basename(document.fileName)} (v${document.version}) ===`);
    const folder = vscode.workspace.getWorkspaceFolder(document.uri)?.uri;
    const files: string[] = [];
    if (folder?.scheme === "file") {
      try {
        const dir = join(folder.fsPath, ".ipm");
        mkdirSync(dir, { recursive: true });
        // last-run.log: the latest session; <file>.log: the latest session of each file
        // (kept separately so several examples can be compared afterwards).
        for (const path of [join(dir, "last-run.log"), join(dir, basename(document.fileName) + ".log")]) {
          writeFileSync(path, "");
          this.rawLogs.set(path, signal);
          files.push(path);
        }
      } catch (error) {
        this.log.appendLine(errorText(error));
      }
    }
    return (chunk: string) => {
      if (signal.aborted) return;
      this.log.append(clean(chunk));
      for (const file of files) {
        if (this.rawLogs.get(file) !== signal) continue;
        try {
          appendFileSync(file, chunk);
        } catch (error) {
          this.rawLogs.delete(file);
          this.log.appendLine(errorText(error));
        }
      }
    };
  }

  private timeline(document: vscode.TextDocument, lemma: IpmLemma) {
    const cached = this.cache.get(document);
    if (cached?.version === document.version) return cached.promise;
    this.drop(document);
    const config = vscode.workspace.getConfiguration("dafnyIpm", document.uri);
    const abort = new AbortController();
    const promise = replay(document.getText(), lemma, {
      localBackendPath: config.get<string>("localBackendPath", "").trim(),
      dockerCommand: config.get("dockerCommand", "docker"), container: config.get<string>("container", "").trim(),
      prototypeDir: config.get("prototypeDir", "/app/workdir"), timeoutMs: config.get<number>("stepTimeoutSeconds", 120) * 1000,
    }, abort.signal, this.sessionLog(document, abort.signal)).then(run => buildTimeline(lemma, run));
    vscode.window.setStatusBarMessage("$(sync~spin) Dafny IPM · Se calculează pașii demonstrației", promise);
    const entry = { version: document.version, abort, promise };
    this.cache.set(document, entry);
    void promise.catch(() => { if (this.cache.get(document) === entry) this.cache.delete(document); });
    return promise;
  }

  async provideHover(document: vscode.TextDocument, position: vscode.Position, token: vscode.CancellationToken) {
    const lemma = findIpmLemma(document.getText());
    if (!lemma || position.line < lemma.ipmLine || position.line > lemma.lastLine) return;
    const version = document.version;
    const md = new vscode.MarkdownString();
    try {
      const trace = await this.timeline(document, lemma);
      if (token.isCancellationRequested || document.version !== version) return;
      const index = stepAtLine(trace.frames, position.line);
      const frame = trace.frames[index];
      md.appendMarkdown("**Dafny IPM** · După linia " + (frame.line + 1) + "\n\n");
      if (frame.tactic) md.appendCodeblock(frame.tactic, "text");
      if (!frame.state) {
        md.appendText("Toate obiectivele sunt închise.");
      } else {
        const state = frame.state;
        const count = state.goalsRemaining ?? (1 + state.otherGoals.length);
        md.appendText(count === 1 ? "1 obiectiv deschis" : count + " obiective deschise");
        md.appendMarkdown("\n\n**De demonstrat**\n");
        md.appendCodeblock(state.goal, "dafny");
        const facts = [
          ...frame.changes.removed.map(h => "- " + h),
          ...state.hypotheses.map(h => (index && frame.changes.added.includes(h) ? "+ " : "  ") + h),
        ];
        if (facts.length) {
          md.appendMarkdown("\n**Ipoteze**\n");
          md.appendCodeblock(facts.join("\n"), "diff");
        }
        if (state.otherGoals.length) md.appendCodeblock(state.otherGoals.join("\n"), "text");
      }
    } catch (error) {
      if (token.isCancellationRequested || document.version !== version) return;
      md.appendText("Dafny IPM · " + errorText(error));
    }
    return new vscode.Hover(md);
  }

  private ensurePanel() {
    if (this.panel) return this.panel;
    const media = vscode.Uri.joinPath(this.extension, "media");
    const out = vscode.Uri.joinPath(this.extension, "out");
    const panel = vscode.window.createWebviewPanel("dafnyIpm.navigator", "Dafny IPM · Navigator",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, localResourceRoots: [media, out] });
    this.panel = panel;
    panel.webview.onDidReceiveMessage(message => {
      if (panel !== this.panel) return;
      if (message?.type === "ready") this.post();
      else if (message?.revision === this.revision) {
        if (message.type === "jump") void this.jump(message.index).catch(error => vscode.window.showErrorMessage(errorText(error)));
        if (message.type === "retry" && this.document) void this.load(this.document);
      }
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.document = undefined;
      this.invalidate();
    });
    panel.webview.html = webviewShell(panel.webview,
      panel.webview.asWebviewUri(vscode.Uri.joinPath(media, "navigator.css")).toString(),
      panel.webview.asWebviewUri(vscode.Uri.joinPath(out, "webview.js")).toString());
    return panel;
  }

  private async open(uri?: vscode.Uri) {
    try {
      const active = vscode.window.activeTextEditor?.document;
      const target = uri ?? (active?.uri.scheme === "file" && active.fileName.toLowerCase().endsWith(".dfy") ? active.uri :
        this.document?.uri ?? vscode.Uri.joinPath(this.extension, "examples", "example1.dfy"));
      const document = await vscode.workspace.openTextDocument(target);
      const editor = vscode.window.visibleTextEditors.find(e => e.document === document) ??
        await vscode.window.showTextDocument(document, { viewColumn: this.column, preview: false });
      this.column = editor.viewColumn ?? vscode.ViewColumn.One;
      this.document = document;
      const panel = this.ensurePanel();
      panel.reveal(panel.viewColumn, true);
      await this.load(document, true);
    } catch (error) {
      void vscode.window.showErrorMessage("Dafny IPM · " + errorText(error));
    }
  }

  private invalidate() {
    this.revision++;
    clearTimeout(this.timer);
    this.trace = undefined;
    this.decorate();
    void vscode.commands.executeCommand("setContext", "dafnyIpm.navigatorReady", false);
  }

  private schedule() {
    this.invalidate();
    this.markup = statusMarkup("Actualizez starea demonstrației…");
    this.post();
    this.timer = setTimeout(() => { if (this.document) void this.load(this.document); }, 550);
  }

  private async load(document: vscode.TextDocument, opening = false) {
    this.invalidate();
    const revision = this.revision;
    const lemma = findIpmLemma(document.getText());
    this.markup = statusMarkup(lemma ? "Citesc obiectivele din backendul IPM…" : "Deschide o lemă cu postcondiția marcată {:ipm}.");
    this.post();
    if (!lemma) return;
    try {
      const trace = await this.timeline(document, lemma);
      if (revision !== this.revision) return;
      this.trace = trace;
      const line = this.sourceEditor()?.selection.active.line ?? 0;
      const outside = line < lemma.ipmLine || line > lemma.lastLine;
      const firstCase = trace.frames.findIndex(f => f.tactic?.startsWith("case "));
      const index = outside && opening ? Math.max(0, firstCase) : stepAtLine(trace.frames, line);
      this.display(index);
      void vscode.commands.executeCommand("setContext", "dafnyIpm.navigatorReady", true);
      if (outside && opening) await this.jump(index);
    } catch (error) {
      if (revision !== this.revision) return;
      this.markup = statusMarkup(errorText(error), true);
      this.post();
    }
  }

  private sourceEditor() {
    return vscode.window.visibleTextEditors.find(editor => editor.document === this.document && editor.viewColumn === this.column) ??
      vscode.window.visibleTextEditors.find(editor => editor.document === this.document);
  }

  private async jump(index: number) {
    const trace = this.trace;
    const document = this.document;
    if (!trace || !document || !Number.isInteger(index) || index < 0 || index >= trace.frames.length) return;
    const editor = this.sourceEditor() ?? await vscode.window.showTextDocument(document, { viewColumn: this.column, preserveFocus: true });
    if (trace !== this.trace || document !== this.document) return;
    const line = document.lineAt(trace.frames[index].line);
    const at = line.range.start.translate(0, line.firstNonWhitespaceCharacterIndex);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(line.range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    this.display(index);
  }

  private display(index: number) {
    if (!this.trace || !this.document) return;
    this.selected = index;
    this.markup = renderSnapshot(this.trace, index, basename(this.document.fileName));
    this.post();
    this.decorate();
  }

  private post() {
    if (this.panel) void this.panel.webview.postMessage({ type: "render", revision: this.revision, html: this.markup });
  }

  private decorate() {
    for (const editor of vscode.window.visibleTextEditors) {
      const frames = editor.document === this.document ? this.trace?.frames : undefined;
      const ranges = frames?.map(frame => editor.document.lineAt(frame.line).range) ?? [];
      editor.setDecorations(this.checkpoints, ranges.filter((_, i) => i !== this.selected));
      editor.setDecorations(this.current, ranges[this.selected] ? [ranges[this.selected]] : []);
    }
  }

  dispose() {
    this.panel?.dispose();
    for (const document of this.cache.keys()) this.drop(document);
    clearTimeout(this.timer);
    this.subscriptions.forEach(item => item.dispose());
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

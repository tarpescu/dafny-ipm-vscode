import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { analyzeFile } from "./backend";
import { formatHoverMarkdown, renderConditionsView, statusMarkup, webviewShell } from "./navigatorView";
import {
  AnalysisResult,
  clean,
  conditionIndexAtPosition,
  conditionsAtPosition,
} from "./parser";
import { hasIpmAnnotations } from "./proofScript";

interface Cached {
  version: number;
  abort: AbortController;
  promise: Promise<AnalysisResult>;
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
  private analysis?: AnalysisResult;
  private selected = 0;
  private revision = 0;
  private timer?: NodeJS.Timeout;
  private markup = "";

  constructor(private readonly extension: vscode.Uri) {
    const icon = (name: string) => vscode.Uri.joinPath(extension, "media", name);
    this.checkpoints = vscode.window.createTextEditorDecorationType({
      gutterIconPath: icon("checkpoint.svg"),
      gutterIconSize: "contain",
    });
    this.current = vscode.window.createTextEditorDecorationType({
      gutterIconPath: icon("current.svg"),
      gutterIconSize: "contain",
      isWholeLine: true,
      backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"),
      borderWidth: "0 0 0 2px",
      borderStyle: "solid",
      borderColor: new vscode.ThemeColor("focusBorder"),
    });
    this.subscriptions.push(
      this.checkpoints,
      this.current,
      this.log,
      vscode.languages.registerHoverProvider({ scheme: "file", pattern: "**/*.dfy" }, this),
      vscode.commands.registerCommand("dafnyIpm.openNavigator", (uri?: vscode.Uri) => this.open(uri)),
      vscode.commands.registerCommand("dafnyIpm.nextStep", () => this.jump(this.selected + 1)),
      vscode.commands.registerCommand("dafnyIpm.previousStep", () => this.jump(this.selected - 1)),
      vscode.window.onDidChangeTextEditorSelection(({ textEditor, selections }) => {
        if (textEditor.document !== this.document || !this.analysis || !selections.length) return;
        const pos = selections[0].active;
        const next = conditionIndexAtPosition(this.analysis.conditions, pos.line, pos.character);
        if (next >= 0 && next !== this.selected) this.display(next);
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
    let file: string | undefined;
    if (folder?.scheme === "file") {
      try {
        const dir = join(folder.fsPath, ".ipm");
        mkdirSync(dir, { recursive: true });
        const path = join(dir, "last-run.log");
        writeFileSync(path, "");
        this.rawLogs.set(path, signal);
        file = path;
      } catch (error) {
        this.log.appendLine(errorText(error));
      }
    }
    return (chunk: string) => {
      if (signal.aborted) return;
      this.log.append(clean(chunk));
      if (file && this.rawLogs.get(file) === signal) {
        try {
          appendFileSync(file, chunk);
        } catch (error) {
          this.rawLogs.delete(file);
          this.log.appendLine(errorText(error));
        }
      }
    };
  }

  private analyze(document: vscode.TextDocument): Promise<AnalysisResult> {
    const cached = this.cache.get(document);
    if (cached?.version === document.version) return cached.promise;
    this.drop(document);
    const config = vscode.workspace.getConfiguration("dafnyIpm", document.uri);
    const abort = new AbortController();
    const promise = analyzeFile(
      document.getText(),
      {
        localBackendPath: config.get<string>("localBackendPath", "").trim(),
        pythonScriptsDir: config.get<string>("pythonScriptsDir", "").trim(),
        extensionPath: this.extension.fsPath,
        dockerCommand: config.get("dockerCommand", "docker"),
        container: config.get<string>("container", "").trim(),
        prototypeDir: config.get("prototypeDir", "/app/workdir"),
        timeoutMs: config.get<number>("stepTimeoutSeconds", 120) * 1000,
      },
      abort.signal,
      this.sessionLog(document, abort.signal),
    );
    vscode.window.setStatusBarMessage("$(sync~spin) Dafny IPM · Se extrag condițiile {:ipm}", promise);
    const entry = { version: document.version, abort, promise };
    this.cache.set(document, entry);
    void promise.catch(() => {
      if (this.cache.get(document) === entry) this.cache.delete(document);
    });
    return promise;
  }

  async provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.Hover | undefined> {
    if (!hasIpmAnnotations(document.getText())) return;
    const version = document.version;
    try {
      const result = await this.analyze(document);
      if (token.isCancellationRequested || document.version !== version) return;
      const matched = conditionsAtPosition(result.conditions, position.line, position.character);
      if (!matched.length) return;
      const md = new vscode.MarkdownString(formatHoverMarkdown(matched));
      const first = matched[0];
      const maxLine = Math.max(0, document.lineCount - 1);
      const startLine = Math.min(Math.max(0, first.clauseLine), maxLine);
      const endLine = Math.min(Math.max(startLine, first.endLine), maxLine);
      const range = new vscode.Range(
        new vscode.Position(startLine, Math.max(0, first.clauseColumn)),
        new vscode.Position(endLine, Math.max(0, first.endColumn)),
      );
      return new vscode.Hover(md, range);
    } catch (error) {
      if (token.isCancellationRequested || document.version !== version) return;
      const md = new vscode.MarkdownString();
      md.appendText("Dafny IPM · " + errorText(error));
      return new vscode.Hover(md);
    }
  }

  private ensurePanel() {
    if (this.panel) return this.panel;
    const media = vscode.Uri.joinPath(this.extension, "media");
    const out = vscode.Uri.joinPath(this.extension, "out");
    const panel = vscode.window.createWebviewPanel(
      "dafnyIpm.navigator",
      "Dafny IPM · Condiții",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, localResourceRoots: [media, out] },
    );
    this.panel = panel;
    panel.webview.onDidReceiveMessage(message => {
      if (panel !== this.panel) return;
      if (message?.type === "ready") this.post();
      else if (message?.revision === this.revision) {
        if (message.type === "jump")
          void this.jump(message.index).catch(error => vscode.window.showErrorMessage(errorText(error)));
        if (message.type === "retry" && this.document) void this.load(this.document);
      }
    });
    panel.onDidDispose(() => {
      this.panel = undefined;
      this.document = undefined;
      this.invalidate();
    });
    panel.webview.html = webviewShell(
      panel.webview,
      panel.webview.asWebviewUri(vscode.Uri.joinPath(media, "navigator.css")).toString(),
      panel.webview.asWebviewUri(vscode.Uri.joinPath(out, "webview.js")).toString(),
    );
    return panel;
  }

  private async open(uri?: vscode.Uri) {
    try {
      const active = vscode.window.activeTextEditor?.document;
      const target =
        uri ??
        (active?.uri.scheme === "file" && active.fileName.toLowerCase().endsWith(".dfy")
          ? active.uri
          : this.document?.uri ?? vscode.Uri.joinPath(this.extension, "examples", "example1.dfy"));
      const document = await vscode.workspace.openTextDocument(target);
      const editor =
        vscode.window.visibleTextEditors.find(e => e.document === document) ??
        (await vscode.window.showTextDocument(document, { viewColumn: this.column, preview: false }));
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
    this.analysis = undefined;
    this.decorate();
    void vscode.commands.executeCommand("setContext", "dafnyIpm.navigatorReady", false);
  }

  private schedule() {
    this.invalidate();
    this.markup = statusMarkup("Actualizez condițiile de demonstrare…");
    this.post();
    this.timer = setTimeout(() => {
      if (this.document) void this.load(this.document);
    }, 550);
  }

  private async load(document: vscode.TextDocument, opening = false) {
    this.invalidate();
    const revision = this.revision;
    const hasIpm = hasIpmAnnotations(document.getText());
    this.markup = statusMarkup(
      hasIpm
        ? "Extrag condițiile {:ipm} din backend…"
        : "Deschide un fișier Dafny care conține cel puțin o condiție marcată cu {:ipm}.",
    );
    this.post();
    if (!hasIpm) return;
    try {
      const result = await this.analyze(document);
      if (revision !== this.revision) return;
      this.analysis = result;
      const pos = this.sourceEditor()?.selection.active;
      const matched = pos ? conditionIndexAtPosition(result.conditions, pos.line, pos.character) : -1;
      const index = matched >= 0 ? matched : 0;
      this.display(index);
      void vscode.commands.executeCommand("setContext", "dafnyIpm.navigatorReady", result.conditions.length > 0);
      if (opening && matched < 0 && result.conditions.length > 0) await this.jump(index);
    } catch (error) {
      if (revision !== this.revision) return;
      this.markup = statusMarkup(errorText(error), true);
      this.post();
    }
  }

  private sourceEditor() {
    return (
      vscode.window.visibleTextEditors.find(editor => editor.document === this.document && editor.viewColumn === this.column) ??
      vscode.window.visibleTextEditors.find(editor => editor.document === this.document)
    );
  }

  private async jump(index: number) {
    const analysis = this.analysis;
    const document = this.document;
    if (!analysis || !document || !Number.isInteger(index) || index < 0 || index >= analysis.conditions.length) return;
    const editor =
      this.sourceEditor() ??
      (await vscode.window.showTextDocument(document, { viewColumn: this.column, preserveFocus: true }));
    if (analysis !== this.analysis || document !== this.document) return;
    const cond = analysis.conditions[index];
    const lineIdx = Math.min(Math.max(0, cond.line), Math.max(0, document.lineCount - 1));
    const docLine = document.lineAt(lineIdx);
    const colIdx = Math.min(Math.max(0, cond.column), docLine.text.length);
    const at = new vscode.Position(lineIdx, colIdx);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(docLine.range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    this.display(index);
  }

  private display(index: number) {
    if (!this.analysis || !this.document) return;
    this.selected = Math.max(0, Math.min(index, Math.max(0, this.analysis.conditions.length - 1)));
    this.markup = renderConditionsView(this.analysis, this.selected, basename(this.document.fileName));
    this.post();
    this.decorate();
  }

  private post() {
    if (this.panel) void this.panel.webview.postMessage({ type: "render", revision: this.revision, html: this.markup });
  }

  private decorate() {
    for (const editor of vscode.window.visibleTextEditors) {
      const conditions = editor.document === this.document ? this.analysis?.conditions : undefined;
      if (!conditions?.length) {
        editor.setDecorations(this.checkpoints, []);
        editor.setDecorations(this.current, []);
        continue;
      }
      const maxLine = Math.max(0, editor.document.lineCount - 1);
      const selectedLine = Math.min(Math.max(0, conditions[this.selected]?.line ?? 0), maxLine);
      const otherLines = new Set<number>();
      for (const cond of conditions) {
        const l = Math.min(Math.max(0, cond.line), maxLine);
        if (l !== selectedLine) otherLines.add(l);
      }
      editor.setDecorations(
        this.checkpoints,
        [...otherLines].map(l => editor.document.lineAt(l).range),
      );
      editor.setDecorations(this.current, [editor.document.lineAt(selectedLine).range]);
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

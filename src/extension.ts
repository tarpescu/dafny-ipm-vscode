import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as vscode from "vscode";
import { sessionCommand } from "./backend";
import { ProofNavigator } from "./navigator";
import { findIpmLemma, withEmptyBody } from "./proofScript";

const commandId = "dafnyIpm.startProof";
const taskType = "dafny-ipm";

export function activate(context: vscode.ExtensionContext): void {
  let starting = false;
  const startProof = vscode.commands.registerCommand(commandId, async () => {
    if (starting || vscode.tasks.taskExecutions.some(({ task }) => task.definition.type === taskType)) {
      void vscode.window.showInformationMessage("O sesiune Dafny IPM este deja deschisă.");
      return;
    }
    starting = true;
    try {
      const example = vscode.Uri.joinPath(context.extensionUri, "examples", "example1.dfy");
      const document = await vscode.workspace.openTextDocument(example);
      await vscode.window.showTextDocument(document, { preview: false });
      await startTerminal(document);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage("Pornirea sesiunii Dafny IPM a eșuat. " + message);
    } finally {
      starting = false;
    }
  });
  context.subscriptions.push(startProof, new ProofNavigator(context.extensionUri));
}

async function startTerminal(document: vscode.TextDocument) {
  const text = document.getText();
  const lemma = findIpmLemma(text);
  if (!lemma) throw new Error("Exemplul trebuie să conțină o lemă cu ensures {:ipm}.");
  const config = vscode.workspace.getConfiguration("dafnyIpm", document.uri);
  const backend = config.get<string>("localBackendPath", "").trim();
  const session = await mkdtemp(join(tmpdir(), "dafny-ipm-terminal-"));
  const release = () => rm(session, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  let onEnd: vscode.Disposable | undefined;
  try {
    const source = join(session, "example1.dfy");
    await writeFile(source, withEmptyBody(text, lemma), "utf8");
    const command = sessionCommand(backend, source, true, config.get<string>("dockerCommand", "docker"));
    if (backend) {
      await vscode.workspace.fs.stat(vscode.Uri.file(command.command));
      await vscode.workspace.fs.stat(vscode.Uri.file(join(backend, "workdir", "dafny-incipm.py")));
    }
    const execution = new vscode.ProcessExecution(command.command, command.args, {
      cwd: command.cwd, env: backend ? { PATH: command.env!.PATH!, PYTHONUTF8: "1" } : undefined,
    });
    const task = new vscode.Task(
      { type: taskType, example: "example1", session: basename(session) },
      vscode.workspace.getWorkspaceFolder(document.uri) ?? vscode.TaskScope.Workspace,
      "Start Proof", "Dafny IPM", execution, [],
    );
    task.presentationOptions = {
      echo: false, reveal: vscode.TaskRevealKind.Always, focus: true,
      panel: vscode.TaskPanelKind.Dedicated, clear: true, close: false,
    };
    onEnd = vscode.tasks.onDidEndTask(({ execution }) => {
      if (execution.task.definition.session !== task.definition.session) return;
      onEnd?.dispose();
      void release().catch(error => console.warn("Dafny IPM", error));
    });
    await vscode.tasks.executeTask(task);
  } catch (error) {
    onEnd?.dispose();
    await release();
    throw error;
  }
}

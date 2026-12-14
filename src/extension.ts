import * as vscode from "vscode";
import { ProofNavigator } from "./navigator";

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(new ProofNavigator(context.extensionUri));
}

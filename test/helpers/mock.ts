export interface SecretStorageMock {
  store(key: string, value: string): Promise<void>;
  get(key: string): Promise<string | undefined>;
  delete(key: string): Promise<void>;
  onDidChange(listener: (e: { key: string }) => void): { dispose(): void };
  _store: Map<string, string>;
}

export interface VscodeMock {
  vscode: any;
  config: Record<string, unknown>;
  messages: { info: string[]; warn: string[]; error: string[] };
  state: {
    inputBoxResult: string | undefined;
    errorChoice: string | undefined;
    models: any[];
    lmSelector: unknown;
    commands: unknown[][];
    panels: any[];
    clipboard: string[];
  };
  reset(): void;
  createSecretStorage(): SecretStorageMock;
  LanguageModelError: new (message: string, code?: string) => Error & { code: string };
}

export const mock: VscodeMock = require('./vscode-mock.cjs');

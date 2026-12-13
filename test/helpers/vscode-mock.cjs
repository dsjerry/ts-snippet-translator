const config = {};
const messages = { info: [], warn: [], error: [] };
const state = { inputBoxResult: undefined, errorChoice: undefined, models: [], lmSelector: undefined, commands: [] };

class LanguageModelError extends Error {
  constructor(message, code = 'Unknown') {
    super(message);
    this.code = code;
  }
}

class CancellationTokenSource {
  constructor() {
    this.token = { isCancellationRequested: false };
    this.disposed = false;
  }
  cancel() {
    this.token.isCancellationRequested = true;
  }
  dispose() {
    this.disposed = true;
  }
}

const vscode = {
  ViewColumn: { Beside: 2 },
  ConfigurationTarget: { Global: 1 },
  Uri: {
    file: (p) => ({ fsPath: p, toString: () => `file://${p}` }),
    joinPath: (base, ...segments) => {
      const p = [base.fsPath, ...segments].join('/');
      return { fsPath: p, toString: () => `file://${p}` };
    },
  },
  workspace: {
    workspaceFolders: undefined,
    getConfiguration: (section) => ({
      get: (key, fallback) => (config[`${section}.${key}`] !== undefined ? config[`${section}.${key}`] : fallback),
      inspect: (key) => ({ globalValue: config[`${section}.${key}`] }),
      update: async (key, value) => {
        const full = `${section}.${key}`;
        if (value === undefined) delete config[full];
        else config[full] = value;
      },
    }),
    onDidChangeConfiguration: () => ({ dispose() {} }),
  },
  window: {
    showInputBox: async () => state.inputBoxResult,
    showInformationMessage: async (m) => {
      messages.info.push(m);
    },
    showWarningMessage: async (m) => {
      messages.warn.push(m);
    },
    showErrorMessage: async (m, ...actions) => {
      messages.error.push(m);
      return state.errorChoice ?? actions[0];
    },
  },
  commands: {
    executeCommand: async (...args) => {
      state.commands.push(args);
    },
  },
  lm: {
    selectChatModels: async (selector) => {
      state.lmSelector = selector;
      return state.models;
    },
  },
  LanguageModelError,
  LanguageModelChatMessage: { User: (content) => ({ role: 'user', content }) },
  CancellationTokenSource,
};

function createSecretStorage() {
  const store = new Map();
  const listeners = [];
  return {
    store: async (key, value) => {
      store.set(key, value);
      listeners.forEach((l) => l({ key }));
    },
    get: async (key) => store.get(key),
    delete: async (key) => {
      store.delete(key);
      listeners.forEach((l) => l({ key }));
    },
    onDidChange: (listener) => {
      listeners.push(listener);
      return { dispose() {} };
    },
    _store: store,
  };
}

function reset() {
  for (const key of Object.keys(config)) delete config[key];
  messages.info.length = 0;
  messages.warn.length = 0;
  messages.error.length = 0;
  state.inputBoxResult = undefined;
  state.errorChoice = undefined;
  state.models = [];
  state.lmSelector = undefined;
  state.commands.length = 0;
}

module.exports = { vscode, config, messages, state, reset, createSecretStorage, LanguageModelError };

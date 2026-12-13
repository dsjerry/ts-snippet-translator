const Module = require('node:module');
const mock = require('./vscode-mock.cjs');

const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'vscode' ? mock.vscode : originalLoad.call(this, request, ...rest);
};

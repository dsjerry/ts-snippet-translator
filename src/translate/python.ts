import type { Diagnostics } from './diagnostics';
import type { IrExpr, IrModule, IrParam, IrStmt, IrType } from './ir';

export function emitPython(module: IrModule, diagnostics: Diagnostics): string {
  const emitter = new PythonEmitter(diagnostics);
  const body = emitter.emitStatements(module.statements, 0);
  const lines = emitter.usesMath ? ['import math', '', ...body] : body;
  return lines.join('\n').replace(/\n+$/, '') + (lines.length ? '\n' : '');
}

function pyString(value: string, quote: string): string {
  let out = quote;
  for (const ch of value) {
    if (ch === '\\') out += '\\\\';
    else if (ch === quote) out += `\\${quote}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch.charCodeAt(0) < 0x20) out += `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return out + quote;
}

function escapeFStringLiteral(value: string): string {
  let out = '';
  for (const ch of value) {
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === '{') out += '{{';
    else if (ch === '}') out += '}}';
    else if (ch.charCodeAt(0) < 0x20) out += `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return out;
}

const IDENT_BUILTINS: Record<string, { to: string; note: string }> = {
  parseInt: { to: 'int', note: '`parseInt` 映射为 `int`（解析失败时抛出 ValueError，而不是返回 NaN）。' },
  parseFloat: { to: 'float', note: '`parseFloat` 映射为 `float`。' },
  Number: { to: 'float', note: '`Number(...)` 映射为 `float(...)`。' },
  String: { to: 'str', note: '`String(...)` 映射为 `str(...)`。' },
  Boolean: { to: 'bool', note: '`Boolean(...)` 映射为 `bool(...)`。' },
};

const METHOD_MAP: Record<string, { to: string; note: string }> = {
  push: { to: 'append', note: '`Array.push` 映射为 `list.append`。' },
  toUpperCase: { to: 'upper', note: '`toUpperCase` 映射为 `upper`。' },
  toLowerCase: { to: 'lower', note: '`toLowerCase` 映射为 `lower`。' },
  trim: { to: 'strip', note: '`trim` 映射为 `strip`。' },
  startsWith: { to: 'startswith', note: '`startsWith` 映射为 `startswith`。' },
  endsWith: { to: 'endswith', note: '`endsWith` 映射为 `endswith`。' },
};

function containsContinue(stmts: IrStmt[]): boolean {
  for (const stmt of stmts) {
    if (stmt.kind === 'continue') return true;
    if (stmt.kind === 'func') continue;
    if (stmt.kind === 'if') {
      if (containsContinue(stmt.consequent) || (stmt.alternate && containsContinue(stmt.alternate))) return true;
    } else if (stmt.kind === 'while' || stmt.kind === 'forOf' || stmt.kind === 'for' || stmt.kind === 'block') {
      if (containsContinue(stmt.body)) return true;
    }
  }
  return false;
}

class PythonEmitter {
  usesMath = false;

  constructor(private readonly diagnostics: Diagnostics) {}

  private pad(level: number): string {
    return '    '.repeat(level);
  }

  emitStatements(stmts: IrStmt[], level: number): string[] {
    return stmts.flatMap((stmt) => this.emitStmt(stmt, level));
  }

  private emitBlock(stmts: IrStmt[], level: number): string[] {
    const lines = this.emitStatements(stmts, level);
    return lines.length ? lines : [`${this.pad(level)}pass`];
  }

  private emitStmt(stmt: IrStmt, level: number): string[] {
    const p = this.pad(level);
    switch (stmt.kind) {
      case 'var':
        this.diagnostics.add('info', 'semantic', 'TS 的 `const` / `let` 在 Python 中没有等价物，统一按普通变量赋值处理。');
        if (stmt.init === undefined) {
          this.diagnostics.add('warning', 'semantic', `变量 \`${stmt.name}\` 没有初始值，已映射为 \`None\`，请按需调整。`);
          return [`${p}${stmt.name} = None`];
        }
        return [`${p}${stmt.name} = ${this.emitExpr(stmt.init)}`];
      case 'func': {
        if (stmt.async) {
          this.diagnostics.add('warning', 'semantic', '`async/await` 映射为 Python 的 `async`/`await`，但 Promise 与协程的调度模型不同，请人工校验。');
        }
        const params = stmt.params.map((param) => this.emitParam(param)).join(', ');
        const ret = this.emitTypeHint(stmt.returnType);
        const keyword = stmt.async ? 'async def' : 'def';
        const head = `${p}${keyword} ${stmt.name}(${params})${ret ? ` -> ${ret}` : ''}:`;
        return [head, ...this.emitBlock(stmt.body, level + 1), ''];
      }
      case 'if': {
        const lines = [`${p}if ${this.emitExpr(stmt.test)}:`, ...this.emitBlock(stmt.consequent, level + 1)];
        if (stmt.alternate) {
          if (stmt.alternate.length === 1 && stmt.alternate[0].kind === 'if') {
            const nested = this.emitStmt(stmt.alternate[0], level);
            nested[0] = nested[0].replace(/^(\s*)if /, '$1elif ');
            lines.push(...nested);
          } else {
            lines.push(`${p}else:`, ...this.emitBlock(stmt.alternate, level + 1));
          }
        }
        return lines;
      }
      case 'while':
        return [`${p}while ${this.emitExpr(stmt.test)}:`, ...this.emitBlock(stmt.body, level + 1)];
      case 'for': {
        this.diagnostics.add('info', 'semantic', 'TS 的经典 `for` 循环已改写为 Python 的 `while` 循环。', stmt.line);
        if (containsContinue(stmt.body)) {
          this.diagnostics.add(
            'error',
            'gap',
            '经典 `for` 循环中的 `continue` 在改写为 `while` 后不会执行更新表达式，可能导致死循环，请人工调整。',
            stmt.line,
          );
        }
        const lines: string[] = [];
        if (stmt.init) lines.push(...this.emitStatements(stmt.init, level));
        lines.push(`${p}while ${stmt.test ? this.emitExpr(stmt.test) : 'True'}:`);
        const inner = this.emitStatements(stmt.body, level + 1);
        if (stmt.update) inner.push(...this.emitStmt(stmt.update, level + 1));
        lines.push(...(inner.length ? inner : [`${this.pad(level + 1)}pass`]));
        return lines;
      }
      case 'forOf':
        this.diagnostics.add('info', 'semantic', '`for...of` 映射为 Python 的 `for ... in`（遍历可迭代对象）。');
        return [`${p}for ${stmt.name} in ${this.emitExpr(stmt.iterable)}:`, ...this.emitBlock(stmt.body, level + 1)];
      case 'return':
        return [stmt.value ? `${p}return ${this.emitExpr(stmt.value)}` : `${p}return`];
      case 'expr':
        return [`${p}${this.emitExpr(stmt.expr)}`];
      case 'update':
        return [`${p}${this.emitExpr(stmt.target)} ${stmt.op === '++' ? '+=' : '-='} 1`];
      case 'break':
        return [`${p}break`];
      case 'continue':
        return [`${p}continue`];
      case 'block':
        return this.emitStatements(stmt.body, level);
      case 'unsupported':
        return [`${p}# TODO: 无法自动转换的 TS 代码（${stmt.reason}）：${stmt.text}`];
    }
  }

  private emitParam(param: IrParam): string {
    if (param.rest) return `*${param.name}`;
    let hint = this.emitTypeHint(param.type);
    if (param.optional && hint) hint = `${hint} | None`;
    let out = hint ? `${param.name}: ${hint}` : param.name;
    if (param.default) out += ` = ${this.emitExpr(param.default)}`;
    else if (param.optional) out += ' = None';
    return out;
  }

  private emitTypeHint(type: IrType): string | undefined {
    switch (type.kind) {
      case 'number':
        this.diagnostics.add('info', 'type', 'TS 的 `number` 映射为 Python 的 `float`（Python 区分 int 与 float）。');
        return 'float';
      case 'string':
        return 'str';
      case 'boolean':
        return 'bool';
      case 'void':
        return 'None';
      case 'any':
        return undefined;
      case 'literal':
        return typeof type.value === 'string' ? 'str' : typeof type.value === 'number' ? 'float' : 'bool';
      case 'array': {
        const element = this.emitTypeHint(type.element);
        this.diagnostics.add('info', 'type', '`T[]` / `Array<T>` 映射为 Python 的 `list[T]`（需要 Python 3.9+）。');
        return element ? `list[${element}]` : 'list';
      }
      case 'map': {
        const key = this.emitTypeHint(type.key);
        const value = this.emitTypeHint(type.value);
        this.diagnostics.add('info', 'type', '`Record<K, V>` / 索引签名映射为 Python 的 `dict[K, V]`（需要 Python 3.9+）。');
        return key && value ? `dict[${key}, ${value}]` : 'dict';
      }
      case 'tuple': {
        const elements = type.elements.map((e) => this.emitTypeHint(e));
        return elements.every(Boolean) ? `tuple[${elements.join(', ')}]` : 'tuple';
      }
      case 'optional': {
        this.diagnostics.add('info', 'type', '可选类型 `T | undefined` 映射为 Python 的 `T | None`（需要 Python 3.10+）。');
        const inner = this.emitTypeHint(type.inner);
        return inner ? `${inner} | None` : undefined;
      }
      case 'promise': {
        this.diagnostics.add('warning', 'semantic', '`Promise<T>` 映射为 Python 协程的返回类型 `T`（配合 `async def` / `await`）。');
        return this.emitTypeHint(type.inner);
      }
    }
  }

  private emitExpr(expr: IrExpr, inFString = false): string {
    switch (expr.kind) {
      case 'number':
        return expr.raw;
      case 'string':
        return pyString(expr.value, inFString ? "'" : '"');
      case 'boolean':
        return expr.value ? 'True' : 'False';
      case 'nullish':
        return 'None';
      case 'ident':
        return expr.name;
      case 'binary': {
        let op = expr.op;
        if (op === '===') op = '==';
        else if (op === '!==') op = '!=';
        else if (op === '&&') op = 'and';
        else if (op === '||') op = 'or';
        if (expr.op === '===' || expr.op === '!==') {
          this.diagnostics.add('info', 'semantic', 'TS 的 `===` / `!==` 映射为 Python 的 `==` / `!=`。');
        }
        return `(${this.emitExpr(expr.left, inFString)} ${op} ${this.emitExpr(expr.right, inFString)})`;
      }
      case 'unary':
        if (expr.op === '!') return `(not ${this.emitExpr(expr.operand, inFString)})`;
        return `(${expr.op}${this.emitExpr(expr.operand, inFString)})`;
      case 'assign':
        return `${this.emitExpr(expr.target, inFString)} ${expr.op} ${this.emitExpr(expr.value, inFString)}`;
      case 'call':
        return this.emitCall(expr, inFString);
      case 'member':
        return this.emitMember(expr, inFString);
      case 'index':
        return `${this.emitExpr(expr.object, inFString)}[${this.emitExpr(expr.index, inFString)}]`;
      case 'array':
        return `[${expr.elements.map((e) => this.emitExpr(e, inFString)).join(', ')}]`;
      case 'object':
        return `{${expr.props.map((prop) => `${pyString(prop.key, '"')}: ${this.emitExpr(prop.value, inFString)}`).join(', ')}}`;
      case 'template':
        return this.emitTemplate(expr);
      case 'conditional':
        return `(${this.emitExpr(expr.consequent, inFString)} if ${this.emitExpr(expr.test, inFString)} else ${this.emitExpr(expr.alternate, inFString)})`;
      case 'await':
        return `await ${this.emitExpr(expr.value, inFString)}`;
      case 'unsupported':
        return 'None';
    }
  }

  private emitCall(expr: Extract<IrExpr, { kind: 'call' }>, inFString: boolean): string {
    const args = expr.args.map((a) => this.emitExpr(a, inFString)).join(', ');
    const callee = expr.callee;

    if (callee.kind === 'ident') {
      const mapped = IDENT_BUILTINS[callee.name];
      if (mapped) {
        this.diagnostics.add('info', 'api', mapped.note);
        return `${mapped.to}(${args})`;
      }
      return `${callee.name}(${args})`;
    }

    if (callee.kind === 'member') {
      if (callee.object.kind === 'ident' && callee.object.name === 'console' && callee.property === 'log') {
        this.diagnostics.add('info', 'api', '`console.log` 映射为 `print`。');
        return `print(${args})`;
      }
      if (callee.object.kind === 'ident' && callee.object.name === 'Math') {
        const mathCall = this.mapMathCall(callee.property, args);
        if (mathCall) return mathCall;
      }
      const method = METHOD_MAP[callee.property];
      if (method) {
        this.diagnostics.add('info', 'api', method.note);
        return `${this.emitExpr(callee.object, inFString)}.${method.to}(${args})`;
      }
      return `${this.emitExpr(callee.object, inFString)}.${callee.property}(${args})`;
    }

    return `${this.emitExpr(callee, inFString)}(${args})`;
  }

  private mapMathCall(property: string, args: string): string | undefined {
    switch (property) {
      case 'floor':
      case 'ceil':
      case 'sqrt':
      case 'pow':
        this.usesMath = true;
        this.diagnostics.add('info', 'api', `\`Math.${property}\` 映射为 \`math.${property}\`（自动添加 \`import math\`）。`);
        return `math.${property}(${args})`;
      case 'abs':
      case 'max':
      case 'min':
      case 'round':
        this.diagnostics.add('info', 'api', `\`Math.${property}\` 映射为 Python 内建 \`${property}\`。`);
        return `${property}(${args})`;
      default:
        return undefined;
    }
  }

  private emitMember(expr: Extract<IrExpr, { kind: 'member' }>, inFString: boolean): string {
    if (expr.property === 'length') {
      this.diagnostics.add('info', 'api', '`.length` 映射为 `len(...)`。');
      return `len(${this.emitExpr(expr.object, inFString)})`;
    }
    this.diagnostics.add(
      'warning',
      'semantic',
      '属性访问 `obj.prop` 按对象属性保留；若 `obj` 来自对象字面量或 `Record`（映射为 Python `dict`），需改为下标访问 `obj["prop"]`。',
    );
    return `${this.emitExpr(expr.object, inFString)}.${expr.property}`;
  }

  private emitTemplate(expr: Extract<IrExpr, { kind: 'template' }>): string {
    this.diagnostics.add('info', 'semantic', '模板字符串映射为 Python f-string（需要 Python 3.6+）。');
    let out = 'f"';
    for (const part of expr.parts) {
      if (typeof part === 'string') out += escapeFStringLiteral(part);
      else out += `{${this.emitExpr(part, true)}}`;
    }
    return out + '"';
  }
}

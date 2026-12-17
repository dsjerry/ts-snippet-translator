import type { Diagnostics } from './diagnostics';
import type { IrExpr, IrModule, IrParam, IrStmt, IrType } from './ir';

const RUST_KEYWORDS = new Set([
  'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern',
  'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub',
  'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe',
  'use', 'where', 'while',
]);

const VAR_NOTE = 'TS 的 `const` / `let` 映射为 Rust 的 `let`；是否可变由是否重新赋值或修改决定，需要时自动加 `mut`。';

function rustString(value: string): string {
  let out = '"';
  for (const ch of value) {
    if (ch === '\\') out += '\\\\';
    else if (ch === '"') out += '\\"';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch.charCodeAt(0) < 0x20) out += `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return out + '"';
}

function escapeFormatLiteral(value: string): string {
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

function rootIdent(expr: IrExpr): string | undefined {
  if (expr.kind === 'ident') return expr.name;
  if (expr.kind === 'member' || expr.kind === 'index') return rootIdent(expr.object);
  return undefined;
}

function isStringLike(expr: IrExpr): boolean {
  switch (expr.kind) {
    case 'string':
    case 'template':
      return true;
    case 'binary':
      return expr.op === '+' && (isStringLike(expr.left) || isStringLike(expr.right));
    case 'call':
      if (expr.callee.kind === 'ident' && expr.callee.name === 'String') return true;
      if (expr.callee.kind === 'member' && ['toUpperCase', 'toLowerCase', 'trim'].includes(expr.callee.property)) return true;
      return false;
    default:
      return false;
  }
}

function collectMutated(stmts: IrStmt[]): Set<string> {
  const names = new Set<string>();
  const walkExpr = (expr: IrExpr): void => {
    switch (expr.kind) {
      case 'assign': {
        const root = rootIdent(expr.target);
        if (root) names.add(root);
        walkExpr(expr.target);
        walkExpr(expr.value);
        break;
      }
      case 'call':
        if (expr.callee.kind === 'member' && expr.callee.property === 'push') {
          const root = rootIdent(expr.callee.object);
          if (root) names.add(root);
        }
        walkExpr(expr.callee);
        expr.args.forEach(walkExpr);
        break;
      case 'binary':
        walkExpr(expr.left);
        walkExpr(expr.right);
        break;
      case 'unary':
        walkExpr(expr.operand);
        break;
      case 'member':
        walkExpr(expr.object);
        break;
      case 'index':
        walkExpr(expr.object);
        walkExpr(expr.index);
        break;
      case 'array':
        expr.elements.forEach(walkExpr);
        break;
      case 'object':
        expr.props.forEach((p) => walkExpr(p.value));
        break;
      case 'template':
        expr.parts.forEach((p) => typeof p !== 'string' && walkExpr(p));
        break;
      case 'conditional':
        walkExpr(expr.test);
        walkExpr(expr.consequent);
        walkExpr(expr.alternate);
        break;
      case 'await':
        walkExpr(expr.value);
        break;
      default:
        break;
    }
  };
  const walkStmt = (stmt: IrStmt): void => {
    switch (stmt.kind) {
      case 'var':
        if (stmt.init) walkExpr(stmt.init);
        break;
      case 'if':
        walkExpr(stmt.test);
        stmt.consequent.forEach(walkStmt);
        stmt.alternate?.forEach(walkStmt);
        break;
      case 'while':
        walkExpr(stmt.test);
        stmt.body.forEach(walkStmt);
        break;
      case 'for':
        stmt.init?.forEach(walkStmt);
        if (stmt.test) walkExpr(stmt.test);
        if (stmt.update) walkStmt(stmt.update);
        stmt.body.forEach(walkStmt);
        break;
      case 'forOf':
        walkExpr(stmt.iterable);
        stmt.body.forEach(walkStmt);
        break;
      case 'return':
        if (stmt.value) walkExpr(stmt.value);
        break;
      case 'expr':
        walkExpr(stmt.expr);
        break;
      case 'update': {
        const root = rootIdent(stmt.target);
        if (root) names.add(root);
        walkExpr(stmt.target);
        break;
      }
      case 'block':
        stmt.body.forEach(walkStmt);
        break;
      default:
        break;
    }
  };
  stmts.forEach(walkStmt);
  return names;
}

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

function hasValueReturn(stmts: IrStmt[]): boolean {
  for (const stmt of stmts) {
    if (stmt.kind === 'return' && stmt.value) return true;
    if (stmt.kind === 'func') continue;
    if (stmt.kind === 'if') {
      if (hasValueReturn(stmt.consequent) || (stmt.alternate && hasValueReturn(stmt.alternate))) return true;
    } else if (stmt.kind === 'while' || stmt.kind === 'forOf' || stmt.kind === 'for' || stmt.kind === 'block') {
      if (hasValueReturn(stmt.body)) return true;
    }
  }
  return false;
}

export function emitRust(module: IrModule, diagnostics: Diagnostics): string {
  const emitter = new RustEmitter(diagnostics);
  diagnostics.add(
    'info',
    'semantic',
    'Rust 对所有权与借用有严格检查：字符串参数映射为 `&str`、数组参数映射为 `&[T]`，传参时如遇 `String` / `Vec` 变量请加 `&`；生成结果可能需要人工调整。',
  );

  const funcs: string[] = [];
  const mainStmts: IrStmt[] = [];
  for (const stmt of module.statements) {
    if (stmt.kind === 'func') funcs.push(...emitter.emitStmt(stmt, 0));
    else mainStmts.push(stmt);
  }

  const sections: string[] = [];
  if (funcs.length) sections.push(funcs.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  if (mainStmts.length) {
    emitter.mutated = collectMutated(mainStmts);
    emitter.optionVars = collectOptionVars(mainStmts);
    sections.push(['fn main() {', ...emitter.emitStatements(mainStmts, 1), '}'].join('\n'));
  } else {
    sections.push('fn main() {}');
  }

  const parts: string[] = [];
  if (emitter.usesHashMap) parts.push('use std::collections::HashMap;');
  parts.push(...sections);
  return parts.join('\n\n').replace(/\n+$/, '') + '\n';
}

function collectOptionVars(stmts: IrStmt[], params: IrParam[] = []): Set<string> {
  const names = new Set<string>();
  for (const param of params) {
    if (param.optional || param.type.kind === 'optional') names.add(param.name);
  }
  const walk = (list: IrStmt[]): void => {
    for (const stmt of list) {
      if (stmt.kind === 'var' && stmt.type?.kind === 'optional') names.add(stmt.name);
      if (stmt.kind === 'if') {
        walk(stmt.consequent);
        if (stmt.alternate) walk(stmt.alternate);
      } else if (stmt.kind === 'while' || stmt.kind === 'forOf' || stmt.kind === 'for' || stmt.kind === 'block') {
        walk(stmt.body);
      }
    }
  };
  walk(stmts);
  return names;
}

class RustEmitter {
  usesHashMap = false;
  mutated: Set<string> = new Set();
  optionVars: Set<string> = new Set();
  private currentReturnType: IrType | undefined;

  constructor(private readonly diagnostics: Diagnostics) {}

  private pad(level: number): string {
    return '    '.repeat(level);
  }

  private noteVar(): void {
    this.diagnostics.add('info', 'semantic', VAR_NOTE);
  }

  emitStatements(stmts: IrStmt[], level: number): string[] {
    return stmts.flatMap((stmt) => this.emitStmt(stmt, level));
  }

  private emitBlock(stmts: IrStmt[], level: number): string[] {
    return this.emitStatements(stmts, level);
  }

  emitStmt(stmt: IrStmt, level: number): string[] {
    const p = this.pad(level);
    switch (stmt.kind) {
      case 'var': {
        this.noteVar();
        const mut = this.mutated.has(stmt.name) ? 'mut ' : '';
        if (stmt.init) {
          if (stmt.init.kind === 'string' && this.mutated.has(stmt.name)) {
            this.diagnostics.add('info', 'semantic', '会被重新赋值的字符串变量使用 `String::from(...)` 初始化，以便后续赋值。');
            return [`${p}let ${mut}${stmt.name} = String::from(${rustString(stmt.init.value)});`];
          }
          return [`${p}let ${mut}${stmt.name} = ${this.emitExpr(stmt.init, stmt.type)};`];
        }
        if (stmt.type) return [`${p}let ${mut}${stmt.name}: ${this.emitType(stmt.type)};`];
        this.diagnostics.add('error', 'gap', `变量 \`${stmt.name}\` 没有初始值也没有类型标注，Rust 无法推断类型。`);
        return [`${p}let ${mut}${stmt.name} = todo!();`];
      }
      case 'func':
        return this.emitFunc(stmt, level);
      case 'if':
        return this.emitIf(stmt, level);
      case 'while':
        return [`${p}while ${this.emitExpr(stmt.test)} {`, ...this.emitBlock(stmt.body, level + 1), `${p}}`];
      case 'for':
        return this.emitFor(stmt, level);
      case 'forOf':
        return this.emitForOf(stmt, level);
      case 'return':
        if (!stmt.value) return [`${p}return;`];
        return [`${p}return ${this.emitReturnValue(stmt.value)};`];
      case 'expr': {
        const expr = stmt.expr;
        if (expr.kind === 'call' && expr.callee.kind === 'member' && expr.callee.property === 'push') {
          const obj = this.emitExpr(expr.callee.object);
          const args = expr.args.map((a) => this.emitExpr(a)).join(', ');
          this.diagnostics.add('info', 'api', '`Array.push` 映射为 Rust 的 `Vec::push`。');
          return [`${p}${obj}.push(${args});`];
        }
        return [`${p}${this.emitExpr(expr)};`];
      }
      case 'update':
        this.diagnostics.add('info', 'semantic', '自增 / 自减映射为 `+= 1.0` / `-= 1.0`。');
        return [`${p}${this.emitExpr(stmt.target)} ${stmt.op === '++' ? '+=' : '-='} 1.0;`];
      case 'break':
        return [`${p}break;`];
      case 'continue':
        return [`${p}continue;`];
      case 'block':
        return this.emitBlock(stmt.body, level);
      case 'unsupported':
        return [`${p}// TODO: 无法自动转换的 TS 代码（${stmt.reason}）：${stmt.text}`];
    }
  }

  private emitFunc(stmt: Extract<IrStmt, { kind: 'func' }>, level: number): string[] {
    const p = this.pad(level);
    if (stmt.async) {
      this.diagnostics.add('error', 'gap', 'Rust 不支持 `async` / `await`（需要 async 运行时），请改用线程、channel 或 async 运行时。');
    }
    const previousMutated = this.mutated;
    const previousOptionVars = this.optionVars;
    const previousReturn = this.currentReturnType;
    this.mutated = collectMutated(stmt.body);
    this.optionVars = collectOptionVars(stmt.body, stmt.params);
    this.currentReturnType = stmt.returnType;
    try {
      const params = stmt.params.map((param) => this.emitParam(param)).join(', ');
      const ret = this.emitReturnType(stmt);
      const head = `${p}fn ${stmt.name}(${params})${ret ? ` -> ${ret}` : ''} {`;
      return [head, ...this.emitBlock(stmt.body, level + 1), `${p}}`, ''];
    } finally {
      this.mutated = previousMutated;
      this.optionVars = previousOptionVars;
      this.currentReturnType = previousReturn;
    }
  }

  private emitParam(param: IrParam): string {
    if (param.default) {
      this.diagnostics.add('error', 'gap', `Rust 不支持默认参数，参数 \`${param.name}\` 的默认值已忽略，请在调用处显式传入。`);
    }
    const mut = this.mutated.has(param.name) ? 'mut ' : '';
    if (param.rest) {
      this.diagnostics.add('warning', 'semantic', `剩余参数映射为切片 \`&[T]\`，调用处请传入切片（如 \`&[1.0, 2.0]\`）。`);
      const inner = param.type.kind === 'array' ? this.emitType(param.type.element) : 'i32';
      return `${mut}${param.name}: &[${inner}]`;
    }
    const type = param.type;
    if (param.optional) {
      this.diagnostics.add('info', 'type', '可选参数映射为 Rust 的 `Option<T>`（调用处传入 `Some(...)` 或 `None`）。');
      if (type.kind === 'string') return `${mut}${param.name}: Option<&str>`;
      return `${mut}${param.name}: Option<${this.emitType(type) || '()'}>`;
    }
    if (type.kind === 'string') return `${mut}${param.name}: &str`;
    if (type.kind === 'array') {
      this.diagnostics.add('info', 'type', '数组参数映射为 Rust 切片 `&[T]`。');
      return `${mut}${param.name}: &[${this.emitType(type.element)}]`;
    }
    return `${mut}${param.name}: ${this.emitType(type) || '()'}`;
  }

  private emitReturnType(stmt: Extract<IrStmt, { kind: 'func' }>): string {
    const type = stmt.returnType;
    if (type.kind === 'void') return '';
    if (type.kind === 'any') return hasValueReturn(stmt.body) ? this.emitType(type) : '';
    return this.emitType(type) || (hasValueReturn(stmt.body) ? this.emitType({ kind: 'any' }) : '');
  }

  private emitReturnValue(value: IrExpr): string {
    const type = this.currentReturnType;
    if (!type) return this.emitExpr(value);
    if (type.kind === 'optional') {
      if (value.kind === 'nullish') return 'None';
      if (value.kind === 'ident' && this.optionVars.has(value.name)) return this.emitExpr(value);
      return `Some(${this.emitReturnValueFor(value, type.inner)})`;
    }
    return this.emitReturnValueFor(value, type);
  }

  private emitReturnValueFor(value: IrExpr, type: IrType): string {
    if (type.kind === 'string') return `${this.emitExpr(value)}.to_string()`;
    return this.emitExpr(value);
  }

  private emitType(type: IrType): string {
    switch (type.kind) {
      case 'number':
        this.diagnostics.add('info', 'type', 'TS 的 `number` 映射为 Rust 的 `f64`（浮点数）；需要整数时请显式使用 `i64` 等类型。');
        return 'f64';
      case 'string':
        return 'String';
      case 'boolean':
        return 'bool';
      case 'void':
        return '';
      case 'any':
        this.diagnostics.add('error', 'gap', '未标注类型（any）在 Rust 中无法推断，请补充具体类型。');
        return 'i32';
      case 'literal':
        return typeof type.value === 'string' ? 'String' : typeof type.value === 'number' ? 'f64' : 'bool';
      case 'array':
        this.diagnostics.add('info', 'type', '`T[]` / `Array<T>` 映射为 Rust 的 `Vec<T>`（函数参数中使用切片 `&[T]`）。');
        return `Vec<${this.emitType(type.element)}>`;
      case 'map':
        this.usesHashMap = true;
        this.diagnostics.add('info', 'type', '`Record<K, V>` / 索引签名映射为 Rust 的 `HashMap<K, V>`。');
        return `HashMap<${this.emitType(type.key)}, ${this.emitType(type.value)}>`;
      case 'tuple':
        return `(${type.elements.map((e) => this.emitType(e)).join(', ')})`;
      case 'optional':
        this.diagnostics.add('info', 'type', '可选类型 `T | undefined` 映射为 Rust 的 `Option<T>`。');
        return `Option<${this.emitType(type.inner)}>`;
      case 'promise':
        this.diagnostics.add('error', 'gap', '`Promise<T>` 在 Rust 中没有直接对应，请使用 async 运行时或 channel。');
        return this.emitType(type.inner);
    }
  }

  private emitIf(stmt: Extract<IrStmt, { kind: 'if' }>, level: number): string[] {
    const p = this.pad(level);
    const lines: string[] = [];
    let current: Extract<IrStmt, { kind: 'if' }> | undefined = stmt;
    let keyword = 'if';
    while (current) {
      lines.push(`${p}${keyword} ${this.emitExpr(current.test)} {`, ...this.emitBlock(current.consequent, level + 1));
      const alternate: IrStmt[] | undefined = current.alternate;
      if (alternate && alternate.length === 1 && alternate[0].kind === 'if') {
        current = alternate[0];
        keyword = '} else if';
        continue;
      }
      if (alternate) lines.push(`${p}} else {`, ...this.emitBlock(alternate, level + 1));
      break;
    }
    lines.push(`${p}}`);
    return lines;
  }

  private emitFor(stmt: Extract<IrStmt, { kind: 'for' }>, level: number): string[] {
    const p = this.pad(level);
    this.diagnostics.add('info', 'semantic', 'TS 的经典 `for` 循环改写为 Rust 的 `while` 循环（`i += 1.0`）。', stmt.line);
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
    lines.push(`${p}while ${stmt.test ? this.emitExpr(stmt.test) : 'true'} {`);
    lines.push(...this.emitBlock(stmt.body, level + 1));
    if (stmt.update) lines.push(...this.emitStmt(stmt.update, level + 1));
    lines.push(`${p}}`);
    return lines;
  }

  private emitForOf(stmt: Extract<IrStmt, { kind: 'forOf' }>, level: number): string[] {
    const p = this.pad(level);
    this.diagnostics.add('info', 'semantic', '`for...of` 映射为 `for x in expr.iter().cloned()`（假定遍历集合或切片；字符串请改为 `.chars()`）。');
    const used = stmtUsesIdent(stmt.body, stmt.name);
    const head = used
      ? `for ${stmt.name} in ${this.emitExpr(stmt.iterable)}.iter().cloned()`
      : `for _ in ${this.emitExpr(stmt.iterable)}.iter()`;
    return [`${p}${head} {`, ...this.emitBlock(stmt.body, level + 1), `${p}}`];
  }

  private emitExpr(expr: IrExpr, expectedType?: IrType): string {
    switch (expr.kind) {
      case 'number':
        return floatLiteral(expr);
      case 'string':
        return rustString(expr.value);
      case 'boolean':
        return expr.value ? 'true' : 'false';
      case 'nullish':
        this.diagnostics.add('info', 'semantic', '`null` / `undefined` 映射为 Rust 的 `None`，需要配合 `Option<T>` 类型标注使用。');
        return 'None';
      case 'ident':
        if (RUST_KEYWORDS.has(expr.name)) {
          this.diagnostics.add('warning', 'semantic', `标识符 \`${expr.name}\` 是 Rust 的关键字，请重命名。`);
        }
        return expr.name;
      case 'binary':
        return this.emitBinary(expr);
      case 'unary':
        if (expr.op === '~') {
          this.diagnostics.add('warning', 'semantic', '按位取反 `~` 映射为 Rust 的 `!`（仅适用于整数类型）。');
          return `(!${this.emitExpr(expr.operand)})`;
        }
        if (expr.op === '+') return `(${this.emitExpr(expr.operand)})`;
        return `(${expr.op}${this.emitExpr(expr.operand)})`;
      case 'assign':
        return `${this.emitExpr(expr.target)} ${expr.op} ${this.emitExpr(expr.value)}`;
      case 'call':
        return this.emitCall(expr);
      case 'member':
        return this.emitMember(expr);
      case 'index': {
        const index = expr.index;
        const isIntLiteral = index.kind === 'number' && (!/[.eE]/.test(index.raw) || /^0[xXbBoO]/.test(index.raw));
        const idx = isIntLiteral ? floatLiteral(index).replace(/\.0$/, '') : `(${this.emitExpr(index)}) as usize`;
        return `${this.emitExpr(expr.object)}[${idx}]`;
      }
      case 'array':
        return this.emitArray(expr, expectedType);
      case 'object':
        this.diagnostics.add('error', 'gap', '对象字面量在 Rust 中需要显式结构体或 `HashMap` 类型，暂不支持确定性映射。');
        return 'todo!()';
      case 'template':
        return this.emitTemplate(expr);
      case 'conditional':
        this.diagnostics.add('info', 'semantic', '三元表达式映射为 Rust 的 `if ... else` 表达式。');
        return `(if ${this.emitExpr(expr.test)} { ${this.emitExpr(expr.consequent)} } else { ${this.emitExpr(expr.alternate)} })`;
      case 'await':
        this.diagnostics.add('error', 'gap', '`await` 在 Rust 中没有直接对应（需要 async 运行时），请改用 channel 或调整架构。');
        return this.emitExpr(expr.value);
      case 'unsupported':
        return 'todo!()';
    }
  }

  private emitBinary(expr: Extract<IrExpr, { kind: 'binary' }>): string {
    let op = expr.op;
    if (op === '===') op = '==';
    else if (op === '!==') op = '!=';
    if (op === '+' && (isStringLike(expr.left) || isStringLike(expr.right))) {
      this.diagnostics.add('info', 'semantic', '字符串拼接（`+`）映射为 Rust 的 `format!`。');
      return `format!("{}{}", ${this.emitExpr(expr.left)}, ${this.emitExpr(expr.right)})`;
    }
    if (op === '**') {
      this.diagnostics.add('info', 'api', '幂运算 `**` 映射为 `f64::powf`。');
      return `f64::powf(${this.emitExpr(expr.left)}, ${this.emitExpr(expr.right)})`;
    }
    return `(${this.emitExpr(expr.left)} ${op} ${this.emitExpr(expr.right)})`;
  }

  private emitCall(expr: Extract<IrExpr, { kind: 'call' }>): string {
    const callee = expr.callee;
    const args = expr.args.map((a) => this.emitExpr(a));
    const argStr = args.join(', ');

    if (callee.kind === 'ident') {
      switch (callee.name) {
        case 'parseInt':
        case 'parseFloat':
        case 'Number':
          this.diagnostics.add('info', 'api', `\`${callee.name}\` 映射为 \`.parse::<f64>().unwrap_or(f64::NAN)\`（解析失败返回 NaN，与 TS 一致）。`);
          return `(${argStr}).parse::<f64>().unwrap_or(f64::NAN)`;
        case 'String':
          this.diagnostics.add('info', 'api', '`String(...)` 映射为 `format!("{}", ...)`。');
          return `format!("{}", ${argStr})`;
        case 'Boolean':
          this.diagnostics.add('error', 'gap', '`Boolean(...)` 在 Rust 中没有通用等价写法，请按类型显式转换。');
          return 'todo!()';
        default:
          return `${this.emitExpr(callee)}(${argStr})`;
      }
    }

    if (callee.kind === 'member') {
      if (callee.object.kind === 'ident' && callee.object.name === 'console' && callee.property === 'log') {
        this.diagnostics.add('info', 'api', '`console.log` 映射为 `println!("{:?}", ...)`（Debug 输出）。');
        if (args.length === 0) return 'println!()';
        return `println!("${args.map(() => '{:?}').join(' ')}", ${argStr})`;
      }
      if (callee.object.kind === 'ident' && callee.object.name === 'Math') {
        const mapped = this.mapMathCall(callee.property, args);
        if (mapped) return mapped;
      }
      const obj = this.emitExpr(callee.object);
      const method = callee.property;
      switch (method) {
        case 'push':
          this.diagnostics.add('error', 'gap', '`push` 在 Rust 中应作为语句写为 `vec.push(v);`，无法作为表达式使用。');
          return 'todo!()';
        case 'toUpperCase':
          this.diagnostics.add('info', 'api', '`toUpperCase` 映射为 `.to_uppercase()`。');
          return `${obj}.to_uppercase()`;
        case 'toLowerCase':
          this.diagnostics.add('info', 'api', '`toLowerCase` 映射为 `.to_lowercase()`。');
          return `${obj}.to_lowercase()`;
        case 'trim':
          this.diagnostics.add('info', 'api', '`trim` 映射为 `.trim()`。');
          return `${obj}.trim()`;
        case 'startsWith':
          this.diagnostics.add('info', 'api', '`startsWith` 映射为 `.starts_with(...)`。');
          return `${obj}.starts_with(${argStr})`;
        case 'endsWith':
          this.diagnostics.add('info', 'api', '`endsWith` 映射为 `.ends_with(...)`。');
          return `${obj}.ends_with(${argStr})`;
        default:
          this.diagnostics.add('warning', 'semantic', '方法调用 `obj.method()` 按原名保留；请确认 Rust 类型存在该方法（如长度用 `.len()`、转大写用 `.to_uppercase()`）。');
          return `${obj}.${method}(${argStr})`;
      }
    }

    return `${this.emitExpr(callee)}(${argStr})`;
  }

  private mapMathCall(property: string, args: string[]): string | undefined {
    const one = args[0] ?? '0.0';
    switch (property) {
      case 'floor':
        this.diagnostics.add('info', 'api', '`Math.floor` 映射为 `f64::floor(...)`。');
        return `f64::floor(${one})`;
      case 'ceil':
        this.diagnostics.add('info', 'api', '`Math.ceil` 映射为 `f64::ceil(...)`。');
        return `f64::ceil(${one})`;
      case 'round':
        this.diagnostics.add('info', 'api', '`Math.round` 映射为 `f64::round(...)`。');
        return `f64::round(${one})`;
      case 'abs':
        this.diagnostics.add('info', 'api', '`Math.abs` 映射为 `f64::abs(...)`。');
        return `f64::abs(${one})`;
      case 'sqrt':
        this.diagnostics.add('info', 'api', '`Math.sqrt` 映射为 `f64::sqrt(...)`。');
        return `f64::sqrt(${one})`;
      case 'pow':
        this.diagnostics.add('info', 'api', '`Math.pow` 映射为 `f64::powf(...)`。');
        return `f64::powf(${args[0] ?? '0.0'}, ${args[1] ?? '0.0'})`;
      case 'max':
        this.diagnostics.add('info', 'api', '`Math.max` 映射为 `f64::max(...)`。');
        return `f64::max(${one}, ${args[1] ?? one})`;
      case 'min':
        this.diagnostics.add('info', 'api', '`Math.min` 映射为 `f64::min(...)`。');
        return `f64::min(${one}, ${args[1] ?? one})`;
      default:
        return undefined;
    }
  }

  private emitMember(expr: Extract<IrExpr, { kind: 'member' }>): string {
    if (expr.property === 'length') {
      this.diagnostics.add('info', 'api', '`.length` 映射为 `(len() as f64)`（Rust 的 `len()` 返回 `usize`，统一转换为 `f64`）。');
      return `(${this.emitExpr(expr.object)}.len() as f64)`;
    }
    this.diagnostics.add('warning', 'semantic', '属性访问 `obj.prop` 按结构体字段保留，请确认目标类型存在该字段。');
    return `${this.emitExpr(expr.object)}.${expr.property}`;
  }

  private emitArray(expr: Extract<IrExpr, { kind: 'array' }>, expectedType?: IrType): string {
    if (expr.elements.length === 0) {
      if (expectedType?.kind === 'array') return `Vec::<${this.emitType(expectedType.element)}>::new()`;
      this.diagnostics.add('warning', 'semantic', '空数组字面量未标注元素类型，已默认使用 `Vec<f64>`。');
      return 'Vec::<f64>::new()';
    }
    const kinds = new Set(expr.elements.map((e) => e.kind));
    if (kinds.size === 1 && kinds.has('number')) {
      this.diagnostics.add('info', 'api', '数组字面量映射为 `vec![...]`。');
      return `vec![${expr.elements.map((e) => this.emitExpr(e)).join(', ')}]`;
    }
    if (kinds.size === 1 && kinds.has('string')) {
      this.diagnostics.add('info', 'api', '数组字面量映射为 `vec![...]`。');
      return `vec![${expr.elements.map((e) => `${this.emitExpr(e)}.to_string()`).join(', ')}]`;
    }
    if (kinds.size === 1 && kinds.has('boolean')) {
      this.diagnostics.add('info', 'api', '数组字面量映射为 `vec![...]`。');
      return `vec![${expr.elements.map((e) => this.emitExpr(e)).join(', ')}]`;
    }
    this.diagnostics.add('error', 'gap', '数组字面量元素类型不一致或无法推断，请显式构造 `Vec<T>`。');
    return `vec![${expr.elements.map((e) => this.emitExpr(e)).join(', ')}]`;
  }

  private emitTemplate(expr: Extract<IrExpr, { kind: 'template' }>): string {
    const args: string[] = [];
    let format = '';
    for (const part of expr.parts) {
      if (typeof part === 'string') format += escapeFormatLiteral(part);
      else {
        format += '{}';
        args.push(this.emitExpr(part));
      }
    }
    if (args.length === 0) return rustString(expr.parts.join(''));
    this.diagnostics.add('info', 'api', '模板字符串映射为 Rust 的 `format!`。');
    return `format!("${format}", ${args.join(', ')})`;
  }
}

function floatLiteral(expr: Extract<IrExpr, { kind: 'number' }>): string {
  const raw = expr.raw;
  if (/^0[xXbBoO]/.test(raw)) return `${expr.value}.0`;
  if (/[.eE]/.test(raw)) return raw;
  return `${expr.value}.0`;
}

function stmtUsesIdent(stmts: IrStmt[], name: string): boolean {
  for (const stmt of stmts) {
    switch (stmt.kind) {
      case 'var':
        if (stmt.init && exprUsesIdent(stmt.init, name)) return true;
        break;
      case 'if':
        if (exprUsesIdent(stmt.test, name) || stmtUsesIdent(stmt.consequent, name) || (stmt.alternate && stmtUsesIdent(stmt.alternate, name))) return true;
        break;
      case 'while':
        if (exprUsesIdent(stmt.test, name) || stmtUsesIdent(stmt.body, name)) return true;
        break;
      case 'for':
        if (
          (stmt.init && stmtUsesIdent(stmt.init, name)) ||
          (stmt.test && exprUsesIdent(stmt.test, name)) ||
          (stmt.update && stmtUsesIdent([stmt.update], name)) ||
          stmtUsesIdent(stmt.body, name)
        )
          return true;
        break;
      case 'forOf':
        if (exprUsesIdent(stmt.iterable, name) || stmtUsesIdent(stmt.body, name)) return true;
        break;
      case 'return':
        if (stmt.value && exprUsesIdent(stmt.value, name)) return true;
        break;
      case 'expr':
        if (exprUsesIdent(stmt.expr, name)) return true;
        break;
      case 'update':
        if (exprUsesIdent(stmt.target, name)) return true;
        break;
      case 'block':
        if (stmtUsesIdent(stmt.body, name)) return true;
        break;
      default:
        break;
    }
  }
  return false;
}

function exprUsesIdent(expr: IrExpr, name: string): boolean {
  switch (expr.kind) {
    case 'ident':
      return expr.name === name;
    case 'binary':
      return exprUsesIdent(expr.left, name) || exprUsesIdent(expr.right, name);
    case 'unary':
      return exprUsesIdent(expr.operand, name);
    case 'assign':
      return exprUsesIdent(expr.target, name) || exprUsesIdent(expr.value, name);
    case 'call':
      return exprUsesIdent(expr.callee, name) || expr.args.some((a) => exprUsesIdent(a, name));
    case 'member':
      return exprUsesIdent(expr.object, name);
    case 'index':
      return exprUsesIdent(expr.object, name) || exprUsesIdent(expr.index, name);
    case 'array':
      return expr.elements.some((e) => exprUsesIdent(e, name));
    case 'object':
      return expr.props.some((p) => exprUsesIdent(p.value, name));
    case 'template':
      return expr.parts.some((p) => typeof p !== 'string' && exprUsesIdent(p, name));
    case 'conditional':
      return exprUsesIdent(expr.test, name) || exprUsesIdent(expr.consequent, name) || exprUsesIdent(expr.alternate, name);
    case 'await':
      return exprUsesIdent(expr.value, name);
    default:
      return false;
  }
}

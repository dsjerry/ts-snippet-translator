import type { Diagnostics } from './diagnostics';
import type { IrExpr, IrModule, IrParam, IrStmt, IrType } from './ir';

const GO_KEYWORDS = new Set([
  'break', 'default', 'func', 'interface', 'select', 'case', 'defer', 'go', 'map', 'struct',
  'chan', 'else', 'goto', 'package', 'switch', 'const', 'fallthrough', 'if', 'range', 'type',
  'continue', 'for', 'import', 'return', 'var',
]);

const VAR_NOTE = 'TS 的 `const` / `let` 映射为 Go 的 `var` / `:=`（Go 的 `const` 仅支持编译期常量表达式）。';

function goString(value: string): string {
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
    else if (ch === '%') out += '%%';
    else if (ch.charCodeAt(0) < 0x20) out += `\\x${ch.charCodeAt(0).toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return out;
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

export function emitGo(module: IrModule, diagnostics: Diagnostics): string {
  const emitter = new GoEmitter(diagnostics);
  diagnostics.add('info', 'semantic', 'Go 要求所有局部变量和导入都被使用；生成代码若存在未使用变量，请手动删除或使用 `_`。');

  const decls: string[] = [];
  const exec: IrStmt[] = [];
  for (const stmt of module.statements) {
    if (stmt.kind === 'func' || stmt.kind === 'var') decls.push(...emitter.emitStmt(stmt, 0, true));
    else exec.push(stmt);
  }

  const sections: string[] = [];
  if (decls.length) sections.push(decls.join('\n').replace(/\n{3,}/g, '\n\n').trim());
  if (exec.length) {
    diagnostics.add('info', 'semantic', '顶层可执行语句已放入 `func main()` 中。');
    sections.push(['func main() {', ...emitter.emitStatements(exec, 1, false), '}'].join('\n'));
  } else {
    sections.push('func main() {}');
  }

  const imports = emitter.usedImports();
  const parts = ['package main'];
  if (imports.length === 1) parts.push(`import "${imports[0]}"`);
  else if (imports.length > 1) parts.push(['import (', ...imports.map((pkg) => `\t"${pkg}"`), ')'].join('\n'));
  parts.push(...sections);
  return parts.join('\n\n').replace(/\n+$/, '') + '\n';
}

class GoEmitter {
  private readonly uses = new Set<string>();

  constructor(private readonly diagnostics: Diagnostics) {}

  usedImports(): string[] {
    return [...this.uses].sort();
  }

  private use(pkg: string): void {
    this.uses.add(pkg);
  }

  private pad(level: number): string {
    return '\t'.repeat(level);
  }

  private noteVar(): void {
    this.diagnostics.add('info', 'semantic', VAR_NOTE);
  }

  emitStatements(stmts: IrStmt[], level: number, topLevel: boolean): string[] {
    return stmts.flatMap((stmt) => this.emitStmt(stmt, level, topLevel));
  }

  private emitBlock(stmts: IrStmt[], level: number): string[] {
    return this.emitStatements(stmts, level, false);
  }

  emitStmt(stmt: IrStmt, level: number, topLevel: boolean): string[] {
    const p = this.pad(level);
    switch (stmt.kind) {
      case 'var': {
        this.noteVar();
        if (stmt.init) {
          const value = this.emitExpr(stmt.init, stmt.type);
          return [topLevel ? `${p}var ${stmt.name} = ${value}` : `${p}${stmt.name} := ${value}`];
        }
        const type = stmt.type ? this.emitType(stmt.type) || 'any' : 'any';
        if (!stmt.type) {
          this.diagnostics.add('warning', 'semantic', `变量 \`${stmt.name}\` 没有初始值也没有类型标注，已映射为 \`var ${stmt.name} any\`。`);
        }
        return [`${p}var ${stmt.name} ${type}`];
      }
      case 'func':
        if (level > 0) {
          this.diagnostics.add('error', 'gap', `Go 不支持嵌套函数声明 \`${stmt.name}\`，请改为匿名函数或移到包级。`);
          return [`${p}// TODO: 无法自动转换的嵌套函数（${stmt.name}）`];
        }
        return this.emitFunc(stmt, level);
      case 'if':
        return this.emitIf(stmt, level);
      case 'while':
        return [`${p}for ${this.emitExpr(stmt.test)} {`, ...this.emitBlock(stmt.body, level + 1), `${p}}`];
      case 'for':
        return this.emitFor(stmt, level);
      case 'forOf':
        return this.emitForOf(stmt, level);
      case 'return':
        return [stmt.value ? `${p}return ${this.emitExpr(stmt.value)}` : `${p}return`];
      case 'expr': {
        const expr = stmt.expr;
        if (expr.kind === 'call' && expr.callee.kind === 'member' && expr.callee.property === 'push') {
          const obj = this.emitExpr(expr.callee.object);
          const args = expr.args.map((a) => this.emitExpr(a)).join(', ');
          this.diagnostics.add('info', 'api', '`Array.push` 映射为 Go 的 `arr = append(arr, v)`。');
          return [`${p}${obj} = append(${obj}, ${args})`];
        }
        return [`${p}${this.emitExpr(expr)}`];
      }
      case 'update':
        return [`${p}${this.emitExpr(stmt.target)}${stmt.op}`];
      case 'break':
        return [`${p}break`];
      case 'continue':
        return [`${p}continue`];
      case 'block':
        return this.emitStatements(stmt.body, level, false);
      case 'unsupported':
        return [`${p}// TODO: 无法自动转换的 TS 代码（${stmt.reason}）：${stmt.text}`];
    }
  }

  private emitFunc(stmt: Extract<IrStmt, { kind: 'func' }>, level: number): string[] {
    const p = this.pad(level);
    if (stmt.async) {
      this.diagnostics.add('error', 'gap', 'Go 不支持 `async` / `await`，请改用 goroutine 与 channel。');
    }
    const params = stmt.params.map((param) => this.emitParam(param)).join(', ');
    const ret = this.emitReturnType(stmt);
    const head = `${p}func ${stmt.name}(${params})${ret ? ` ${ret}` : ''} {`;
    return [head, ...this.emitBlock(stmt.body, level + 1), `${p}}`, ''];
  }

  private emitParam(param: IrParam): string {
    if (param.default) {
      this.diagnostics.add('error', 'gap', `Go 不支持默认参数，参数 \`${param.name}\` 的默认值已忽略，请在调用处显式传入。`);
    }
    if (param.rest) {
      return param.type.kind === 'array' ? `${param.name} ...${this.emitType(param.type.element)}` : `${param.name} ...any`;
    }
    let hint = this.emitType(param.type);
    if (param.optional && !param.default) {
      this.diagnostics.add('info', 'type', '可选参数映射为 Go 的指针类型（`nil` 表示未传入）。');
      if (hint && hint !== 'any') hint = `*${hint}`;
    }
    return `${param.name} ${hint || 'any'}`;
  }

  private emitReturnType(stmt: Extract<IrStmt, { kind: 'func' }>): string {
    const type = stmt.returnType;
    if (type.kind === 'void') return '';
    if (type.kind === 'any') return hasValueReturn(stmt.body) ? 'any' : '';
    return this.emitType(type) || (hasValueReturn(stmt.body) ? 'any' : '');
  }

  private emitType(type: IrType): string {
    switch (type.kind) {
      case 'number':
        this.diagnostics.add('info', 'type', 'TS 的 `number` 统一映射为 Go 的 `int`；需要小数时请显式使用 `float64`。');
        return 'int';
      case 'string':
        return 'string';
      case 'boolean':
        return 'bool';
      case 'void':
        return '';
      case 'any':
        return 'any';
      case 'literal':
        return typeof type.value === 'string' ? 'string' : typeof type.value === 'number' ? 'int' : 'bool';
      case 'array':
        this.diagnostics.add('info', 'type', '`T[]` / `Array<T>` 映射为 Go 的切片 `[]T`。');
        return `[]${this.emitType(type.element)}`;
      case 'map':
        this.diagnostics.add('info', 'type', '`Record<K, V>` / 索引签名映射为 Go 的 `map[K]V`。');
        return `map[${this.emitType(type.key)}]${this.emitType(type.value)}`;
      case 'tuple':
        this.diagnostics.add('error', 'gap', '元组类型在 Go 中没有直接等价，已用 `[]any` 占位。');
        return '[]any';
      case 'optional': {
        this.diagnostics.add('info', 'type', '可选类型 `T | undefined` 映射为 Go 的指针 `*T`（nil 表示缺失）。');
        const inner = this.emitType(type.inner);
        return inner === 'any' || inner === '' ? 'any' : `*${inner}`;
      }
      case 'promise':
        this.diagnostics.add('error', 'gap', '`Promise<T>` 在 Go 中没有直接对应，请使用 goroutine 与 channel。');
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
    this.diagnostics.add('info', 'semantic', 'TS 的经典 `for` 循环映射为 Go 的 `for` 循环。', stmt.line);
    const lines: string[] = [];
    let initPart = '';
    const init = stmt.init ?? [];
    if (init.length === 1) {
      const only = init[0];
      if (only.kind === 'var' && only.init) {
        this.noteVar();
        initPart = `${only.name} := ${this.emitExpr(only.init, only.type)}`;
      } else if (only.kind === 'var') {
        lines.push(...this.emitStmt(only, level, false));
      } else if (only.kind === 'expr') {
        initPart = this.emitExpr(only.expr);
      } else {
        lines.push(...this.emitStmt(only, level, false));
      }
    } else if (init.length > 1) {
      for (const s of init) lines.push(...this.emitStmt(s, level, false));
    }
    const testPart = stmt.test ? this.emitExpr(stmt.test) : '';
    let updatePart = '';
    if (stmt.update) {
      if (stmt.update.kind === 'update') updatePart = `${this.emitExpr(stmt.update.target)}${stmt.update.op}`;
      else if (stmt.update.kind === 'expr') updatePart = this.emitExpr(stmt.update.expr);
    }
    const header = !initPart && !testPart && !updatePart ? 'for' : `for ${initPart}; ${testPart}; ${updatePart}`;
    lines.push(`${p}${header} {`, ...this.emitBlock(stmt.body, level + 1), `${p}}`);
    return lines;
  }

  private emitForOf(stmt: Extract<IrStmt, { kind: 'forOf' }>, level: number): string[] {
    const p = this.pad(level);
    this.diagnostics.add('info', 'semantic', '`for...of` 映射为 Go 的 `for ... range`（遍历切片、数组、字符串或映射）。');
    const used = stmtUsesIdent(stmt.body, stmt.name);
    const head = used
      ? `for _, ${stmt.name} := range ${this.emitExpr(stmt.iterable)}`
      : `for range ${this.emitExpr(stmt.iterable)}`;
    return [`${p}${head} {`, ...this.emitBlock(stmt.body, level + 1), `${p}}`];
  }

  private emitExpr(expr: IrExpr, expectedType?: IrType): string {
    switch (expr.kind) {
      case 'number': {
        const raw = expr.raw;
        if (!/^0[xXbBoO]/.test(raw) && /[.eE]/.test(raw)) {
          this.diagnostics.add(
            'warning',
            'semantic',
            `浮点字面量 \`${raw}\` 在 Go 中是 \`float64\`，而 \`number\` 映射为 \`int\`，混用时需显式转换。`,
          );
        }
        return raw;
      }
      case 'string':
        return goString(expr.value);
      case 'boolean':
        return expr.value ? 'true' : 'false';
      case 'nullish':
        this.diagnostics.add('info', 'semantic', '`null` / `undefined` 映射为 Go 的 `nil`，需要配合指针、切片、map 或接口类型使用。');
        return 'nil';
      case 'ident':
        if (GO_KEYWORDS.has(expr.name)) {
          this.diagnostics.add('warning', 'semantic', `标识符 \`${expr.name}\` 是 Go 的关键字，请重命名。`);
        }
        return expr.name;
      case 'binary':
        return this.emitBinary(expr);
      case 'unary':
        if (expr.op === '~') {
          this.diagnostics.add('info', 'semantic', '按位取反 `~` 映射为 Go 的 `^`。');
          return `(^${this.emitExpr(expr.operand)})`;
        }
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
        const idx = isIntLiteral ? this.emitExpr(index) : `int(${this.emitExpr(index)})`;
        return `${this.emitExpr(expr.object)}[${idx}]`;
      }
      case 'array':
        return this.emitArray(expr, expectedType);
      case 'object': {
        if (expr.props.length === 0 && expectedType?.kind === 'map') {
          return `map[${this.emitType(expectedType.key)}]${this.emitType(expectedType.value)}{}`;
        }
        this.diagnostics.add('info', 'semantic', '对象字面量映射为 Go 的 `map[string]any`；如需强类型请改为 struct。');
        const props = expr.props.map((prop) => `${goString(prop.key)}: ${this.emitExpr(prop.value)}`).join(', ');
        return `map[string]any{${props}}`;
      }
      case 'template':
        return this.emitTemplate(expr);
      case 'conditional':
        this.diagnostics.add('error', 'gap', '三元表达式在 Go 中没有对应语法，请改写为 `if` / `else`。');
        return 'nil /* TODO: 三元表达式 */';
      case 'await':
        this.diagnostics.add('error', 'gap', '`await` 在 Go 中没有直接对应，请改用 channel 接收。');
        return this.emitExpr(expr.value);
      case 'unsupported':
        return 'nil';
    }
  }

  private emitBinary(expr: Extract<IrExpr, { kind: 'binary' }>): string {
    const left = this.emitExpr(expr.left);
    const right = this.emitExpr(expr.right);
    let op = expr.op;
    if (op === '===') op = '==';
    else if (op === '!==') op = '!=';
    if (op === '**') {
      this.use('math');
      this.diagnostics.add('error', 'gap', '幂运算 `**` 在 Go 中没有对应运算符，已用 `math.Pow` 占位并需要显式转换为 `float64`。');
      return `math.Pow(float64(${left}), float64(${right}))`;
    }
    if (op === '/') {
      this.diagnostics.add('warning', 'semantic', 'Go 的整数除法会截断小数部分（TS 的 `number` 除法为浮点除法），请确认是否需要改为 `float64`。');
    }
    return `(${left} ${op} ${right})`;
  }

  private emitCall(expr: Extract<IrExpr, { kind: 'call' }>): string {
    const callee = expr.callee;
    const args = expr.args.map((a) => this.emitExpr(a));
    const argStr = args.join(', ');

    if (callee.kind === 'ident') {
      switch (callee.name) {
        case 'parseInt':
          this.use('strconv');
          this.diagnostics.add('info', 'api', '`parseInt` 映射为 `strconv.Atoi`（忽略 error，与 TS 解析失败返回 NaN 不同）。');
          return `func() int { n, _ := strconv.Atoi(${argStr}); return n }()`;
        case 'parseFloat':
          this.use('strconv');
          this.diagnostics.add('info', 'api', '`parseFloat` 映射为 `strconv.ParseFloat`（忽略 error）。');
          return `func() float64 { f, _ := strconv.ParseFloat(${argStr}, 64); return f }()`;
        case 'Number':
          this.use('strconv');
          this.diagnostics.add('info', 'api', '`Number(...)` 映射为 `strconv.Atoi` 的忽略错误版本（返回 int）。');
          return `func() int { n, _ := strconv.Atoi(${argStr}); return n }()`;
        case 'String':
          this.use('fmt');
          this.diagnostics.add('info', 'api', '`String(...)` 映射为 `fmt.Sprint(...)`。');
          return `fmt.Sprint(${argStr})`;
        case 'Boolean':
          this.diagnostics.add('error', 'gap', '`Boolean(...)` 在 Go 中没有通用等价写法，请按类型显式转换。');
          return 'false';
        default:
          return `${this.emitExpr(callee)}(${argStr})`;
      }
    }

    if (callee.kind === 'member') {
      if (callee.object.kind === 'ident' && callee.object.name === 'console' && callee.property === 'log') {
        this.use('fmt');
        this.diagnostics.add('info', 'api', '`console.log` 映射为 `fmt.Println`。');
        return `fmt.Println(${argStr})`;
      }
      if (callee.object.kind === 'ident' && callee.object.name === 'Math') {
        const mapped = this.mapMathCall(callee.property, args);
        if (mapped) return mapped;
      }
      const obj = this.emitExpr(callee.object);
      const method = callee.property;
      switch (method) {
        case 'toUpperCase':
          this.use('strings');
          this.diagnostics.add('info', 'api', '`toUpperCase` 映射为 `strings.ToUpper`。');
          return `strings.ToUpper(${obj})`;
        case 'toLowerCase':
          this.use('strings');
          this.diagnostics.add('info', 'api', '`toLowerCase` 映射为 `strings.ToLower`。');
          return `strings.ToLower(${obj})`;
        case 'trim':
          this.use('strings');
          this.diagnostics.add('info', 'api', '`trim` 映射为 `strings.TrimSpace`。');
          return `strings.TrimSpace(${obj})`;
        case 'startsWith':
          this.use('strings');
          this.diagnostics.add('info', 'api', '`startsWith` 映射为 `strings.HasPrefix`。');
          return `strings.HasPrefix(${obj}, ${argStr})`;
        case 'endsWith':
          this.use('strings');
          this.diagnostics.add('info', 'api', '`endsWith` 映射为 `strings.HasSuffix`。');
          return `strings.HasSuffix(${obj}, ${argStr})`;
        case 'push':
          this.diagnostics.add('error', 'gap', '`push` 在 Go 中应写为 `arr = append(arr, v)`，无法作为表达式使用。');
          return `append(${obj}, ${argStr})`;
        default:
          this.diagnostics.add('warning', 'semantic', '方法调用 `obj.method()` 按原名保留；Go 的导出方法需首字母大写，请确认目标类型存在该方法。');
          return `${obj}.${method}(${argStr})`;
      }
    }

    return `${this.emitExpr(callee)}(${argStr})`;
  }

  private mapMathCall(property: string, args: string[]): string | undefined {
    const one = args[0] ?? '0';
    switch (property) {
      case 'floor':
        this.use('math');
        this.diagnostics.add('info', 'api', '`Math.floor` 映射为 `int(math.Floor(float64(x)))`。');
        return `int(math.Floor(float64(${one})))`;
      case 'ceil':
        this.use('math');
        this.diagnostics.add('info', 'api', '`Math.ceil` 映射为 `int(math.Ceil(float64(x)))`。');
        return `int(math.Ceil(float64(${one})))`;
      case 'round':
        this.use('math');
        this.diagnostics.add('info', 'api', '`Math.round` 映射为 `int(math.Round(float64(x)))`。');
        return `int(math.Round(float64(${one})))`;
      case 'abs':
        this.use('math');
        this.diagnostics.add('info', 'api', '`Math.abs` 映射为 `int(math.Abs(float64(x)))`。');
        return `int(math.Abs(float64(${one})))`;
      case 'sqrt':
        this.use('math');
        this.diagnostics.add('error', 'gap', '`Math.sqrt` 返回 `float64`，与 `number` → `int` 的映射不一致，请显式使用 `float64`。');
        return `math.Sqrt(float64(${one}))`;
      case 'pow':
        this.use('math');
        this.diagnostics.add('error', 'gap', '`Math.pow` 返回 `float64`，与 `number` → `int` 的映射不一致，请显式使用 `float64`。');
        return `math.Pow(float64(${args[0] ?? '0'}), float64(${args[1] ?? '0'}))`;
      case 'max':
        this.diagnostics.add('info', 'api', '`Math.max` 映射为 Go 内置 `max`（需要 Go 1.21+）。');
        return `max(${args.join(', ')})`;
      case 'min':
        this.diagnostics.add('info', 'api', '`Math.min` 映射为 Go 内置 `min`（需要 Go 1.21+）。');
        return `min(${args.join(', ')})`;
      default:
        return undefined;
    }
  }

  private emitMember(expr: Extract<IrExpr, { kind: 'member' }>): string {
    if (expr.property === 'length') {
      this.diagnostics.add('info', 'api', '`.length` 映射为 Go 的 `len(...)`。');
      return `len(${this.emitExpr(expr.object)})`;
    }
    this.diagnostics.add(
      'warning',
      'semantic',
      '属性访问 `obj.prop` 按结构体字段保留；若 `obj` 是对象字面量或 map，需改为下标访问 `obj["prop"]`；跨包字段需首字母大写。',
    );
    return `${this.emitExpr(expr.object)}.${expr.property}`;
  }

  private emitArray(expr: Extract<IrExpr, { kind: 'array' }>, expectedType?: IrType): string {
    if (expr.elements.length === 0) {
      if (expectedType?.kind === 'array') return `[]${this.emitType(expectedType.element)}{}`;
      return '[]any{}';
    }
    const kinds = new Set(expr.elements.map((e) => e.kind));
    let elem: string;
    if (kinds.size === 1 && kinds.has('number')) elem = 'int';
    else if (kinds.size === 1 && kinds.has('string')) elem = 'string';
    else if (kinds.size === 1 && kinds.has('boolean')) elem = 'bool';
    else {
      elem = 'any';
      this.diagnostics.add('info', 'semantic', '数组字面量元素类型无法统一推断，已使用 `[]any`。');
    }
    return `[]${elem}{${expr.elements.map((e) => this.emitExpr(e)).join(', ')}}`;
  }

  private emitTemplate(expr: Extract<IrExpr, { kind: 'template' }>): string {
    const args: string[] = [];
    let format = '';
    for (const part of expr.parts) {
      if (typeof part === 'string') format += escapeFormatLiteral(part);
      else {
        format += '%v';
        args.push(this.emitExpr(part));
      }
    }
    if (args.length === 0) return goString(expr.parts.join(''));
    this.use('fmt');
    this.diagnostics.add('info', 'api', '模板字符串映射为 Go 的 `fmt.Sprintf`（使用 `%v` 占位符）。');
    return `fmt.Sprintf("${format}", ${args.join(', ')})`;
  }
}

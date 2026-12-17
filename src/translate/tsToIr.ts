import type * as Ts from 'typescript';
import { Diagnostics } from './diagnostics';
import type { IrExpr, IrModule, IrParam, IrStmt, IrType } from './ir';

let cachedTs: typeof Ts | undefined;

export function getTs(): typeof Ts {
  cachedTs ??= require('typescript') as typeof Ts;
  return cachedTs;
}

function firstLine(text: string): string {
  return text.split('\n')[0].trim().slice(0, 80);
}

function statementLabel(ts: typeof Ts, node: Ts.Statement): string {
  if (ts.isTryStatement(node)) return 'try/catch';
  if (ts.isThrowStatement(node)) return 'throw';
  if (ts.isSwitchStatement(node)) return 'switch';
  if (ts.isClassDeclaration(node)) return 'class';
  if (ts.isDoStatement(node)) return 'do/while';
  if (ts.isForInStatement(node)) return 'for...in';
  if (ts.isLabeledStatement(node)) return '带标签语句';
  if (ts.isEnumDeclaration(node)) return 'enum';
  if (ts.isImportDeclaration(node)) return 'import';
  if (ts.isExportDeclaration(node)) return 'export 语句';
  if (ts.isImportEqualsDeclaration(node)) return 'import =';
  if (ts.isModuleDeclaration(node)) return 'namespace/module';
  if (ts.isDebuggerStatement(node)) return 'debugger';
  return ts.SyntaxKind[node.kind];
}

function expressionLabel(ts: typeof Ts, node: Ts.Expression): string {
  if (ts.isArrowFunction(node)) return '箭头函数';
  if (ts.isFunctionExpression(node)) return '函数表达式';
  if (ts.isNewExpression(node)) return 'new 表达式';
  if (ts.isRegularExpressionLiteral(node)) return '正则字面量';
  if (ts.isTaggedTemplateExpression(node)) return '标签模板';
  if (ts.isDeleteExpression(node)) return 'delete 表达式';
  if (ts.isYieldExpression(node)) return 'yield';
  if (ts.isTypeOfExpression(node)) return 'typeof 表达式';
  if (ts.isVoidExpression(node)) return 'void 表达式';
  if (ts.isClassExpression(node)) return '类表达式';
  if (ts.isSpreadElement(node)) return '展开语法 ...';
  if (ts.isOmittedExpression(node)) return '空数组元素';
  if (ts.isMetaProperty(node)) return '元属性';
  if (node.kind === ts.SyntaxKind.SuperKeyword) return 'super';
  return ts.SyntaxKind[node.kind];
}

export interface IrBuildResult {
  module: IrModule;
  diagnostics: Diagnostics;
}

export function buildIr(code: string): IrBuildResult {
  const ts = getTs();
  const diagnostics = new Diagnostics();
  const sourceFile = ts.createSourceFile('snippet.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  const transpiled = ts.transpileModule(code, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  for (const d of transpiled.diagnostics ?? []) {
    if (d.category !== ts.DiagnosticCategory.Error) continue;
    const line = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : undefined;
    diagnostics.add('error', 'gap', `语法错误：${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`, line);
  }
  if (diagnostics.hasErrors) return { module: { statements: [] }, diagnostics };

  const converter = new Converter(ts, sourceFile, diagnostics);
  return { module: { statements: converter.convertStatements(sourceFile.statements) }, diagnostics };
}

class Converter {
  constructor(
    private readonly ts: typeof Ts,
    private readonly sourceFile: Ts.SourceFile,
    private readonly diagnostics: Diagnostics,
  ) {}

  convertStatements(nodes: readonly Ts.Statement[]): IrStmt[] {
    return nodes.flatMap((node) => this.convertStatement(node));
  }

  private lineOf(node: Ts.Node): number {
    return this.sourceFile.getLineAndCharacterOfPosition(node.getStart(this.sourceFile)).line + 1;
  }

  private hasModifier(node: Ts.Node, kind: Ts.SyntaxKind): boolean {
    const ts = this.ts;
    const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
    return modifiers?.some((m) => m.kind === kind) ?? false;
  }

  private noteExport(node: Ts.Node): void {
    if (this.hasModifier(node, this.ts.SyntaxKind.ExportKeyword)) {
      this.diagnostics.add('info', 'semantic', 'TS 的 `export` 关键字已忽略（目标语言中暂无对应处理）。');
    }
  }

  private unsupportedStmt(node: Ts.Node, label: string): IrStmt {
    const line = this.lineOf(node);
    const text = firstLine(node.getText(this.sourceFile));
    this.diagnostics.add('error', 'gap', `\`${label}\` 暂不支持确定性转换，已在生成代码中标记 TODO。`, line);
    return { kind: 'unsupported', text, reason: label, line };
  }

  private unsupportedExpr(node: Ts.Node, label: string): IrExpr {
    const line = this.lineOf(node);
    const text = firstLine(node.getText(this.sourceFile));
    this.diagnostics.add('error', 'gap', `表达式 \`${label}\` 暂不支持确定性转换，已用占位值代替，请人工校验。`, line);
    return { kind: 'unsupported', text, reason: label, line };
  }

  convertStatement(node: Ts.Statement): IrStmt[] {
    const ts = this.ts;
    if (ts.isFunctionDeclaration(node)) {
      this.noteExport(node);
      return this.convertFunction(node);
    }
    if (ts.isVariableStatement(node)) {
      this.noteExport(node);
      return this.convertVarList(node.declarationList);
    }
    if (ts.isExpressionStatement(node)) return [this.convertExpressionStatement(node.expression)];
    if (ts.isIfStatement(node)) {
      const alternate = node.elseStatement
        ? ts.isIfStatement(node.elseStatement)
          ? this.convertStatement(node.elseStatement)
          : this.convertEmbeddedStatement(node.elseStatement)
        : undefined;
      return [
        {
          kind: 'if',
          test: this.convertExpr(node.expression),
          consequent: this.convertEmbeddedStatement(node.thenStatement),
          alternate,
        },
      ];
    }
    if (ts.isWhileStatement(node)) {
      return [{ kind: 'while', test: this.convertExpr(node.expression), body: this.convertEmbeddedStatement(node.statement) }];
    }
    if (ts.isForStatement(node)) return [this.convertFor(node)];
    if (ts.isForOfStatement(node)) return this.convertForOf(node);
    if (ts.isReturnStatement(node)) {
      return [{ kind: 'return', value: node.expression ? this.convertExpr(node.expression) : undefined }];
    }
    if (ts.isEmptyStatement(node)) return [];
    if (ts.isBlock(node)) return this.convertStatements(node.statements);
    if (ts.isBreakStatement(node)) return [{ kind: 'break' }];
    if (ts.isContinueStatement(node)) return [{ kind: 'continue' }];
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) {
      this.diagnostics.add('info', 'semantic', `类型声明 \`${node.name.text}\` 已忽略（暂不参与确定性转换）。`);
      return [];
    }
    return [this.unsupportedStmt(node, statementLabel(ts, node))];
  }

  private convertEmbeddedStatement(statement: Ts.Statement): IrStmt[] {
    const ts = this.ts;
    return ts.isBlock(statement) ? this.convertStatements(statement.statements) : this.convertStatement(statement);
  }

  private convertVarList(list: Ts.VariableDeclarationList): IrStmt[] {
    const ts = this.ts;
    const decl: 'const' | 'let' = list.flags & ts.NodeFlags.Const ? 'const' : 'let';
    const out: IrStmt[] = [];
    for (const declaration of list.declarations) {
      if (!ts.isIdentifier(declaration.name)) {
        this.diagnostics.add('error', 'gap', '解构声明暂不支持确定性转换，已跳过。', this.lineOf(declaration));
        out.push(this.unsupportedStmt(declaration, '解构声明'));
        continue;
      }
      out.push({
        kind: 'var',
        decl,
        name: declaration.name.text,
        type: declaration.type ? this.convertType(declaration.type) : undefined,
        init: declaration.initializer ? this.convertExpr(declaration.initializer) : undefined,
      });
    }
    return out;
  }

  private convertFunction(node: Ts.FunctionDeclaration): IrStmt[] {
    const ts = this.ts;
    if (!node.name) return [this.unsupportedStmt(node, '匿名函数声明')];
    if (node.asteriskToken) return [this.unsupportedStmt(node, '生成器函数 function*')];
    if (!node.body) {
      this.diagnostics.add('info', 'semantic', `函数声明 \`${node.name.text}\` 没有函数体（重载或 declare），已忽略。`);
      return [];
    }
    if (node.typeParameters?.length) {
      this.diagnostics.add('error', 'gap', `泛型 \`${node.name.text}<${node.typeParameters.map((p) => p.name.text).join(', ')}>\` 暂不支持确定性映射，已忽略类型参数。`, this.lineOf(node));
    }
    const params = node.parameters.map((p, i) => this.convertParam(p, i));
    const isAsync = this.hasModifier(node, ts.SyntaxKind.AsyncKeyword);
    return [
      {
        kind: 'func',
        name: node.name.text,
        params,
        returnType: this.convertType(node.type),
        body: this.convertStatements(node.body.statements),
        async: isAsync,
      },
    ];
  }

  private convertParam(p: Ts.ParameterDeclaration, index: number): IrParam {
    const ts = this.ts;
    if (!ts.isIdentifier(p.name)) {
      this.diagnostics.add('error', 'gap', '参数解构暂不支持确定性转换，已使用占位参数名。', this.lineOf(p));
      return { name: `arg${index}`, type: { kind: 'any' } };
    }
    const type = this.convertType(p.type);
    if (p.dotDotDotToken) return { name: p.name.text, type, rest: true };
    const param: IrParam = { name: p.name.text, type };
    if (p.questionToken) param.optional = true;
    if (p.initializer) param.default = this.convertExpr(p.initializer);
    return param;
  }

  private convertFor(node: Ts.ForStatement): IrStmt {
    const ts = this.ts;
    let init: IrStmt[] | undefined;
    if (node.initializer) {
      init = ts.isVariableDeclarationList(node.initializer)
        ? this.convertVarList(node.initializer)
        : [{ kind: 'expr', expr: this.convertExpr(node.initializer) }];
    }
    const test = node.condition ? this.convertExpr(node.condition) : undefined;
    const update = node.incrementor ? this.convertForUpdate(node.incrementor) : undefined;
    const body = this.convertEmbeddedStatement(node.statement);
    return { kind: 'for', init, test, update, body, line: this.lineOf(node) };
  }

  private convertForOf(node: Ts.ForOfStatement): IrStmt[] {
    const ts = this.ts;
    if (node.awaitModifier) return [this.unsupportedStmt(node, 'for await...of')];
    const init = node.initializer;
    if (!ts.isVariableDeclarationList(init) || init.declarations.length !== 1 || !ts.isIdentifier(init.declarations[0].name)) {
      return [this.unsupportedStmt(node, 'for...of 解构')];
    }
    return [
      {
        kind: 'forOf',
        name: init.declarations[0].name.text,
        iterable: this.convertExpr(node.expression),
        body: this.convertEmbeddedStatement(node.statement),
      },
    ];
  }

  private updateOperator(node: Ts.Expression): '++' | '--' | undefined {
    const ts = this.ts;
    if (!ts.isPrefixUnaryExpression(node) && !ts.isPostfixUnaryExpression(node)) return undefined;
    if (node.operator === ts.SyntaxKind.PlusPlusToken) return '++';
    if (node.operator === ts.SyntaxKind.MinusMinusToken) return '--';
    return undefined;
  }

  private convertExpressionStatement(expression: Ts.Expression): IrStmt {
    const op = this.updateOperator(expression);
    if (op) {
      const operand = (expression as Ts.PrefixUnaryExpression | Ts.PostfixUnaryExpression).operand;
      return { kind: 'update', op, target: this.convertExpr(operand) };
    }
    return { kind: 'expr', expr: this.convertExpr(expression) };
  }

  private convertForUpdate(expression: Ts.Expression): IrStmt {
    return this.convertExpressionStatement(expression);
  }

  convertType(node: Ts.TypeNode | undefined): IrType {
    const ts = this.ts;
    if (!node) return { kind: 'any' };
    if (node.kind === ts.SyntaxKind.NumberKeyword) return { kind: 'number' };
    if (node.kind === ts.SyntaxKind.StringKeyword) return { kind: 'string' };
    if (node.kind === ts.SyntaxKind.BooleanKeyword) return { kind: 'boolean' };
    if (node.kind === ts.SyntaxKind.VoidKeyword) return { kind: 'void' };
    if (node.kind === ts.SyntaxKind.AnyKeyword || node.kind === ts.SyntaxKind.UnknownKeyword) return { kind: 'any' };
    if (ts.isParenthesizedTypeNode(node)) return this.convertType(node.type);
    if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword) return this.convertType(node.type);
    if (ts.isLiteralTypeNode(node)) {
      const literal = node.literal;
      if (ts.isStringLiteral(literal)) return { kind: 'literal', value: literal.text };
      if (ts.isNumericLiteral(literal)) return { kind: 'literal', value: Number(literal.text) };
      if (literal.kind === ts.SyntaxKind.TrueKeyword) return { kind: 'literal', value: true };
      if (literal.kind === ts.SyntaxKind.FalseKeyword) return { kind: 'literal', value: false };
      return { kind: 'any' };
    }
    if (ts.isArrayTypeNode(node)) return { kind: 'array', element: this.convertType(node.elementType) };
    if (ts.isTupleTypeNode(node)) {
      return {
        kind: 'tuple',
        elements: node.elements.map((e) => this.convertType(ts.isNamedTupleMember(e) ? e.type : e)),
      };
    }
    if (ts.isUnionTypeNode(node)) {
      const isNullish = (t: Ts.TypeNode) =>
        t.kind === ts.SyntaxKind.UndefinedKeyword ||
        t.kind === ts.SyntaxKind.NullKeyword ||
        (ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword);
      const nonNullish = node.types.filter((t) => !isNullish(t));
      if (nonNullish.length === 1 && nonNullish.length < node.types.length) {
        return { kind: 'optional', inner: this.convertType(nonNullish[0]) };
      }
      return this.unsupportedType(node, `联合类型 \`${firstLine(node.getText(this.sourceFile))}\` 暂不支持确定性映射`);
    }
    if (ts.isTypeReferenceNode(node)) {
      const name = node.typeName.getText(this.sourceFile);
      const args = node.typeArguments ?? [];
      if (name === 'Array' && args.length === 1) return { kind: 'array', element: this.convertType(args[0]) };
      if (name === 'ReadonlyArray' && args.length === 1) return { kind: 'array', element: this.convertType(args[0]) };
      if (name === 'Record' && args.length === 2) {
        return { kind: 'map', key: this.convertType(args[0]), value: this.convertType(args[1]) };
      }
      if (name === 'Promise' && args.length === 1) {
        return { kind: 'promise', inner: this.convertType(args[0]) };
      }
      return this.unsupportedType(node, `类型 \`${firstLine(node.getText(this.sourceFile))}\` 暂无确定性映射`);
    }
    if (ts.isTypeLiteralNode(node)) {
      const first = node.members[0];
      if (node.members.length === 1 && first && ts.isIndexSignatureDeclaration(first) && first.parameters.length === 1) {
        return { kind: 'map', key: this.convertType(first.parameters[0].type), value: this.convertType(first.type) };
      }
      return this.unsupportedType(node, `对象类型 \`${firstLine(node.getText(this.sourceFile))}\` 暂无确定性映射（Python 中没有结构体等价物）`);
    }
    return this.unsupportedType(node, `类型 \`${firstLine(node.getText(this.sourceFile))}\` 暂无确定性映射`);
  }

  private unsupportedType(node: Ts.Node, reason: string): IrType {
    this.diagnostics.add('error', 'gap', `${reason}，已按无类型标注处理。`, this.lineOf(node));
    return { kind: 'any' };
  }

  private propertyKey(name: Ts.PropertyName): string | null {
    const ts = this.ts;
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
    return null;
  }

  convertExpr(node: Ts.Expression): IrExpr {
    const ts = this.ts;
    if (ts.isNumericLiteral(node)) return { kind: 'number', value: Number(node.text), raw: node.getText(this.sourceFile) };
    if (ts.isBigIntLiteral(node)) return this.unsupportedExpr(node, 'BigInt 字面量');
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { kind: 'string', value: node.text };
    if (node.kind === ts.SyntaxKind.TrueKeyword) return { kind: 'boolean', value: true };
    if (node.kind === ts.SyntaxKind.FalseKeyword) return { kind: 'boolean', value: false };
    if (node.kind === ts.SyntaxKind.NullKeyword) return { kind: 'nullish' };
    if (ts.isIdentifier(node)) {
      if (node.text === 'undefined') return { kind: 'nullish' };
      return { kind: 'ident', name: node.text };
    }
    if (node.kind === ts.SyntaxKind.ThisKeyword) return this.unsupportedExpr(node, '`this`');
    if (ts.isParenthesizedExpression(node)) return this.convertExpr(node.expression);
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isSatisfiesExpression(node)) {
      return this.convertExpr(node.expression);
    }
    if (ts.isNonNullExpression(node)) {
      this.diagnostics.add('warning', 'semantic', '非空断言 `!` 在 Python 中没有运行时检查。');
      return this.convertExpr(node.expression);
    }
    if (ts.isTemplateExpression(node)) {
      const parts: (string | IrExpr)[] = [node.head.text];
      for (const span of node.templateSpans) {
        parts.push(this.convertExpr(span.expression), span.literal.text);
      }
      return { kind: 'template', parts };
    }
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.getText(this.sourceFile);
      if (['=', '+=', '-=', '*=', '/=', '%=', '**='].includes(op)) {
        return { kind: 'assign', op, target: this.convertExpr(node.left), value: this.convertExpr(node.right) };
      }
      if (['===', '!==', '==', '!=', '<', '<=', '>', '>=', '+', '-', '*', '/', '%', '**', '&&', '||'].includes(op)) {
        return { kind: 'binary', op, left: this.convertExpr(node.left), right: this.convertExpr(node.right) };
      }
      return this.unsupportedExpr(node, `运算符 \`${op}\``);
    }
    if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken) return { kind: 'unary', op: '!', operand: this.convertExpr(node.operand) };
      if (node.operator === ts.SyntaxKind.MinusToken) return { kind: 'unary', op: '-', operand: this.convertExpr(node.operand) };
      if (node.operator === ts.SyntaxKind.PlusToken) return { kind: 'unary', op: '+', operand: this.convertExpr(node.operand) };
      if (node.operator === ts.SyntaxKind.TildeToken) return { kind: 'unary', op: '~', operand: this.convertExpr(node.operand) };
      return this.unsupportedExpr(node, `前缀运算符 \`${ts.tokenToString(node.operator) ?? ''}\``);
    }
    if (ts.isPostfixUnaryExpression(node)) {
      return this.unsupportedExpr(node, `后缀运算符 \`${ts.tokenToString(node.operator) ?? ''}\``);
    }
    if (ts.isCallExpression(node)) {
      if (node.questionDotToken) return this.unsupportedExpr(node, '可选链调用 `?.()`');
      return {
        kind: 'call',
        callee: this.convertExpr(node.expression),
        args: node.arguments.map((a) => (ts.isSpreadElement(a) ? this.unsupportedExpr(a, '展开参数 ...') : this.convertExpr(a))),
      };
    }
    if (ts.isPropertyAccessExpression(node)) {
      if (node.questionDotToken) return this.unsupportedExpr(node, '可选链 `?.`');
      return { kind: 'member', object: this.convertExpr(node.expression), property: node.name.text };
    }
    if (ts.isElementAccessExpression(node)) {
      if (node.questionDotToken) return this.unsupportedExpr(node, '可选链 `?.[]`');
      return { kind: 'index', object: this.convertExpr(node.expression), index: this.convertExpr(node.argumentExpression) };
    }
    if (ts.isArrayLiteralExpression(node)) {
      return {
        kind: 'array',
        elements: node.elements.map((e) => (ts.isSpreadElement(e) ? this.unsupportedExpr(e, '展开语法 ...') : this.convertExpr(e))),
      };
    }
    if (ts.isObjectLiteralExpression(node)) {
      const props: { key: string; value: IrExpr }[] = [];
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop)) {
          const key = this.propertyKey(prop.name);
          if (key === null) {
            this.unsupportedExpr(prop, '计算属性名');
            continue;
          }
          props.push({ key, value: this.convertExpr(prop.initializer) });
        } else if (ts.isShorthandPropertyAssignment(prop)) {
          props.push({ key: prop.name.text, value: { kind: 'ident', name: prop.name.text } });
        } else if (ts.isSpreadAssignment(prop)) {
          this.unsupportedExpr(prop, '对象展开 ...');
        } else {
          this.unsupportedExpr(prop, '对象方法/访问器');
        }
      }
      return { kind: 'object', props };
    }
    if (ts.isConditionalExpression(node)) {
      return {
        kind: 'conditional',
        test: this.convertExpr(node.condition),
        consequent: this.convertExpr(node.whenTrue),
        alternate: this.convertExpr(node.whenFalse),
      };
    }
    if (ts.isAwaitExpression(node)) return { kind: 'await', value: this.convertExpr(node.expression) };
    return this.unsupportedExpr(node, expressionLabel(ts, node));
  }
}

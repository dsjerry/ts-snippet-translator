export type IrType =
  | { kind: 'number' | 'string' | 'boolean' | 'void' | 'any' }
  | { kind: 'array'; element: IrType }
  | { kind: 'map'; key: IrType; value: IrType }
  | { kind: 'tuple'; elements: IrType[] }
  | { kind: 'optional'; inner: IrType }
  | { kind: 'promise'; inner: IrType }
  | { kind: 'literal'; value: string | number | boolean };

export interface IrParam {
  name: string;
  type: IrType;
  optional?: boolean;
  default?: IrExpr;
  rest?: boolean;
}

export type IrStmt =
  | { kind: 'var'; decl: 'const' | 'let'; name: string; type?: IrType; init?: IrExpr }
  | { kind: 'func'; name: string; params: IrParam[]; returnType: IrType; body: IrStmt[]; async?: boolean }
  | { kind: 'if'; test: IrExpr; consequent: IrStmt[]; alternate?: IrStmt[] }
  | { kind: 'while'; test: IrExpr; body: IrStmt[] }
  | { kind: 'for'; init?: IrStmt[]; test?: IrExpr; update?: IrStmt; body: IrStmt[]; line?: number }
  | { kind: 'forOf'; name: string; iterable: IrExpr; body: IrStmt[] }
  | { kind: 'return'; value?: IrExpr }
  | { kind: 'expr'; expr: IrExpr }
  | { kind: 'update'; op: '++' | '--'; target: IrExpr }
  | { kind: 'break' }
  | { kind: 'continue' }
  | { kind: 'block'; body: IrStmt[] }
  | { kind: 'unsupported'; text: string; reason: string; line: number };

export type IrExpr =
  | { kind: 'number'; value: number; raw: string }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'nullish' }
  | { kind: 'ident'; name: string }
  | { kind: 'binary'; op: string; left: IrExpr; right: IrExpr }
  | { kind: 'unary'; op: string; operand: IrExpr }
  | { kind: 'assign'; op: string; target: IrExpr; value: IrExpr }
  | { kind: 'call'; callee: IrExpr; args: IrExpr[] }
  | { kind: 'member'; object: IrExpr; property: string }
  | { kind: 'index'; object: IrExpr; index: IrExpr }
  | { kind: 'array'; elements: IrExpr[] }
  | { kind: 'object'; props: { key: string; value: IrExpr }[] }
  | { kind: 'template'; parts: (string | IrExpr)[] }
  | { kind: 'conditional'; test: IrExpr; consequent: IrExpr; alternate: IrExpr }
  | { kind: 'await'; value: IrExpr }
  | { kind: 'unsupported'; text: string; reason: string; line: number };

export interface IrModule {
  statements: IrStmt[];
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { astTranslate } from '../src/translate/translate';

describe('astTranslate (python)', () => {
  it('translates a typed function and notes the number mapping', () => {
    const result = astTranslate('function add(a: number, b: number): number {\n  return a + b;\n}', 'python')!;
    assert.equal(result.complete, true);
    assert.equal(result.hasCode, true);
    assert.equal(result.gaps.length, 0);
    assert.equal(result.code, 'def add(a: float, b: float) -> float:\n    return (a + b)\n');
    assert.match(result.notes, /\*\*类型映射\*\*/);
    assert.match(result.notes, /number.*float/);
  });

  it('maps const, template literals, .length and === ', () => {
    const ts = [
      'function greet(name: string): string {',
      '  const prefix = "Hello";',
      '  if (name.length === 0) {',
      '    return `${prefix}!`;',
      '  }',
      '  return `${prefix}, ${name}!`;',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'python')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'def greet(name: str) -> str:',
        '    prefix = "Hello"',
        '    if (len(name) == 0):',
        '        return f"{prefix}!"',
        '    return f"{prefix}, {name}!"',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /模板字符串映射为 Python f-string/);
    assert.match(result.notes, /\.length.*len/);
    assert.match(result.notes, /===.*==/);
  });

  it('translates for...of and array types', () => {
    const ts = 'function sum(nums: number[]): number {\n  let total = 0;\n  for (const n of nums) {\n    total += n;\n  }\n  return total;\n}';
    const result = astTranslate(ts, 'python')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      ['def sum(nums: list[float]) -> float:', '    total = 0', '    for n in nums:', '        total += n', '    return total', ''].join('\n'),
    );
  });

  it('rewrites a classic for loop as while and maps push to append', () => {
    const ts = [
      'function squares(n: number): number[] {',
      '  const out: number[] = [];',
      '  for (let i = 0; i < n; i++) {',
      '    out.push(i * i);',
      '  }',
      '  return out;',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'python')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'def squares(n: float) -> list[float]:',
        '    out = []',
        '    i = 0',
        '    while (i < n):',
        '        out.append((i * i))',
        '        i += 1',
        '    return out',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /经典 `for` 循环已改写为 Python 的 `while` 循环/);
    assert.match(result.notes, /Array\.push.*list\.append/);
  });

  it('flags continue in a classic for loop because the while rewrite would skip the update', () => {
    const ts = [
      'function f(xs: number[]): number {',
      '  let s = 0;',
      '  for (let i = 0; i < xs.length; i++) {',
      '    if (xs[i] === 0) continue;',
      '    s += xs[i];',
      '  }',
      '  return s;',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'python')!;
    assert.equal(result.complete, false);
    assert.match(result.gaps[0], /^第 3 行：.*continue/);
    assert.match(result.code, /while \(i < len\(xs\)\):/);
  });

  it('maps else-if chains to elif', () => {
    const ts = [
      'function classify(n: number): string {',
      '  if (n < 0) {',
      '    return "neg";',
      '  } else if (n === 0) {',
      '    return "zero";',
      '  } else {',
      '    return "pos";',
      '  }',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'python')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'def classify(n: float) -> str:',
        '    if (n < 0):',
        '        return "neg"',
        '    elif (n == 0):',
        '        return "zero"',
        '    else:',
        '        return "pos"',
        '',
      ].join('\n'),
    );
  });

  it('maps built-ins and adds import math when needed', () => {
    const result = astTranslate('const x = Math.floor(1.5);\nconsole.log(parseInt("2"));', 'python')!;
    assert.equal(result.complete, true);
    assert.equal(result.code, 'import math\n\nx = math.floor(1.5)\nprint(int("2"))\n');
    assert.match(result.notes, /Math\.floor.*math\.floor/);
    assert.match(result.notes, /parseInt.*int/);
    assert.match(result.notes, /console\.log.*print/);
  });

  it('maps optional types and async functions', () => {
    const optional = astTranslate('function f(x: string | undefined): string | undefined {\n  return x;\n}', 'python')!;
    assert.equal(optional.code, 'def f(x: str | None) -> str | None:\n    return x\n');
    assert.match(optional.notes, /T \| None/);

    const asyncFn = astTranslate('async function fetchName(id: number): Promise<string> {\n  const name = await lookup(id);\n  return name;\n}', 'python')!;
    assert.equal(asyncFn.complete, true);
    assert.equal(asyncFn.code, 'async def fetchName(id: float) -> str:\n    name = await lookup(id)\n    return name\n');
    assert.match(asyncFn.notes, /async\/await/);
  });

  it('maps object literals to dicts and warns about property access', () => {
    const result = astTranslate('const user = { name: "Ada" };\nconsole.log(user.name);', 'python')!;
    assert.equal(result.complete, true);
    assert.equal(result.code, 'user = {"name": "Ada"}\nprint(user.name)\n');
    assert.match(result.notes, /属性访问.*dict/);
  });

  it('keeps a partial result with a TODO comment and gaps when a statement is unsupported', () => {
    const ts = [
      'function parse(s: string): number {',
      '  try {',
      '    return parseInt(s);',
      '  } catch (e) {',
      '    return 0;',
      '  }',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'python')!;
    assert.equal(result.complete, false);
    assert.equal(result.hasCode, true);
    assert.match(result.code, /^def parse\(s: str\) -> float:/);
    assert.match(result.code, /# TODO: 无法自动转换的 TS 代码（try\/catch）/);
    assert.equal(result.gaps.length, 1);
    assert.match(result.gaps[0], /^第 2 行：.*try\/catch/);
    assert.match(result.notes, /\*\*无法直接转换的部分\*\*/);
  });

  it('returns no code when every top-level statement is unsupported', () => {
    const result = astTranslate('class Foo {\n  bar(): number { return 1; }\n}', 'python')!;
    assert.equal(result.complete, false);
    assert.equal(result.hasCode, false);
    assert.equal(result.code, '');
    assert.match(result.gaps[0], /class/);
  });

  it('reports syntax errors without producing code', () => {
    const result = astTranslate('function f( {', 'python')!;
    assert.equal(result.complete, false);
    assert.equal(result.hasCode, false);
    assert.equal(result.code, '');
    assert.match(result.gaps[0], /语法错误/);
  });

  it('ignores type-only declarations and produces notes only', () => {
    const result = astTranslate('interface User { name: string; }\ntype Id = string | number;', 'python')!;
    assert.equal(result.complete, true);
    assert.equal(result.hasCode, false);
    assert.equal(result.code, '');
    assert.match(result.notes, /类型声明 `User`/);
    assert.match(result.notes, /类型声明 `Id`/);
  });

  it('has an AST backend for all three targets', () => {
    assert.notEqual(astTranslate('const x = 1;', 'go'), null);
    assert.notEqual(astTranslate('const x = 1;', 'rust'), null);
    assert.notEqual(astTranslate('const x = 1;', 'python'), null);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { astTranslate } from '../src/translate/translate';

describe('astTranslate (rust)', () => {
  it('translates a typed function into a runnable main file with notes', () => {
    const result = astTranslate('function add(a: number, b: number): number {\n  return a + b;\n}', 'rust')!;
    assert.equal(result.complete, true);
    assert.equal(result.hasCode, true);
    assert.equal(result.gaps.length, 0);
    assert.equal(
      result.code,
      ['fn add(a: f64, b: f64) -> f64 {', '    return (a + b);', '}', '', 'fn main() {}', ''].join('\n'),
    );
    assert.match(result.notes, /\*\*类型映射\*\*/);
    assert.match(result.notes, /number.*f64/);
    assert.match(result.notes, /所有权与借用/);
  });

  it('maps const, template literals to format!, .length to .len() and === to ==', () => {
    const ts = [
      'function greet(name: string): string {',
      '  const prefix = "Hello";',
      '  if (name.length === 0) {',
      '    return `${prefix}!`;',
      '  }',
      '  return `${prefix}, ${name}!`;',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'rust')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'fn greet(name: &str) -> String {',
        '    let prefix = "Hello";',
        '    if ((name.len() as f64) == 0.0) {',
        '        return format!("{}!", prefix).to_string();',
        '    }',
        '    return format!("{}, {}!", prefix, name).to_string();',
        '}',
        '',
        'fn main() {}',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /模板字符串映射为 Rust 的 `format!`/);
    assert.match(result.notes, /\.length.*len\(\) as f64/);
    assert.match(result.notes, /const.*let.*mut/);
  });

  it('maps for...of to iter().cloned() and adds mut to reassigned variables', () => {
    const sum = astTranslate(
      'function sum(nums: number[]): number {\n  let total = 0;\n  for (const n of nums) {\n    total += n;\n  }\n  return total;\n}',
      'rust',
    )!;
    assert.equal(sum.complete, true);
    assert.equal(
      sum.code,
      [
        'fn sum(nums: &[f64]) -> f64 {',
        '    let mut total = 0.0;',
        '    for n in nums.iter().cloned() {',
        '        total += n;',
        '    }',
        '    return total;',
        '}',
        '',
        'fn main() {}',
        '',
      ].join('\n'),
    );
    assert.match(sum.notes, /数组参数映射为 Rust 切片/);
    assert.match(sum.notes, /for\.\.\.of.*iter\(\)\.cloned\(\)/);
  });

  it('rewrites a classic for loop as while and maps push to Vec::push', () => {
    const ts = [
      'function squares(n: number): number[] {',
      '  const out: number[] = [];',
      '  for (let i = 0; i < n; i++) {',
      '    out.push(i * i);',
      '  }',
      '  return out;',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'rust')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'fn squares(n: f64) -> Vec<f64> {',
        '    let mut out = Vec::<f64>::new();',
        '    let mut i = 0.0;',
        '    while (i < n) {',
        '        out.push((i * i));',
        '        i += 1.0;',
        '    }',
        '    return out;',
        '}',
        '',
        'fn main() {}',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /经典 `for` 循环改写为 Rust 的 `while` 循环/);
    assert.match(result.notes, /Array\.push.*Vec::push/);
  });

  it('maps else-if chains and string returns', () => {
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
    const result = astTranslate(ts, 'rust')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'fn classify(n: f64) -> String {',
        '    if (n < 0.0) {',
        '        return "neg".to_string();',
        '    } else if (n == 0.0) {',
        '        return "zero".to_string();',
        '    } else {',
        '        return "pos".to_string();',
        '    }',
        '}',
        '',
        'fn main() {}',
        '',
      ].join('\n'),
    );
  });

  it('puts top-level statements into main and maps built-ins', () => {
    const result = astTranslate('const x = Math.floor(1.5);\nconsole.log(parseInt("2"), x);\nconsole.log(String(x).toUpperCase());', 'rust')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'fn main() {',
        '    let x = f64::floor(1.5);',
        '    println!("{:?} {:?}", ("2").parse::<f64>().unwrap_or(f64::NAN), x);',
        '    println!("{:?}", format!("{}", x).to_uppercase());',
        '}',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /Math\.floor.*f64::floor/);
    assert.match(result.notes, /parseInt.*parse::<f64>/);
    assert.match(result.notes, /console\.log.*println!/);
    assert.match(result.notes, /toUpperCase.*to_uppercase/);

    const math = astTranslate('function nums(a: number, b: number): number {\n  return Math.max(a, b) + Math.abs(a - b);\n}', 'rust')!;
    assert.equal(math.complete, true);
    assert.match(math.code, /return \(f64::max\(a, b\) \+ f64::abs\(\(a - b\)\)\);/);
    assert.match(math.notes, /Math\.max.*f64::max/);
    assert.match(math.notes, /Math\.abs.*f64::abs/);

    const pow = astTranslate('function sq(x: number): number {\n  return x ** 2;\n}', 'rust')!;
    assert.equal(pow.complete, true);
    assert.match(pow.code, /return f64::powf\(x, 2\.0\);/);
  });

  it('maps optional types, Option returns, mutable params and string ownership', () => {
    const optional = astTranslate('function f(x: string | undefined, y?: number): string | undefined {\n  return x;\n}', 'rust')!;
    assert.equal(optional.complete, true);
    assert.equal(
      optional.code,
      ['fn f(x: Option<String>, y: Option<f64>) -> Option<String> {', '    return x;', '}', '', 'fn main() {}', ''].join('\n'),
    );
    assert.match(optional.notes, /可选类型 `T \| undefined` 映射为 Rust 的 `Option<T>`/);
    assert.match(optional.notes, /可选参数映射为 Rust 的 `Option<T>`/);

    const mutParam = astTranslate('function bump(x: number): number {\n  x += 1;\n  return x;\n}', 'rust')!;
    assert.match(mutParam.code, /fn bump\(mut x: f64\) -> f64 \{/);
    assert.match(mutParam.code, /x \+= 1\.0;/);

    const concat = astTranslate('function concat(a: string, b: string): string {\n  return "x" + a + b;\n}', 'rust')!;
    assert.equal(concat.complete, true);
    assert.match(concat.code, /return format!\("\{\}\{\}", format!\("\{\}\{\}", "x", a\), b\)\.to_string\(\);/);
    assert.match(concat.notes, /字符串拼接.*format!/);

    const mutatedString = astTranslate('function joinNames(names: string[]): string {\n  let out = "";\n  for (const n of names) {\n    out = out + n.toUpperCase();\n  }\n  return out;\n}', 'rust')!;
    assert.match(mutatedString.code, /let mut out = String::from\(""\);/);
    assert.match(mutatedString.code, /out = format!\("\{\}\{\}", out, n\.to_uppercase\(\)\);/);
  });

  it('maps ternary to if/else expression and supports while/break', () => {
    const ternary = astTranslate('function max(a: number, b: number): number {\n  return a > b ? a : b;\n}', 'rust')!;
    assert.equal(ternary.complete, true);
    assert.match(ternary.code, /return \(if \(a > b\) \{ a \} else \{ b \}\);/);
    assert.match(ternary.notes, /三元表达式映射为 Rust 的 `if \.\.\. else` 表达式/);

    const loop = astTranslate(
      'function find(xs: number[], target: number): number {\n  let i = 0;\n  while (i < xs.length) {\n    if (xs[i] === target) {\n      break;\n    }\n    i++;\n  }\n  return i;\n}',
      'rust',
    )!;
    assert.equal(loop.complete, true);
    assert.match(loop.code, /let mut i = 0\.0;/);
    assert.match(loop.code, /while \(i < \(xs\.len\(\) as f64\)\) \{/);
    assert.match(loop.code, /if \(xs\[\(i\) as usize\] == target\) \{/);
    assert.match(loop.code, /i \+= 1\.0;/);
  });

  it('keeps a partial result with a TODO comment and gaps for try/catch', () => {
    const ts = [
      'function parse(s: string): number {',
      '  try {',
      '    return parseInt(s);',
      '  } catch (e) {',
      '    return 0;',
      '  }',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'rust')!;
    assert.equal(result.complete, false);
    assert.equal(result.hasCode, true);
    assert.match(result.code, /^fn parse\(s: &str\) -> f64 \{/);
    assert.match(result.code, /\/\/ TODO: 无法自动转换的 TS 代码（try\/catch）/);
    assert.equal(result.gaps.length, 1);
    assert.match(result.gaps[0], /^第 2 行：.*try\/catch/);
  });

  it('flags async/await, default params, object literals, untyped code and continue in classic for', () => {
    const asyncFn = astTranslate('async function fetchName(id: number): Promise<string> {\n  const name = await lookup(id);\n  return name;\n}', 'rust')!;
    assert.equal(asyncFn.complete, false);
    assert.ok(asyncFn.gaps.some((gap) => /async/.test(gap)));
    assert.ok(asyncFn.gaps.some((gap) => /Promise/.test(gap)));
    assert.ok(asyncFn.gaps.some((gap) => /await/.test(gap)));
    assert.match(asyncFn.code, /fn fetchName\(id: f64\) -> String \{/);

    const defaultParam = astTranslate('function greet(name: string = "world"): string {\n  return "hi " + name;\n}', 'rust')!;
    assert.equal(defaultParam.complete, false);
    assert.ok(defaultParam.gaps.some((gap) => /默认参数/.test(gap)));

    const object = astTranslate('const user: Record<string, string> = { name: "Ada" };\nconsole.log(user);', 'rust')!;
    assert.equal(object.complete, false);
    assert.ok(object.gaps.some((gap) => /对象字面量/.test(gap)));
    assert.match(object.code, /let user = todo!\(\);/);

    const untyped = astTranslate('function f(x) {\n  return x;\n}', 'rust')!;
    assert.equal(untyped.complete, false);
    assert.ok(untyped.gaps.some((gap) => /未标注类型/.test(gap)));

    const loopContinue = astTranslate(
      'function f(xs: number[]): number {\n  let s = 0;\n  for (let i = 0; i < xs.length; i++) {\n    if (xs[i] === 0) continue;\n    s += xs[i];\n  }\n  return s;\n}',
      'rust',
    )!;
    assert.equal(loopContinue.complete, false);
    assert.match(loopContinue.gaps[0], /^第 3 行：.*continue/);
  });

  it('reports syntax errors and ignores type-only snippets', () => {
    const bad = astTranslate('function f( {', 'rust')!;
    assert.equal(bad.complete, false);
    assert.equal(bad.hasCode, false);
    assert.equal(bad.code, '');
    assert.match(bad.gaps[0], /语法错误/);

    const typesOnly = astTranslate('interface User { name: string; }\ntype Id = string | number;', 'rust')!;
    assert.equal(typesOnly.complete, true);
    assert.equal(typesOnly.hasCode, false);
    assert.equal(typesOnly.code, '');
    assert.match(typesOnly.notes, /类型声明 `User`/);
  });
});

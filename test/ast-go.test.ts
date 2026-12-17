import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { astTranslate } from '../src/translate/translate';

describe('astTranslate (go)', () => {
  it('translates a typed function into a runnable main package with notes', () => {
    const result = astTranslate('function add(a: number, b: number): number {\n  return a + b;\n}', 'go')!;
    assert.equal(result.complete, true);
    assert.equal(result.hasCode, true);
    assert.equal(result.gaps.length, 0);
    assert.equal(
      result.code,
      ['package main', '', 'func add(a int, b int) int {', '\treturn (a + b)', '}', '', 'func main() {}', ''].join('\n'),
    );
    assert.match(result.notes, /\*\*类型映射\*\*/);
    assert.match(result.notes, /number.*int/);
    assert.match(result.notes, /未使用变量/);
  });

  it('maps const, template literals to fmt.Sprintf, .length to len and === to ==', () => {
    const ts = [
      'function greet(name: string): string {',
      '  const prefix = "Hello";',
      '  if (name.length === 0) {',
      '    return `${prefix}!`;',
      '  }',
      '  return `${prefix}, ${name}!`;',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'go')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'package main',
        '',
        'import "fmt"',
        '',
        'func greet(name string) string {',
        '\tprefix := "Hello"',
        '\tif (len(name) == 0) {',
        '\t\treturn fmt.Sprintf("%v!", prefix)',
        '\t}',
        '\treturn fmt.Sprintf("%v, %v!", prefix, name)',
        '}',
        '',
        'func main() {}',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /\.length.*len/);
    assert.match(result.notes, /模板字符串映射为 Go 的 `fmt\.Sprintf`/);
    assert.match(result.notes, /const.*var.*:=/);
  });

  it('maps for...of to range and omits the loop variable when unused', () => {
    const sum = astTranslate(
      'function sum(nums: number[]): number {\n  let total = 0;\n  for (const n of nums) {\n    total += n;\n  }\n  return total;\n}',
      'go',
    )!;
    assert.equal(sum.complete, true);
    assert.equal(
      sum.code,
      [
        'package main',
        '',
        'func sum(nums []int) int {',
        '\ttotal := 0',
        '\tfor _, n := range nums {',
        '\t\ttotal += n',
        '\t}',
        '\treturn total',
        '}',
        '',
        'func main() {}',
        '',
      ].join('\n'),
    );

    const unused = astTranslate('function touch(xs: number[]): number {\n  for (const x of xs) {\n    console.log("item");\n  }\n  return 0;\n}', 'go')!;
    assert.match(unused.code, /\tfor range xs \{/);
    assert.match(unused.notes, /for\.\.\.of.*range/);
  });

  it('maps a classic for loop to Go for and push to append', () => {
    const ts = [
      'function squares(n: number): number[] {',
      '  const out: number[] = [];',
      '  for (let i = 0; i < n; i++) {',
      '    out.push(i * i);',
      '  }',
      '  return out;',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'go')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'package main',
        '',
        'func squares(n int) []int {',
        '\tout := []int{}',
        '\tfor i := 0; (i < n); i++ {',
        '\t\tout = append(out, (i * i))',
        '\t}',
        '\treturn out',
        '}',
        '',
        'func main() {}',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /经典 `for` 循环映射为 Go 的 `for` 循环/);
    assert.match(result.notes, /Array\.push.*append/);
  });

  it('maps else-if chains to Go else if', () => {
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
    const result = astTranslate(ts, 'go')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'package main',
        '',
        'func classify(n int) string {',
        '\tif (n < 0) {',
        '\t\treturn "neg"',
        '\t} else if (n == 0) {',
        '\t\treturn "zero"',
        '\t} else {',
        '\t\treturn "pos"',
        '\t}',
        '}',
        '',
        'func main() {}',
        '',
      ].join('\n'),
    );
  });

  it('wraps top-level statements in main, emits sorted imports and maps built-ins', () => {
    const ts = 'const x = Math.floor(1.5);\nconsole.log(parseInt("2"), x);\nconsole.log(String(x).toUpperCase());';
    const result = astTranslate(ts, 'go')!;
    assert.equal(result.complete, true);
    assert.equal(
      result.code,
      [
        'package main',
        '',
        'import (',
        '\t"fmt"',
        '\t"math"',
        '\t"strconv"',
        '\t"strings"',
        ')',
        '',
        'var x = int(math.Floor(float64(1.5)))',
        '',
        'func main() {',
        '\tfmt.Println(func() int { n, _ := strconv.Atoi("2"); return n }(), x)',
        '\tfmt.Println(strings.ToUpper(fmt.Sprint(x)))',
        '}',
        '',
      ].join('\n'),
    );
    assert.match(result.notes, /Math\.floor/);
    assert.match(result.notes, /parseInt.*strconv\.Atoi/);
    assert.match(result.notes, /console\.log.*fmt\.Println/);
    assert.match(result.notes, /toUpperCase.*strings\.ToUpper/);
    assert.match(result.notes, /浮点字面量 `1\.5`/);
    assert.match(result.notes, /顶层可执行语句已放入 `func main\(\)`/);
  });

  it('maps arrays, objects, indexing, optional types and rest params', () => {
    const first = astTranslate('function first(xs: number[]): number {\n  return xs[0];\n}', 'go')!;
    assert.equal(first.code, ['package main', '', 'func first(xs []int) int {', '\treturn xs[0]', '}', '', 'func main() {}', ''].join('\n'));

    const rest = astTranslate('function sum(...nums: number[]): number {\n  let s = 0;\n  for (const n of nums) {\n    s += n;\n  }\n  return s;\n}', 'go')!;
    assert.match(rest.code, /func sum\(nums \.\.\.int\) int \{/);

    const optional = astTranslate('function f(x: string | undefined, y?: number): string {\n  return x;\n}', 'go')!;
    assert.match(optional.code, /func f\(x \*string, y \*int\) string \{/);
    assert.match(optional.notes, /可选类型 `T \| undefined` 映射为 Go 的指针 `\*T`/);
    assert.match(optional.notes, /可选参数映射为 Go 的指针类型/);

    const object = astTranslate('const user: Record<string, string> = { name: "Ada", role: "admin" };\nconsole.log(user.name);', 'go')!;
    assert.match(object.code, /var user = map\[string\]any\{"name": "Ada", "role": "admin"\}/);
    assert.match(object.notes, /属性访问.*map/);
    assert.match(object.notes, /对象字面量映射为 Go 的 `map\[string\]any`/);
  });

  it('maps Math helpers, integer division warnings and untyped functions', () => {
    const math = astTranslate('function nums(a: number, b: number): number {\n  return Math.max(a, b) + Math.abs(a - b);\n}', 'go')!;
    assert.equal(math.complete, true);
    assert.match(math.code, /import "math"/);
    assert.match(math.code, /return \(max\(a, b\) \+ int\(math\.Abs\(float64\(\(a - b\)\)\)\)\)/);
    assert.match(math.notes, /Math\.max.*max/);
    assert.match(math.notes, /Math\.abs/);

    const div = astTranslate('function half(a: number, b: number): number {\n  return a / b;\n}', 'go')!;
    assert.equal(div.complete, true);
    assert.match(div.notes, /整数除法会截断/);

    const untyped = astTranslate('function f(x) {\n  return x;\n}', 'go')!;
    assert.equal(untyped.complete, true);
    assert.match(untyped.code, /func f\(x any\) any \{/);
  });

  it('keeps a partial result and gaps for unsupported statements', () => {
    const ts = [
      'function parse(s: string): number {',
      '  try {',
      '    return parseInt(s);',
      '  } catch (e) {',
      '    return 0;',
      '  }',
      '}',
    ].join('\n');
    const result = astTranslate(ts, 'go')!;
    assert.equal(result.complete, false);
    assert.equal(result.hasCode, true);
    assert.match(result.code, /^package main\n/);
    assert.match(result.code, /\/\/ TODO: 无法自动转换的 TS 代码（try\/catch）/);
    assert.equal(result.gaps.length, 1);
    assert.match(result.gaps[0], /^第 2 行：.*try\/catch/);
  });

  it('flags ternary expressions, async/await, default params and nested functions as gaps', () => {
    const ternary = astTranslate('function max(a: number, b: number): number {\n  return a > b ? a : b;\n}', 'go')!;
    assert.equal(ternary.complete, false);
    assert.match(ternary.gaps[0], /三元表达式/);
    assert.match(ternary.code, /nil \/\* TODO: 三元表达式 \*\//);

    const asyncFn = astTranslate('async function fetchName(id: number): Promise<string> {\n  const name = await lookup(id);\n  return name;\n}', 'go')!;
    assert.equal(asyncFn.complete, false);
    assert.ok(asyncFn.gaps.some((gap) => /async/.test(gap)));
    assert.ok(asyncFn.gaps.some((gap) => /Promise/.test(gap)));
    assert.ok(asyncFn.gaps.some((gap) => /await/.test(gap)));
    assert.match(asyncFn.code, /func fetchName\(id int\) string \{/);

    const defaultParam = astTranslate('function greet(name: string = "world"): string {\n  return "hi " + name;\n}', 'go')!;
    assert.equal(defaultParam.complete, false);
    assert.ok(defaultParam.gaps.some((gap) => /默认参数/.test(gap)));
    assert.match(defaultParam.code, /func greet\(name string\) string \{/);

    const nested = astTranslate('function outer(): number {\n  function inner(): number { return 1; }\n  return inner();\n}', 'go')!;
    assert.equal(nested.complete, false);
    assert.ok(nested.gaps.some((gap) => /嵌套函数/.test(gap)));
    assert.match(nested.code, /\/\/ TODO: 无法自动转换的嵌套函数（inner）/);
  });

  it('reports syntax errors and ignores type-only snippets', () => {
    const bad = astTranslate('function f( {', 'go')!;
    assert.equal(bad.complete, false);
    assert.equal(bad.hasCode, false);
    assert.equal(bad.code, '');
    assert.match(bad.gaps[0], /语法错误/);

    const typesOnly = astTranslate('interface User { name: string; }\ntype Id = string | number;', 'go')!;
    assert.equal(typesOnly.complete, true);
    assert.equal(typesOnly.hasCode, false);
    assert.equal(typesOnly.code, '');
    assert.match(typesOnly.notes, /类型声明 `User`/);
  });
});

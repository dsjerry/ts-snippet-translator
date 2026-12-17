export type DiagnosticSeverity = 'info' | 'warning' | 'error';
export type DiagnosticCategory = 'gap' | 'type' | 'semantic' | 'api';

export interface Diagnostic {
  severity: DiagnosticSeverity;
  category: DiagnosticCategory;
  message: string;
  line?: number;
}

export class Diagnostics {
  readonly items: Diagnostic[] = [];
  private readonly seen = new Set<string>();

  add(severity: DiagnosticSeverity, category: DiagnosticCategory, message: string, line?: number): void {
    const key = `${severity}|${category}|${line ?? ''}|${message}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.items.push({ severity, category, message, line });
  }

  get hasErrors(): boolean {
    return this.items.some((d) => d.severity === 'error');
  }
}

const SECTION_TITLES: Record<DiagnosticCategory, string> = {
  gap: '无法直接转换的部分',
  type: '类型映射',
  semantic: '语义与习惯差异',
  api: '标准库与内建映射',
};

const CATEGORY_ORDER: DiagnosticCategory[] = ['gap', 'type', 'semantic', 'api'];

export function formatDiagnostics(diagnostics: Diagnostic[]): string {
  const sections: { title: string; items: string[] }[] = [];
  for (const category of CATEGORY_ORDER) {
    const items = diagnostics
      .filter((d) => d.category === category)
      .map((d) => `${d.line ? `第 ${d.line} 行：` : ''}${d.message}`);
    if (items.length) sections.push({ title: SECTION_TITLES[category], items });
  }
  return sections
    .map((section, index) => `${index + 1}. **${section.title}**\n${section.items.map((item) => `   - ${item}`).join('\n')}`)
    .join('\n');
}

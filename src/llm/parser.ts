import { LlmError } from './client';

export interface TranslationResult {
  resultCode: string;
  notes: string;
}

const SECTION_MARKER = /^[ \t]*---(ts-original|result-code|notes)[ \t]*$/gm;

function extractFencedCode(text: string): string {
  const fenced = text.match(/```[^\n]*\n([\s\S]*?)\n?```/);
  return (fenced ? fenced[1] : text).trim();
}

export function parseLlmOutput(raw: string): TranslationResult {
  const markers = [...raw.matchAll(SECTION_MARKER)];
  const sections = new Map<string, string>();
  markers.forEach((marker, i) => {
    const start = marker.index + marker[0].length;
    const end = markers[i + 1]?.index ?? raw.length;
    sections.set(marker[1], raw.slice(start, end).trim());
  });

  const resultSection = sections.get('result-code');
  if (resultSection === undefined) {
    throw new LlmError('返回格式异常：缺少 ---result-code 段', raw);
  }

  const notes = (sections.get('notes') ?? '').replace(/\n?```\s*$/, '').trim();
  return { resultCode: extractFencedCode(resultSection), notes };
}

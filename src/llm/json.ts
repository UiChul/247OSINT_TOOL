export function extractJsonObject(content: string): { ok: true; value: unknown } | { ok: false; error: string } {
  let text = content;
  const start = text.indexOf('<think>');
  if (start >= 0) {
    const end = text.indexOf('</think>', start + 7);
    if (end < 0) return { ok: false, error: '<think> 가 닫히지 않았다' };
    text = text.slice(0, start) + text.slice(end + 8);
  }
  text = text.trim();
  if (text.startsWith('```')) {
    const newline = text.indexOf('\n');
    text = newline < 0 ? '' : text.slice(newline + 1);
    if (text.endsWith('```')) text = text.slice(0, -3);
    text = text.trim();
  }
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  if (from < 0 || to < from) return { ok: false, error: 'JSON 객체를 찾지 못했다' };
  try {
    const value: unknown = JSON.parse(text.slice(from, to + 1));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: 'JSON 객체가 아니다' };
    return { ok: true, value };
  } catch {
    return { ok: false, error: 'JSON 해석 실패' };
  }
}

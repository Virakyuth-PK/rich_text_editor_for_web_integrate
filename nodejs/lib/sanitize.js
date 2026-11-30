// A small clean-up for HTML written in the editor, before it is stored: it removes script-like elements, event attributes and
// javascript:, vbscript:, data: and blob: addresses. For public pages use a full sanitizer library as well.
export function clean(html) {
  if (!html) return html || "";
  return html
    .replace(/<\s*(script|style|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*\/?\s*(script|style|iframe|object|embed|form|link|meta)\b[^>]*>/gi, "")
    .replace(/\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\b(href|src)\s*=\s*("|')?\s*(javascript|vbscript|data|blob):[^"'\s>]*("|')?/gi, '$1="#"');
}

/* Tolerant JSON extraction for LLM responses (raw JSON, fenced blocks, or prose with embedded JSON). */

function stripFences(text: string): string {
  const fenced = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  const blocks: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = fenced.exec(text)) !== null) blocks.push(m[1].trim());
  if (blocks.length) {
    blocks.sort((a, b) => b.length - a.length);
    return blocks[0];
  }
  return text.trim();
}

function scanBalanced(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function scanBalancedArray(text: string): string | null {
  const start = text.indexOf('[');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

/** Light repair for common LLM JSON slips: trailing commas, smart quotes as delimiters. */
function repairJson(text: string): string {
  return text
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
}

function tryParse(candidate: string): unknown {
  try {
    return JSON.parse(candidate);
  } catch {
    try {
      return JSON.parse(repairJson(candidate));
    } catch {
      return undefined;
    }
  }
}

/** Extracts the first JSON object (or bare array) from a model reply. Returns null when nothing parses. */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw) return null;
  const stripped = stripFences(raw);
  // A reply that starts (after prose) with an array must be read as an array, not as its first object.
  const arrayFirst = (() => {
    const a = stripped.indexOf('[');
    const o = stripped.indexOf('{');
    return a >= 0 && (o < 0 || a < o);
  })();
  if (arrayFirst) {
    for (const candidate of [scanBalancedArray(stripped), scanBalancedArray(raw)].filter((v): v is string => Boolean(v))) {
      const parsed = tryParse(candidate);
      if (Array.isArray(parsed) && parsed.length) return { items: parsed };
    }
  }
  const candidates: string[] = [];
  candidates.push(stripped);
  const balanced = scanBalanced(stripped);
  if (balanced) candidates.push(balanced);
  const balancedRaw = scanBalanced(raw);
  if (balancedRaw) candidates.push(balancedRaw);
  for (const candidate of candidates) {
    const parsed = tryParse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  }
  // Fallback: a top-level array anywhere in the reply (wrapped as { items }).
  for (const candidate of [scanBalancedArray(stripped), scanBalancedArray(raw)].filter((v): v is string => Boolean(v))) {
    const parsed = tryParse(candidate);
    if (Array.isArray(parsed) && parsed.length) return { items: parsed };
  }
  return null;
}

export function asString(value: unknown, max = 10_000): string {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
  return s.trim().slice(0, max);
}

export function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let cleaned = String(value).replace(/[^0-9.,-]/g, '');
  if (!cleaned) return null;
  // "1,234.5" (en thousands) vs "12,50" (fr/euro decimal comma).
  if (cleaned.includes(',') && cleaned.includes('.')) cleaned = cleaned.replace(/,/g, '');
  else if ((cleaned.match(/,/g) ?? []).length > 1) cleaned = cleaned.replace(/,/g, '');
  else if (cleaned.includes(',')) {
    const after = cleaned.split(',')[1] ?? '';
    cleaned = after.length === 3 && !cleaned.includes('.') ? cleaned.replace(/,/g, '') : cleaned.replace(/,/g, '.');
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function asStringList(value: unknown, maxItems = 20, maxLen = 80): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\n]/) : [];
  const seen: string[] = [];
  for (const item of list) {
    const s = asString(item, maxLen).toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    if (s && seen.indexOf(s) === -1) seen.push(s);
    if (seen.length >= maxItems) break;
  }
  return seen;
}

export function asUrl(value: unknown): string | null {
  const s = asString(value, 1000);
  if (!s) return null;
  return /^https?:\/\/\S+$/i.test(s) ? s : null;
}

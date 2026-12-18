/**
 * Copy clean-up for product text.
 *
 * Supplier imports and AI drafts sometimes repeat the same sentence twice in a row — the same
 * line twice, or the same paragraph twice. On the storefront it reads as a bug. Only *adjacent*
 * repetitions are removed, so intentional structure (lists, blank lines between blocks) is kept.
 */

const normalize = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();

export function collapseRepeatedLines(text: string | null | undefined): string {
  const source = String(text ?? '').replace(/\r\n/g, '\n');
  if (!source.trim()) return '';
  const out: string[] = [];
  let previous = '';
  for (const rawLine of source.split('\n')) {
    const line = rawLine.replace(/[ \t]+$/, '');
    const key = normalize(line);
    if (key && key === previous) continue;
    if (key) previous = key;
    out.push(line);
  }
  return out.join('\n').trim();
}

/** Same idea across paragraphs separated by a blank line. */
export function collapseRepeatedParagraphs(text: string | null | undefined): string {
  const blocks = collapseRepeatedLines(text).split(/\n{2,}/);
  const out: string[] = [];
  let previous = '';
  for (const block of blocks) {
    const key = normalize(block);
    if (!key) continue;
    if (key === previous) continue;
    previous = key;
    out.push(block.trim());
  }
  return out.join('\n\n');
}

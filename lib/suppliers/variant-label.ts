/**
 * Variant labels.
 *
 * CJ names a variant with the *product* name plus a suffix (and sometimes a structured
 * `Color:Red;Size:M` key). Showing that string as-is is why every option of a listing read like
 * the product title repeated: the buyer could not tell the models apart. These helpers turn the
 * supplier string into the short label a shop displays ("Noir · M") and into the option map the
 * product page groups on.
 */

export interface VariantLabel {
  /** Short, human label: never the product title when something else is available. */
  label: string;
  /** Parsed options, e.g. `{ color: 'Red', size: 'M' }`. */
  options: Record<string, string>;
}

const SEPARATORS = /^[\s\-–—:;,/|·()[\]]+|[\s\-–—:;,/|·()[\]]+$/g;

function tidy(value: string): string {
  return value.replace(/\s+/g, ' ').replace(SEPARATORS, ' ').trim();
}

function comparable(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** « Color:Red;Size:M » / « Color: Red, Size: M » → { color: 'Red', size: 'M' } */
export function parseVariantOptions(raw: string): Record<string, string> {
  const text = String(raw ?? '');
  if (!text.includes(':')) return {};
  const options: Record<string, string> = {};
  for (const part of text.split(/[;|,]/)) {
    const index = part.indexOf(':');
    if (index < 1) continue;
    const key = tidy(part.slice(0, index)).toLowerCase();
    const value = tidy(part.slice(index + 1));
    if (!key || !value || key.length > 24 || value.length > 40) continue;
    if (!/^[a-z][a-z\d _-]{0,23}$/.test(key)) continue;
    options[key] = value;
  }
  return options;
}

/** « Color:Red;Size:M » → « Red · M » */
function optionsLabel(options: Record<string, string>): string {
  const values = Object.values(options);
  return values.join(' · ');
}

/**
 * Some suppliers name a variant by its dimensions (« long=225,width=185,height=75 »). That is a
 * size, not a model name: it becomes « 225 × 185 × 75 mm ».
 */
function dimensionLabel(raw: string): string | null {
  const text = raw.toLowerCase();
  if (!/^[^=]+=/.test(text)) return null;
  const read = (key: string) => {
    const match = text.match(new RegExp(`${key}\\s*=\\s*(\\d{1,4}(?:[.,]\\d+)?)`));
    return match ? Number(match[1].replace(',', '.')) : null;
  };
  const length = read('long') ?? read('length') ?? read('l');
  const width = read('width') ?? read('w');
  const height = read('height') ?? read('h');
  const parts = [length, width, height].filter((value): value is number => value !== null);
  if (parts.length < 2) return null;
  const unit = /mm/.test(text) ? 'mm' : /cm/.test(text) ? 'cm' : 'mm';
  return `${parts.map((value) => String(value)).join(' × ')} ${unit}`;
}

/**
 * A variant label that is not the product title.
 *
 * The title is removed wherever it appears (CJ repeats it, sometimes with a different
 * punctuation), then the remaining suffix is kept. A variant genuinely named like the product
 * falls back to its parsed options, then to « Default ».
 */
export function variantLabel(rawName: string, productTitle: string): VariantLabel {
  const raw = String(rawName ?? '').replace(/\s+/g, ' ').trim();
  const options = parseVariantOptions(raw);
  const structured = optionsLabel(options);

  if (!raw) return { label: structured || 'Default', options };

  const dimensions = dimensionLabel(raw);
  if (dimensions) return { label: dimensions, options };

  /* Structured keys already describe the model better than the concatenated name. */
  if (structured && comparable(raw).startsWith(comparable(Object.keys(options).join('')))) {
    return { label: structured, options };
  }

  let rest = raw;
  const title = String(productTitle ?? '').replace(/\s+/g, ' ').trim();
  if (title.length > 3) {
    /* Whole-title match first (fast, exact after normalising punctuation). */
    if (comparable(rest).startsWith(comparable(title))) {
      rest = rest.slice(title.length);
    } else {
      /* Punctuation may differ: remove the title token by token when the prefix matches. */
      const titleWords = title.split(' ').length;
      const words = rest.split(' ');
      if (words.length > titleWords) {
        const prefix = words.slice(0, titleWords).join(' ');
        if (comparable(prefix) === comparable(title)) rest = words.slice(titleWords).join(' ');
      }
    }
    /* A repeated title in the middle of the name is not a model either. */
    const titleKey = comparable(title);
    if (titleKey && comparable(rest) === titleKey) rest = '';
    const parts = rest.split(/\s+/).filter((word) => comparable(word) !== titleKey);
    if (comparable(rest) !== titleKey && parts.length) rest = parts.join(' ');
  }

  const cleaned = tidy(rest);
  if (cleaned.length >= 2 && comparable(cleaned) !== comparable(title)) {
    return { label: cleaned.slice(0, 80), options };
  }
  if (structured) return { label: structured, options };
  return { label: 'Default', options };
}

/** True when a stored variant name is really the product title (it must be rewritten). */
export function looksLikeProductTitle(name: string, title: string): boolean {
  const clean = comparable(name);
  const product = comparable(title);
  if (!clean || !product) return false;
  return clean === product || (product.length > 8 && clean.startsWith(product));
}

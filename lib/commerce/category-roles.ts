/**
 * Category roles.
 *
 * A category is not just a name in a tree: it decides what a listing in it *is*. A « PDF »
 * product is a download, a « Licence » ships nothing, a « T-shirt » needs a size. The role
 * (product type, selling unit, attribute sheet) is stored on the category and inherited from
 * the family, so the admin form can show the right fields and the product page the right
 * characteristics instead of one generic form for everything.
 */

export type Locale = 'fr' | 'en';

export type AttributeType = 'text' | 'number' | 'select';

export interface CategoryAttribute {
  key: string;
  fr: string;
  en: string;
  type: AttributeType;
  options?: string[];
  required?: boolean;
}

export interface CategoryNode {
  id: string;
  slug: string;
  name_fr: string;
  name_en: string;
  parent_id: string | null;
  product_type?: string | null;
  unit_label?: string | null;
  attribute_schema?: unknown;
  sort_order?: number | null;
  active?: boolean;
}

export interface CategoryTreeNode extends CategoryNode {
  children: CategoryTreeNode[];
  depth: number;
}

const TYPES = new Set(['text', 'number', 'select']);

/** Tolerates anything the admin pasted or an old row still holds. */
export function normalizeAttributes(value: unknown): CategoryAttribute[] {
  if (!Array.isArray(value)) return [];
  const out: CategoryAttribute[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const key = String(row.key ?? '').trim().slice(0, 40);
    if (!key || seen.has(key)) continue;
    const type = String(row.type ?? 'text') as AttributeType;
    const options = Array.isArray(row.options)
      ? row.options.map((o) => String(o ?? '').trim()).filter(Boolean).slice(0, 40)
      : undefined;
    seen.add(key);
    out.push({
      key,
      fr: String(row.fr ?? row.label_fr ?? key).trim().slice(0, 80) || key,
      en: String(row.en ?? row.label_en ?? key).trim().slice(0, 80) || key,
      type: TYPES.has(type) ? type : 'text',
      ...(options && options.length ? { options } : {}),
      ...(row.required === true ? { required: true } : {}),
    });
    if (out.length >= 30) break;
  }
  return out;
}

/** Families → categories → subcategories, sorted, orphans kept at the top level. */
export function buildCategoryTree(nodes: CategoryNode[]): CategoryTreeNode[] {
  const byId = new Map(nodes.map((n) => [String(n.id), n]));
  const childrenOf = new Map<string, CategoryNode[]>();
  for (const node of nodes) {
    const parent = node.parent_id && byId.has(String(node.parent_id)) ? String(node.parent_id) : '';
    const list = childrenOf.get(parent) ?? [];
    list.push(node);
    childrenOf.set(parent, list);
  }
  const sort = (a: CategoryNode, b: CategoryNode) =>
    (Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)) ||
    String(a.name_fr || a.name_en).localeCompare(String(b.name_fr || b.name_en), 'fr');
  const walk = (parent: string, depth: number): CategoryTreeNode[] =>
    (childrenOf.get(parent) ?? [])
      .slice()
      .sort(sort)
      .map((node) => ({ ...node, depth, children: depth < 2 ? walk(String(node.id), depth + 1) : [] }));
  return walk('', 0);
}

/** Root → … → the category itself. Empty when the id is unknown. */
export function categoryPath(nodes: CategoryNode[], id: string | null | undefined): CategoryNode[] {
  if (!id) return [];
  const byId = new Map(nodes.map((n) => [String(n.id), n]));
  const path: CategoryNode[] = [];
  let current = byId.get(String(id));
  let guard = 0;
  while (current && guard < 8) {
    path.unshift(current);
    current = current.parent_id ? byId.get(String(current.parent_id)) : undefined;
    guard += 1;
  }
  return path;
}

export interface CategoryRole {
  product_type: string | null;
  unit_label: string | null;
  attributes: CategoryAttribute[];
  /** Root → leaf, for display. */
  path: CategoryNode[];
}

/**
 * A category that documents nothing still needs a usable form: rather than a blank block the
 * form falls back to what its type always has. A category that writes its own sheet replaces
 * those defaults entirely.
 */
const DEFAULT_ATTRIBUTES: Array<{ prefix: string; attributes: CategoryAttribute[] }> = [
  {
    prefix: 'digital',
    attributes: [
      { key: 'format', fr: 'Format livré', en: 'Delivered format', type: 'text' },
      { key: 'language', fr: 'Langue', en: 'Language', type: 'text' },
      { key: 'licence', fr: "Licence d'utilisation", en: 'Usage licence', type: 'text' },
    ],
  },
  {
    prefix: 'web_service',
    attributes: [
      { key: 'deliverables', fr: 'Livrables', en: 'Deliverables', type: 'text' },
      { key: 'delay', fr: 'Délai annoncé', en: 'Announced lead time', type: 'text' },
      { key: 'revisions', fr: 'Révisions incluses', en: 'Included revisions', type: 'number' },
    ],
  },
  {
    prefix: 'physical',
    attributes: [
      { key: 'material', fr: 'Matière', en: 'Material', type: 'text' },
      { key: 'color', fr: 'Couleur', en: 'Colour', type: 'text' },
      { key: 'warranty', fr: 'Garantie', en: 'Warranty', type: 'text' },
    ],
  },
];

function defaultAttributes(productType: string | null): CategoryAttribute[] {
  if (!productType) return [];
  const match = DEFAULT_ATTRIBUTES.find((entry) => productType.startsWith(entry.prefix));
  return match ? match.attributes.map((attribute) => ({ ...attribute })) : [];
}

/**
 * The leaf wins, then its parent, then the family: a subcategory may document its own
 * parameters without repeating what its family already says.
 */
export function categoryRole(nodes: CategoryNode[], id: string | null | undefined): CategoryRole {
  const path = categoryPath(nodes, id);
  let product_type: string | null = null;
  let unit_label: string | null = null;
  let attributes: CategoryAttribute[] = [];
  for (const node of path) {
    if (!product_type && node.product_type) product_type = node.product_type;
    if (!unit_label && node.unit_label) unit_label = node.unit_label;
    const own = normalizeAttributes(node.attribute_schema);
    if (own.length) attributes = own;
  }
  if (!attributes.length) attributes = defaultAttributes(product_type);
  return { product_type, unit_label, attributes, path };
}

/** What products.specs should look like after editing: trimmed strings, empty keys dropped. */
export function cleanSpecs(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const key = rawKey.replace(/\s+/g, ' ').trim().slice(0, 60);
    const text = rawValue === null || rawValue === undefined ? '' : String(rawValue).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (key && text) out[key] = text;
  }
  return out;
}

export interface AttributeRow {
  key: string;
  label: string;
  value: string;
}

/**
 * Specs for the product page: known attributes come first with their translated label, then
 * anything the supplier added that the category does not describe, under the key it was
 * stored with.
 */
export function attributeRows(specs: unknown, attributes: CategoryAttribute[], locale: Locale): AttributeRow[] {
  const bag = cleanSpecs(specs);
  /* Supplier feeds spell keys their own way (« Net weight », « net_weight »): the match ignores
     case and separators so a known characteristic keeps its translated label. */
  const keyOf = (key: string) => key.toLowerCase().replace(/[\s_.-]+/g, '');
  const byKey = new Map(Object.entries(bag).map(([key, value]) => [keyOf(key), { key, value }]));
  const rows: AttributeRow[] = [];
  const used = new Set<string>();
  for (const attribute of attributes) {
    const hit = byKey.get(keyOf(attribute.key));
    if (!hit) continue;
    used.add(hit.key);
    rows.push({ key: hit.key, label: locale === 'fr' ? attribute.fr : attribute.en, value: hit.value });
  }
  for (const [key, value] of Object.entries(bag)) {
    if (used.has(key)) continue;
    rows.push({ key, label: key, value });
  }
  return rows;
}

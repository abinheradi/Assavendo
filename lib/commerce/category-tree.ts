import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Supplier catalogues name their categories their own way ("Office & School Supplies", "Home &
 * Garden"). This module maps a supplier label onto the shop's own tree, and creates the missing
 * subcategory when nothing fits — so an import never lands with no category at all.
 */

export interface CategoryNode {
  id: string;
  slug: string;
  name_en: string;
  name_fr: string;
  parent_id: string | null;
  product_type: string | null;
  active: boolean;
  sort_order: number | null;
  /** Attribute template of the category; a created child inherits its parent's. */
  attribute_schema?: unknown;
}

export interface CategoryDecision {
  categoryId: string | null;
  /** True when the category was created by this call. */
  created: boolean;
  /** Human name of the chosen or created category. */
  name: string | null;
  /** Parent of a created category, for a readable message. */
  parentName: string | null;
}

/** Words that carry no meaning when comparing two category labels. */
const STOP = new Set([
  'the', 'and', 'for', 'with', 'of', 'a', 'an', 'to', 'in', 'on',
  'de', 'du', 'des', 'et', 'la', 'le', 'les', 'pour', 'avec', 'en', 'au', 'aux',
  'product', 'products', 'produit', 'produits', 'goods', 'items', 'other', 'others', 'general', 'divers',
]);

export function normalizeLabel(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Plural forms must not hide a match: "Pet Supplies" is the shop's "Pets". */
function singular(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith('s')) return token.slice(0, -1);
  return token;
}

function tokens(value: string): string[] {
  return Array.from(new Set(
    normalizeLabel(value)
      .split(' ')
      .filter((token) => token.length > 1 && !STOP.has(token))
      .map(singular),
  ));
}

/** 0 = nothing in common, 1 = same wording. */
function similarity(hint: string[], name: string): number {
  const nameTokens = tokens(name);
  if (!hint.length || !nameTokens.length) return 0;
  if (normalizeLabel(name) === hint.join(' ')) return 1;
  const shared = nameTokens.filter((token) => hint.includes(token)).length;
  if (!shared) return 0;
  const coverage = shared / nameTokens.length;
  const union = new Set([...nameTokens, ...hint]).size;
  const jaccard = shared / union;
  return coverage * 0.65 + jaccard * 0.35;
}

function depthOf(node: CategoryNode, byId: Map<string, CategoryNode>): number {
  let depth = 0;
  let current = node;
  while (current.parent_id && depth < 5) {
    const parent = byId.get(current.parent_id);
    if (!parent) break;
    current = parent;
    depth += 1;
  }
  return depth;
}

export function matchCategory(nodes: CategoryNode[], hints: string[]): CategoryNode | null {
  const usable = nodes.filter((node) => node.active && (node.name_en || node.name_fr));
  const cleanHints = hints.map((hint) => hint.trim()).filter((hint) => hint.length > 1);
  if (!usable.length || !cleanHints.length) return null;

  const byId = new Map(usable.map((node) => [node.id, node]));
  /* Hints arrive most specific first: the supplier's own leaf name decides before its parents do,
     otherwise "Lamps" would be swallowed by the "Home" of "Home & Garden Lamps". */
  for (const hint of cleanHints) {
    const hintTokens = tokens(hint);
    if (!hintTokens.length) continue;
    let best: CategoryNode | null = null;
    let bestScore = 0;
    for (const node of usable) {
      const score = Math.max(similarity(hintTokens, node.name_en), similarity(hintTokens, node.name_fr))
        /* A deeper node is more specific, so it wins a near tie. */
        + depthOf(node, byId) * 0.01;
      if (score > bestScore) {
        bestScore = score;
        best = node;
      }
    }
    if (best && bestScore >= 0.62) return best;
  }
  return null;
}

function slugifyLabel(value: string): string {
  return normalizeLabel(value).replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
}

async function loadNodes(supabase: SupabaseClient): Promise<CategoryNode[]> {
  const { data } = await supabase
    .from('categories')
    .select('id,slug,name_en,name_fr,parent_id,product_type,active,sort_order,attribute_schema')
    .order('sort_order')
    .limit(500);
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    slug: String(row.slug),
    name_en: String(row.name_en ?? ''),
    name_fr: String(row.name_fr ?? row.name_en ?? ''),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    product_type: row.product_type ? String(row.product_type) : null,
    active: row.active !== false,
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : null,
    attribute_schema: row.attribute_schema ?? [],
  }));
}

function familySlugFor(productType: string): string {
  if (productType === 'digital_download' || productType === 'web_service') return 'digital';
  return 'physical-goods';
}

/**
 * Finds the category that best describes the supplier's labels, creating it under the closest
 * parent when the shop has no equivalent yet. Never throws: an import must not fail because of a
 * missing category.
 */
export async function ensureCategory(
  supabase: SupabaseClient,
  hints: string[],
  productType: string,
): Promise<CategoryDecision> {
  const empty: CategoryDecision = { categoryId: null, created: false, name: null, parentName: null };
  const cleanHints = Array.from(new Set(hints.map((hint) => hint.trim()).filter((hint) => hint.length > 1)));
  if (!cleanHints.length) return empty;

  try {
    const nodes = await loadNodes(supabase);
    const match = matchCategory(nodes, cleanHints);
    if (match) return { categoryId: match.id, created: false, name: match.name_fr || match.name_en, parentName: null };

    const family = nodes.find((node) => node.parent_id === null && node.slug === familySlugFor(productType));
    if (!family) return empty;

    /* When the supplier mentions a section the shop already has (Home, Electronics…), the new
       subcategory goes there instead of straight under the family. */
    const level1 = nodes.filter((node) => node.parent_id === family.id);
    let parent = family;
    let parentScore = 0;
    for (const node of level1) {
      for (const hint of cleanHints) {
        const score = Math.max(similarity(tokens(hint), node.name_en), similarity(tokens(hint), node.name_fr));
        if (score > parentScore) {
          parentScore = score;
          parent = node;
        }
      }
    }
    if (parentScore < 0.62) parent = family;

    const label = cleanHints[0].replace(/\s+/g, ' ').slice(0, 60);
    /* A label that is just the parent's own name would create a meaningless duplicate. */
    if (!label || normalizeLabel(label) === normalizeLabel(parent.name_en) || normalizeLabel(label) === normalizeLabel(parent.name_fr)) {
      return { categoryId: parent.id, created: false, name: parent.name_fr || parent.name_en, parentName: null };
    }

    const baseSlug = `${parent.slug}-${slugifyLabel(label)}`.slice(0, 80) || `${parent.slug}-categorie`;
    const taken = new Set(nodes.map((node) => node.slug));
    let slug = baseSlug;
    for (let i = 2; taken.has(slug) && i < 20; i += 1) slug = `${baseSlug}-${i}`;

    const siblings = nodes.filter((node) => node.parent_id === parent.id);
    const nextOrder = siblings.reduce((max, node) => Math.max(max, node.sort_order ?? 0), 0) + 1;

    const { data, error } = await supabase
      .from('categories')
      .insert({
        slug,
        name_en: label,
        name_fr: label,
        parent_id: parent.id,
        active: true,
        sort_order: nextOrder,
        product_type: null,
        attribute_schema: Array.isArray(parent.attribute_schema) ? parent.attribute_schema : [],
      })
      .select('id')
      .single();
    if (error || !data) return { categoryId: null, created: false, name: null, parentName: null };
    return {
      categoryId: String((data as { id: string }).id),
      created: true,
      name: label,
      parentName: parent.name_fr || parent.name_en,
    };
  } catch {
    return empty;
  }
}

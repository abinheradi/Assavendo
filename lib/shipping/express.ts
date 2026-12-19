import { getShippingZonesLive, type StoreShippingZone } from '../commerce/store';
import { pickZoneForCountry } from '../commerce/regions';
import { createAdminClient, createPublicClient } from '../supabase/admin';

/**
 * The shop's own express carriers.
 *
 * A shipping rule belongs to a supplier, but express is the shop's service: it ships whatever the
 * product's supplier is. Only **manual** suppliers (no order API) act as express carriers — the
 * automated ones are the « supplier carrier » option, and their rules are just the fallback the
 * cart uses when no carrier was chosen yet. Rules sharing a name are merged (the cheapest one
 * wins) so the checkout can key the buyer's choice on the carrier name.
 */
async function manualZones(): Promise<StoreShippingZone[]> {
  const zones = await getShippingZonesLive();
  if (!zones.length) return [];
  const supplierIds = Array.from(new Set(zones.map((zone) => zone.supplier_id).filter(Boolean)));
  const manual = new Set<string>();
  /* `suppliers` is administrator-only under RLS: the anon client sees nothing, which used to hide
     every express carrier. The service client answers, and an unreadable table falls back to all
     rules rather than an empty express list. */
  for (const client of [createAdminClient, createPublicClient]) {
    try {
      const { data } = await client().from('suppliers').select('id,adapter,status').in('id', supplierIds);
      const rows = (data ?? []) as Array<{ id: string; adapter: string | null; status: string | null }>;
      if (!rows.length) continue;
      for (const row of rows) {
        if (row.status === 'active' && String(row.adapter ?? 'manual') !== 'cj') manual.add(row.id);
      }
      break;
    } catch {
      continue;
    }
  }
  if (!manual.size) return zones;
  return zones.filter((zone) => manual.has(zone.supplier_id));
}

/** Every express rule, whatever the destination (product pages list them country by country). */
export async function expressZones(): Promise<StoreShippingZone[]> {
  return manualZones();
}

/** The express carriers serving one destination, one entry per carrier name. */
export async function expressZonesForCountry(country: string): Promise<StoreShippingZone[]> {
  const code = String(country ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return [];
  const zones = await manualZones();
  if (!zones.length) return [];
  const matching = pickZoneForCountry(zones, code);
  const cheapest = new Map<string, StoreShippingZone>();
  for (const zone of matching) {
    const key = zone.name.trim().toLowerCase();
    const current = cheapest.get(key);
    if (!current || zone.amount_minor < current.amount_minor) cheapest.set(key, zone);
  }
  return Array.from(cheapest.values());
}

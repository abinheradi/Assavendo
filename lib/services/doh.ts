/**
 * Minimal DNS-over-HTTPS client (Google public resolver, no API key, no quota).
 * Used by the diagnostic tools (DNS, blacklist, hosting…) on the server only.
 */

const DOH = 'https://dns.google/resolve';

export interface DohAnswer {
  name: string;
  type: number;
  TTL: number;
  data: string;
}

export interface DohResponse {
  Status: number;
  AD?: boolean;
  Answer?: DohAnswer[];
}

const TYPE_CODES: Record<string, number> = {
  A: 1,
  NS: 2,
  CNAME: 5,
  MX: 15,
  TXT: 16,
  AAAA: 28,
  CAA: 257,
};

export async function dohQuery(name: string, type: keyof typeof TYPE_CODES | number, timeoutMs = 6000): Promise<DohResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const typeParam = typeof type === 'number' ? type : TYPE_CODES[type];
  try {
    const res = await fetch(`${DOH}?name=${encodeURIComponent(name)}&type=${typeParam}`, {
      headers: { accept: 'application/dns-json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as DohResponse;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function dohAnswers(res: DohResponse | null, type: keyof typeof TYPE_CODES | number): string[] {
  if (!res || !Array.isArray(res.Answer)) return [];
  const wanted = typeof type === 'number' ? type : TYPE_CODES[type];
  return res.Answer.filter((a) => a.type === wanted).map((a) => a.data);
}

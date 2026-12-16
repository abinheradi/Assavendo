import { NextRequest, NextResponse } from 'next/server';
import { badRequest, guardAdmin, UUID_RE } from '../../../../../../lib/ai/guard';
import { loadSafeProviders } from '../../../../../../lib/ai/registry';
import { listModelsForProvider, testProvider } from '../../../../../../lib/ai/router';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const { c, r } = await guardAdmin();
  if (r) return r;
  try {
    const b = (await request.json()) as Record<string, unknown>;
    const id = String(b.id ?? '');
    if (!UUID_RE.test(id)) return badRequest('Invalid provider id.');
    if (b.kind === 'models') {
      // Read-only: lists what the stored key can call, nothing is persisted.
      const models = await listModelsForProvider(c.supabase, id);
      if (!models.ok) return NextResponse.json({ error: models.error || 'Could not list the models.' }, { status: 400 });
      return NextResponse.json({ models: models.models ?? [] });
    }
    const result = await testProvider(c.supabase, id);
    if (!result) return NextResponse.json({ error: 'Provider not found.' }, { status: 404 });
    const providers = await loadSafeProviders(c.supabase);
    return NextResponse.json({
      result,
      provider: providers.find((p) => p.id === id) ?? null,
      providers,
    });
  } catch (error) {
    console.error('AI provider test failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Could not test the provider.' }, { status: 500 });
  }
}

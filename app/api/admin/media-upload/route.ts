import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BUCKET = 'product-media';
const ALLOWED: Record<string, { ext: string; max: number }> = {
  'image/jpeg': { ext: '.jpg', max: 10 * 1024 * 1024 },
  'image/png': { ext: '.png', max: 10 * 1024 * 1024 },
  'image/webp': { ext: '.webp', max: 10 * 1024 * 1024 },
  'image/gif': { ext: '.gif', max: 10 * 1024 * 1024 },
  'video/mp4': { ext: '.mp4', max: 30 * 1024 * 1024 },
  'video/webm': { ext: '.webm', max: 30 * 1024 * 1024 },
};

function safeBaseName(value: string): string {
  return value.split(/[\\/]/).pop()?.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(-80) || 'media';
}

/** Creates a short-lived, one-use upload token; bytes go directly from the admin browser to Storage. */
export async function POST(request: NextRequest) {
  const { user, isAdmin, aal2, supabase } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  try {
    const body = await request.json() as Record<string, unknown>;
    const productId = String(body.productId ?? '');
    const filename = safeBaseName(String(body.filename ?? 'media'));
    const contentType = String(body.contentType ?? '').toLowerCase();
    const size = Number(body.size);
    const spec = ALLOWED[contentType];
    if (!/^[0-9a-f-]{36}$/i.test(productId)) return NextResponse.json({ error: 'Invalid product.' }, { status: 400 });
    if (!spec || !Number.isSafeInteger(size) || size < 1 || size > spec.max) {
      return NextResponse.json({ error: 'Unsupported media or file too large. Images: 10 MB max; MP4/WebM video: 30 MB max.' }, { status: 413 });
    }
    const { data: product, error: productError } = await supabase.from('products').select('id').eq('id', productId).maybeSingle();
    if (productError || !product) return NextResponse.json({ error: 'Product not found.' }, { status: 404 });

    const ext = filename.match(/\.[a-z0-9]+$/i)?.[0]?.toLowerCase();
    const base = ext === spec.ext ? filename : `${filename.replace(/\.[a-z0-9]+$/i, '')}${spec.ext}`;
    const path = `${productId}/${randomUUID()}-${base}`;
    const storage = createAdminClient().storage.from(BUCKET);
    const { data, error } = await storage.createSignedUploadUrl(path, { upsert: false });
    if (error || !data?.token) {
      console.error('Media upload token failed', error?.message ?? 'missing token');
      return NextResponse.json({ error: 'Could not prepare media upload. Check the product-media bucket migration.' }, { status: 500 });
    }
    const { data: urlData } = storage.getPublicUrl(path);
    return NextResponse.json({ bucket: BUCKET, path, token: data.token, publicUrl: urlData.publicUrl, contentType, size }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Invalid media upload request.' }, { status: 400 });
  }
}

import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminContext } from '../../../../lib/admin';
import { createAdminClient } from '../../../../lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const BUCKET = 'product-files';
const MAX_BYTES = 200 * 1024 * 1024;

const SAFE_MIME: Record<string, string> = {
  '.zip': 'application/zip',
  '.pdf': 'application/pdf',
  '.epub': 'application/epub+zip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function safeName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.normalize('NFKD').replace(/[^\w.\- ]+/g, '').trim().replace(/\s+/g, '-').slice(-120);
  return cleaned || 'file';
}

/**
 * Uploads a digital product file to the private `product-files` bucket.
 * Multipart: file, productId.
 */
export async function POST(request: NextRequest) {
  const { user, isAdmin, aal2, supabase } = await getAdminContext();
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
  if (!isAdmin) return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
  if (!aal2) return NextResponse.json({ error: 'MFA verification required.', mfaRequired: true }, { status: 403 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Invalid upload request.' }, { status: 400 });
  }
  const file = form.get('file');
  const productId = String(form.get('productId') ?? '');
  if (!(file instanceof File) || file.size <= 0) return NextResponse.json({ error: 'Choose a file to upload.' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File is too large (200 MB maximum).' }, { status: 413 });
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return NextResponse.json({ error: 'Save the product first, then upload its files.' }, { status: 400 });

  const { data: product } = await supabase.from('products').select('id').eq('id', productId).maybeSingle();
  if (!product) return NextResponse.json({ error: 'Product not found.' }, { status: 404 });

  const name = safeName(file.name || 'file');
  const ext = (name.match(/\.[a-z0-9]+$/i)?.[0] ?? '').toLowerCase();
  const mime = SAFE_MIME[ext] || (file.type && /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : 'application/octet-stream');
  const path = `${productId}/${randomUUID().slice(0, 8)}-${name}`;

  try {
    const admin = createAdminClient();
    const buffer = Buffer.from(await file.arrayBuffer());
    const { error } = await admin.storage.from(BUCKET).upload(path, buffer, { contentType: mime, upsert: false });
    if (error) {
      console.error('Product file upload failed', error.message);
      return NextResponse.json({ error: 'Could not store the file. Check the storage bucket configuration.' }, { status: 500 });
    }
    return NextResponse.json({ file: { bucket: BUCKET, path, size: file.size, mime, name } }, { status: 201 });
  } catch (error) {
    console.error('Product file upload error', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'File storage is not configured on this deployment.' }, { status: 500 });
  }
}

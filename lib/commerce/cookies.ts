import type { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';

export const CART_COOKIE = 'av_cart';
export const CART_COOKIE_MAX_AGE = 60 * 60 * 24 * 60;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function tokenFromRequest(request: NextRequest): { token: string; fresh: boolean } {
  const existing = request.cookies.get(CART_COOKIE)?.value;
  if (typeof existing === 'string' && UUID_RE.test(existing)) return { token: existing, fresh: false };
  return { token: randomUUID(), fresh: true };
}

export function attachCartCookie(response: NextResponse, token: string, fresh: boolean): NextResponse {
  if (!fresh) return response;
  response.cookies.set(CART_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: CART_COOKIE_MAX_AGE,
  });
  return response;
}

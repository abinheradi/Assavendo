import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/** Canonical origin from `APP_URL` (production: `https://assavendo.store`); null when malformed. */
function canonicalOrigin(): URL | null {
  try {
    return new URL(process.env.APP_URL || 'https://assavendo.store');
  } catch {
    return null;
  }
}

const PUBLIC_FILE = /\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|css|js|map|txt|xml|woff2?|webmanifest)$/i;

/**
 * The locale is part of the address from now on: no cookie is written, so a page response stays
 * a plain cache entry (a Set-Cookie header would keep the CDN from storing it).
 */
function preferredLocale(request: NextRequest): 'fr' | 'en' {
  const cookie = request.cookies.get('av_locale')?.value;
  if (cookie === 'fr' || cookie === 'en') return cookie;
  const header = request.headers.get('accept-language') || '';
  const first = header.split(',')[0]?.toLowerCase() || '';
  // A crawler or a bare request sends no preference: French is the shop's first language.
  if (!first) return 'fr';
  return first.startsWith('en') ? 'en' : 'fr';
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // One host, one canonical: both `assavendo.store` and `www.assavendo.store` answer today,
  // which splits links and search signals. `APP_URL` decides which one wins.
  const canonical = canonicalOrigin();
  const host = request.headers.get('host')?.toLowerCase() || '';
  if (canonical && host === `www.${canonical.host.toLowerCase()}`) {
    const target = new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, canonical.origin);
    return NextResponse.redirect(target, 308);
  }

  // Public API, admin console and static assets are served without a locale prefix.
  /* `/og` is the share image (a root route handler): a locale prefix would 404 it. */
  const bypassLocale = pathname.startsWith('/api')
    || pathname.startsWith('/admin')
    || pathname.startsWith('/_next')
    || pathname === '/og'
    || PUBLIC_FILE.test(pathname);

  if (!bypassLocale) {
    const segments = pathname.split('/').filter(Boolean);
    const first = segments[0];
    const hasLocale = first === 'fr' || first === 'en';
    if (!hasLocale) {
      const locale = preferredLocale(request);
      const url = request.nextUrl.clone();
      url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;
      const redirect = NextResponse.redirect(url);
      /* Remembering the choice is what keeps the redirect instant on the next visit. */
      redirect.cookies.set('av_locale', locale, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
      return redirect;
    }
    return NextResponse.next({ request });
  }

  // Session refresh for Supabase auth on account and admin routes. `/account` needs it too:
  // without the server-side refresh the cookie expires mid-visit and the customer is logged out.
  let response = NextResponse.next({ request });
  const needsAuthRefresh = pathname.startsWith('/admin') || /^\/(?:fr|en)\/account(?:\/|$)/.test(pathname);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!needsAuthRefresh || !url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (values) => {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

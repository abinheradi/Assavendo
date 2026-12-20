import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const LOCALE_COOKIE = 'av_locale';
const PUBLIC_FILE = /\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|css|js|map|txt|xml|woff2?|webmanifest)$/i;

function preferredLocale(request: NextRequest): 'fr' | 'en' {
  const cookie = request.cookies.get(LOCALE_COOKIE)?.value;
  if (cookie === 'fr' || cookie === 'en') return cookie;
  const header = request.headers.get('accept-language') || '';
  const first = header.split(',')[0]?.toLowerCase() || '';
  return first.startsWith('fr') ? 'fr' : 'en';
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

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
      redirect.cookies.set(LOCALE_COOKIE, locale, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
      return redirect;
    }
    const locale = first as 'fr' | 'en';
    let response = NextResponse.next({ request });
    if (request.cookies.get(LOCALE_COOKIE)?.value !== locale) {
      response.cookies.set(LOCALE_COOKIE, locale, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
    }
    return response;
  }

  // Session refresh for Supabase auth on account and admin routes.
  let response = NextResponse.next({ request });
  const needsAuthRefresh = pathname.startsWith('/admin');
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

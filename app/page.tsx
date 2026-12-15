import { redirect } from 'next/navigation';
import { cookies, headers } from 'next/headers';

/** Bare root: redirects to the visitor's preferred locale prefix. */
export default async function RootPage() {
  const store = await cookies();
  const headerList = await headers();
  const cookie = store.get('av_locale')?.value;
  let locale: 'fr' | 'en' = 'fr';
  if (cookie === 'en' || cookie === 'fr') {
    locale = cookie;
  } else {
    const accept = (headerList.get('accept-language') || '').toLowerCase();
    const first = accept.split(',')[0] || '';
    locale = first.startsWith('fr') ? 'fr' : first ? 'en' : 'fr';
  }
  redirect(`/${locale}`);
}

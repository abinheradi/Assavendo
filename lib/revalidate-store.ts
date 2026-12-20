import { revalidatePath } from 'next/cache';

/**
 * Drops the cached storefront pages after an admin change (product, category, shipping rule,
 * settings). Without it a published product would wait for the 60-second window before it shows
 * up, and a changed shipping rate would linger on the product page.
 */
export function revalidateStorefront(): void {
  try {
    revalidatePath('/', 'layout');
  } catch {
    /* revalidation is best-effort: the page's own window still applies */
  }
}

import { jsonLdScript } from '../../lib/seo';

/** Structured data block (Organization, WebSite, Product): invisible, machine readable. */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(data) }} />;
}

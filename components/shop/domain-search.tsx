'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Loader2, Search, ShoppingBag, TriangleAlert } from 'lucide-react';
import { useStore } from './store-provider';
import type { Locale } from '../../lib/i18n';

interface Row {
  variantId: string;
  tld: string;
  domain: string;
  priceMinor: number | null;
  renewalMinor: number | null;
  status: 'available' | 'taken' | 'unsupported' | 'invalid' | 'unknown';
  premium: boolean;
  needsDocuments: boolean;
}

interface Answer {
  configured?: boolean;
  label?: string;
  currency?: string;
  rows?: Row[];
  error?: string;
  code?: string;
  /** Vérification groupée tombée : seules les lignes retrouvées sont fiables. */
  partial?: boolean;
  /** Motif technique de l'indisponibilité, pour l'exploitant — jamais montré tel quel au client. */
  registry?: { bulk?: { error: string | null; status: number | null }; single?: { error: string | null; status: number | null } | null };
}

/**
 * Recherche de nom de domaine.
 *
 * C'est l'écran qui manquait : jusqu'ici il fallait ouvrir la fiche du produit « nom de
 * domaine » pour vérifier un nom. Ici on tape un nom, on voit toutes les extensions vendues,
 * leur disponibilité réelle chez le registre et leur prix, puis on met celle qu'on veut au
 * panier — avec le nom complet déjà rempli.
 */
export function DomainSearch({
  locale,
  productId,
  initialTerm = '',
}: {
  locale: Locale;
  productId: string | null;
  /** Reprise de `?name=` (barre de recherche de l'en-tête) : la recherche part toute seule. */
  initialTerm?: string;
}) {
  const store = useStore();
  const fr = locale === 'fr';
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  /* La grille de prix peut arriver pendant que le client tape : une recherche refusée pour
     « tarifs indisponibles » est retentée une fois automatiquement. */
  const retried = useRef(false);
  const [added, setAdded] = useState<string | null>(null);
  /* Vérification d'une seule extension, quand la vérification groupée est indisponible. */
  const [checking, setChecking] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const search = useCallback(
    async (raw: string) => {
      const label = raw.trim().toLowerCase();
      if (!label) return;
      setBusy(true);
      setError('');
      setAnswer(null);
      setAdded(null);
      try {
        const response = await fetch('/api/domains/availability', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ label }),
        });
        const data = (await response.json().catch(() => ({}))) as Answer;
        if (!response.ok) {
          if (data.code === 'rate_limited') {
            setError(fr ? 'Trop de recherches en peu de temps. Réessayez dans une minute.' : 'Too many searches in a short time. Try again in a minute.');
          } else {
            setError(fr ? 'Ce nom ne peut pas être recherché (2 à 63 caractères : lettres, chiffres et tirets).' : 'This name cannot be searched (2–63 characters: letters, digits and hyphens).');
          }
          return;
        }
        if (data.error === 'domain_product_missing') {
          setError(fr ? 'La vente de domaines n’est pas encore ouverte.' : 'Domain sales are not open yet.');
          return;
        }
        if (data.error === 'prices_unavailable') {
          if (!retried.current) {
            retried.current = true;
            setBusy(true);
            window.setTimeout(() => { void search(raw); }, 4000);
            return;
          }
          setError(fr
            ? 'Les tarifs de cette extension sont en cours de mise à jour. Réessayez dans un instant, ou écrivez-nous : nous vous répondons avec le prix exact.'
            : 'Prices for this extension are being updated. Try again in a moment, or contact us: we will answer with the exact price.');
          return;
        }
        setAnswer(data);
      } catch {
        setError(fr ? 'La recherche n’a pas abouti. Vérifiez votre connexion et réessayez.' : 'The search did not complete. Check your connection and try again.');
      } finally {
        setBusy(false);
      }
    },
    [fr],
  );

  /* `?name=` (barre de recherche de l'en-tête) : la recherche part une seule fois au montage. */
  const autoSearched = useRef(false);
  useEffect(() => {
    const start = initialTerm.trim();
    if (start && !autoSearched.current) {
      autoSearched.current = true;
      setTerm(start);
      void search(start);
      return;
    }
    inputRef.current?.focus();
  }, [initialTerm, search]);

  const add = useCallback(
    async (row: Row) => {
      setAdding(row.variantId);
      setError('');
      try {
        if (!productId) {
          setError(fr ? 'La commande n’est pas encore ouverte. Réessayez dans un instant.' : 'Ordering is not open yet. Try again in a moment.');
          return;
        }
        /* Une ligne = un domaine : quantité 1, variante = l'extension, valeur = le nom complet. */
        const result = await store.addToCart(productId, 1, row.variantId, row.domain);
        if (!result.ok) {
          setError(result.error || (fr ? 'Impossible d’ajouter ce domaine au panier.' : 'Could not add this domain to the cart.'));
          return;
        }
        setAdded(row.domain);
      } finally {
        setAdding(null);
      }
    },
    [fr, productId, store],
  );

  /* Un nom à la fois : le revendeur accepte cette vérification même quand le lot est refusé.
     C'est ce qui rend l'achat possible pendant un incident du service groupé. */
  const verifyRow = useCallback(
    async (row: Row) => {
      setChecking(row.domain);
      setError('');
      try {
        const response = await fetch('/api/domains/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domain: row.domain }),
        });
        const data = (await response.json().catch(() => ({}))) as { status?: string; premium?: boolean; needsDocuments?: boolean };
        if (!response.ok || !data.status || data.status === 'unknown') {
          setError(fr
            ? `${row.domain} n’a pas pu être vérifié pour l’instant. Réessayez dans un instant.`
            : `${row.domain} could not be checked right now. Try again in a moment.`);
          return;
        }
        setAnswer((prev) => prev
          ? {
              ...prev,
              rows: (prev.rows ?? []).map((entry) => entry.domain === row.domain
                ? {
                    ...entry,
                    status: data.status as Row['status'],
                    premium: data.premium === true,
                    needsDocuments: entry.needsDocuments || data.needsDocuments === true,
                  }
                : entry),
            }
          : prev);
      } catch {
        setError(fr ? 'La vérification n’a pas abouti. Vérifiez votre connexion et réessayez.' : 'The check did not complete. Check your connection and try again.');
      } finally {
        setChecking(null);
      }
    },
    [fr],
  );

  const currency = answer?.currency || store.baseCurrency;
  const rows = answer?.rows ?? [];

  return (
    <div className="domain-search">
      <form
        className="domain-search-form"
        onSubmit={(event) => {
          event.preventDefault();
          retried.current = false;
          void search(term);
        }}
        role="search"
      >
        <label htmlFor="domain-term" className="sr-only">
          {fr ? 'Nom de domaine recherché' : 'Domain name to search'}
        </label>
        <div className="domain-search-field">
          <Search size={18} aria-hidden="true" />
          <input
            id="domain-term"
            ref={inputRef}
            className="input"
            placeholder={fr ? 'monprojet' : 'myproject'}
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="text"
          />
        </div>
        <button className="btn btn-primary" type="submit" disabled={busy || term.trim().length < 2}>
          {busy ? <Loader2 size={16} className="spin" aria-hidden="true" /> : null}
          {fr ? 'Rechercher' : 'Search'}
        </button>
      </form>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>
          <TriangleAlert size={16} aria-hidden="true" />
          <div>{error}</div>
        </div>
      )}

      {!answer && !busy && !error && (
        <p className="domain-hint">
          {fr
            ? 'Entrez un nom sans son extension : nous interrogeons le registre pour toutes les extensions vendues.'
            : 'Enter a name without its extension: we ask the registry about every extension we sell.'}
        </p>
      )}

      {busy && (
        <p className="domain-hint" role="status" aria-live="polite">
          {fr ? 'Vérification en cours…' : 'Checking…'}
        </p>
      )}

      {answer && rows.length > 0 && (
        <div className="adm-table-wrap domain-results" style={{ boxShadow: 'none', marginTop: 18 }}>
          <table className="adm-table adm-table-compact" style={{ minWidth: 520 }}>
            <thead>
              <tr>
                <th>{fr ? 'Domaine' : 'Domain'}</th>
                <th>{fr ? 'Disponibilité' : 'Availability'}</th>
                <th className="cell-num">{fr ? 'Prix / an' : 'Price / year'}</th>
                <th aria-label={fr ? 'Choisir' : 'Choose'} />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const blocked = row.premium || row.status === 'taken' || row.status === 'invalid' || row.status === 'unsupported';
                /* Disponible mais sans prix : la ligne s'affiche, l'achat attend le tarif. */
                const available = row.status === 'available' && !row.premium;
                const buyable = available && row.priceMinor !== null;
                return (
                  <tr key={row.variantId}>
                    <td>
                      <span className="cell-main">{row.domain}</span>
                      {row.needsDocuments ? <span className="cell-sub">{fr ? 'un justificatif peut être demandé' : 'a document may be required'}</span> : null}
                    </td>
                    <td>
                      {available && <span className="domain-state domain-state-ok">{fr ? 'Disponible' : 'Available'}</span>}
                      {row.status === 'taken' && <span className="domain-state domain-state-no">{fr ? 'Déjà pris' : 'Taken'}</span>}
                      {row.premium && row.status !== 'taken' && <span className="domain-state domain-state-warn">{fr ? 'Premium, sur devis' : 'Premium, on quote'}</span>}
                      {row.status === 'unsupported' && <span className="domain-state domain-state-no">{fr ? 'Non vendue' : 'Not sold'}</span>}
                      {row.status === 'invalid' && <span className="domain-state domain-state-no">{fr ? 'Nom invalide' : 'Invalid name'}</span>}
                      {row.status === 'unknown' && <span className="domain-state">{fr ? 'À vérifier' : 'To check'}</span>}
                    </td>
                    <td className="cell-num">
                      {row.priceMinor === null ? '—' : store.formatPrice(row.priceMinor, currency)}
                      {row.renewalMinor ? (
                        <span className="cell-sub">{fr ? `renouv. ${store.formatPrice(row.renewalMinor, currency)}` : `renewal ${store.formatPrice(row.renewalMinor, currency)}`}</span>
                      ) : null}
                    </td>
                    <td className="cell-num">
                      {buyable ? (
                        added === row.domain ? (
                          <span className="domain-state domain-state-ok"><Check size={14} aria-hidden="true" /> {fr ? 'Ajouté' : 'Added'}</span>
                        ) : (
                          <button className="btn btn-primary btn-sm" type="button" disabled={adding === row.variantId} onClick={() => void add(row)}>
                            <ShoppingBag size={14} aria-hidden="true" />
                            {fr ? 'Acheter' : 'Buy'}
                          </button>
                        )
                      ) : row.status === 'unknown' ? (
                        <button
                          className="btn btn-secondary btn-sm"
                          type="button"
                          disabled={checking === row.domain}
                          onClick={() => void verifyRow(row)}
                        >
                          {checking === row.domain ? <Loader2 size={14} className="spin" aria-hidden="true" /> : null}
                          {checking === row.domain
                            ? (fr ? 'Vérification…' : 'Checking…')
                            : (fr ? 'Vérifier' : 'Check')}
                        </button>
                      ) : (
                        <span className="cell-sub">
                          {available
                            ? (fr ? 'Tarif en cours' : 'Price pending')
                            : blocked ? (fr ? 'Nous consulter' : 'Contact us') : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {added && (
        <div className="alert alert-success" role="status" style={{ marginTop: 16 }}>
          <Check size={16} aria-hidden="true" />
          <div>
            {fr ? `${added} est dans votre panier. ` : `${added} is in your cart. `}
            <Link href={`/${locale}/cart`}>{fr ? 'Voir le panier' : 'View cart'}</Link>
            {' · '}
            <Link href={`/${locale}/checkout`}>
              {fr ? 'Commander' : 'Checkout'} <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      {answer?.error === 'registry_unreachable' && (
        <div className="alert alert-warning" role="status" style={{ marginTop: 16 }}>
          <TriangleAlert size={16} aria-hidden="true" />
          <div>
            {fr
              ? 'La vérification en direct du registre est momentanément indisponible : nous préférons ne rien affirmer plutôt que de vous vendre un nom déjà pris. Vous pouvez revérifier une extension une par une avec le bouton « Vérifier », ou relancer la recherche dans un instant.'
              : 'The live registry check is momentarily unavailable: we would rather claim nothing than sell you a name that is already taken. You can check a single extension with the “Check” button, or run the search again in a moment.'}
            <button
              className="btn btn-secondary btn-sm"
              type="button"
              style={{ marginLeft: 10 }}
              disabled={busy}
              onClick={() => { retried.current = false; void search(term); }}
            >
              {busy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : null}
              {fr ? 'Relancer la recherche' : 'Search again'}
            </button>
          </div>
        </div>
      )}

      {answer && rows.length > 0 && answer.error !== 'registry_unreachable' && answer.partial && (
        <div className="alert alert-info" role="status" style={{ marginTop: 16 }}>
          <TriangleAlert size={16} aria-hidden="true" />
          <div>
            {fr
              ? 'Vérification partielle : le registre n’a répondu que pour une partie des extensions. Les autres sont marquées « À vérifier » — le bouton « Vérifier » les contrôle une par une.'
              : 'Partial check: the registry answered for only some extensions. The others are marked “To check” — the “Check” button verifies them one by one.'}
          </div>
        </div>
      )}

      {answer && rows.length > 0 && answer.configured === false && (
        <p className="domain-hint" style={{ marginTop: 12 }}>
          {fr
            ? 'Les prix sont affichés, mais la vérification en direct est momentanément indisponible : réessayez dans un instant.'
            : 'Prices are shown, but the live check is momentarily unavailable: try again in a moment.'}
        </p>
      )}
    </div>
  );
}

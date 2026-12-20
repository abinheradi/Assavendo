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
}

/**
 * Recherche de nom de domaine.
 *
 * C'est l'écran qui manquait : jusqu'ici il fallait ouvrir la fiche du produit « nom de
 * domaine » pour vérifier un nom. Ici on tape un nom, on voit toutes les extensions vendues,
 * leur disponibilité réelle chez le registre et leur prix, puis on met celle qu'on veut au
 * panier — avec le nom complet déjà rempli.
 */
export function DomainSearch({ locale, productId }: { locale: Locale; productId: string }) {
  const store = useStore();
  const fr = locale === 'fr';
  const [term, setTerm] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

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
          setError(fr
            ? 'Les tarifs des extensions sont en cours de chargement depuis le registrar. Réessayez dans un instant.'
            : 'Extension prices are being loaded from the registrar. Try again in a moment.');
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

  const add = useCallback(
    async (row: Row) => {
      setAdding(row.variantId);
      setError('');
      try {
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

  const currency = answer?.currency || store.baseCurrency;
  const rows = answer?.rows ?? [];

  return (
    <div className="domain-search">
      <form
        className="domain-search-form"
        onSubmit={(event) => {
          event.preventDefault();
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
          {fr ? 'Interrogation du registre… (le service peut mettre jusqu’à une minute à se réveiller)' : 'Asking the registry… (the service may take up to a minute to wake up)'}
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
                const available = row.status === 'available' && !row.premium;
                return (
                  <tr key={row.variantId}>
                    <td>
                      <span className="cell-main">{row.domain}</span>
                      {row.needsDocuments ? <span className="cell-sub">{fr ? 'pièces justificatives demandées par le registre' : 'registry asks for documents'}</span> : null}
                    </td>
                    <td>
                      {available && <span className="domain-state domain-state-ok">{fr ? 'Disponible' : 'Available'}</span>}
                      {row.status === 'taken' && <span className="domain-state domain-state-no">{fr ? 'Déjà pris' : 'Taken'}</span>}
                      {row.premium && row.status !== 'taken' && <span className="domain-state domain-state-warn">{fr ? 'Premium — sur devis' : 'Premium — on quote'}</span>}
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
                      {available ? (
                        added === row.domain ? (
                          <span className="domain-state domain-state-ok"><Check size={14} aria-hidden="true" /> {fr ? 'Ajouté' : 'Added'}</span>
                        ) : (
                          <button className="btn btn-primary btn-sm" type="button" disabled={adding === row.variantId} onClick={() => void add(row)}>
                            <ShoppingBag size={14} aria-hidden="true" />
                            {fr ? 'Acheter' : 'Buy'}
                          </button>
                        )
                      ) : (
                        <span className="cell-sub">{blocked ? (fr ? 'Nous consulter' : 'Contact us') : '—'}</span>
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

      {answer && rows.length > 0 && answer.configured === false && (
        <p className="domain-hint" style={{ marginTop: 12 }}>
          {fr
            ? 'Les prix sont affichés, mais la vérification en direct est momentanément indisponible.'
            : 'Prices are shown, but the live check is momentarily unavailable.'}
        </p>
      )}
    </div>
  );
}

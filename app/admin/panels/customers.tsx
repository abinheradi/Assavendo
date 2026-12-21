'use client';

import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { formatMoney } from '../../../lib/money';
import type { AdminLang } from '../i18n';
import type { CustomerRow } from '../types';
import { Chip, Empty, fmtDate } from '../ui';

export function CustomersPanel({
  lang,
  customers,
  baseCurrency,
  onOpenOrders,
}: {
  lang: AdminLang;
  customers: CustomerRow[];
  baseCurrency: string;
  onOpenOrders: () => void;
}) {
  const fr = lang === 'fr';
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<'all' | 'buyers' | 'registered'>('all');

  const counts = useMemo(() => ({
    all: customers.length,
    buyers: customers.filter((c) => c.orders_count > 0).length,
    registered: customers.filter((c) => c.role !== 'guest').length,
  }), [customers]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return customers.filter((c) => {
      if (scope === 'buyers' && c.orders_count === 0) return false;
      if (scope === 'registered' && c.role === 'guest') return false;
      if (!term) return true;
      return `${c.email || ''} ${c.full_name || ''}`.toLowerCase().includes(term);
    });
  }, [customers, q, scope]);

  const SEGMENTS: Array<{ id: 'all' | 'buyers' | 'registered'; label: string }> = [
    { id: 'all', label: fr ? 'Tous' : 'All' },
    { id: 'buyers', label: fr ? 'Acheteurs' : 'Buyers' },
    { id: 'registered', label: fr ? 'Inscrits' : 'Registered' },
  ];

  return (
    <>
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">{fr ? 'Répertoire clients' : 'Customer directory'}</div>
          <h1>{fr ? 'Clients' : 'Customers'}</h1>
          <p>{fr
            ? 'Profils enregistrés et acheteurs invités, avec nombre de commandes et revenus confirmés.'
            : 'Registered profiles and guest buyers, with order counts and confirmed revenue.'}</p>
        </div>
        <div className="adm-head-actions">
          <button type="button" className="adm-link-btn" onClick={onOpenOrders}>{fr ? 'Voir les commandes' : 'Go to orders'}</button>
        </div>
      </div>

      <div className="adm-toolbar">
        <div className="adm-segment" role="group" aria-label={fr ? 'Filtrer les clients' : 'Filter customers'}>
          {SEGMENTS.map((sg) => (
            <button key={sg.id} type="button" aria-pressed={scope === sg.id} onClick={() => setScope(sg.id)}>
              {sg.label} <span className="n">{counts[sg.id]}</span>
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-line-2)', background: 'var(--adm-panel)', borderRadius: 9, padding: '0 11px', height: 38, flex: '1 1 200px', maxWidth: 320 }}>
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">{fr ? 'Rechercher des clients' : 'Search customers'}</span>
          <input placeholder={fr ? 'Nom ou e-mail…' : 'Name or email…'} value={q} onChange={(e) => setQ(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 13.5 }} />
        </label>
        <span className="adm-count-label">{fr ? `${filtered.length} sur ${customers.length}` : `${filtered.length} of ${customers.length}`}</span>
      </div>

      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th>{fr ? 'Client' : 'Customer'}</th>
              <th>{fr ? 'Type' : 'Type'}</th>
              <th className="cell-num">{fr ? 'Commandes' : 'Orders'}</th>
              <th className="cell-num">{fr ? `Total payé (${baseCurrency})` : `Paid total (${baseCurrency})`}</th>
              <th>{fr ? 'Dernière commande' : 'Last order'}</th>
              <th>{fr ? 'Inscrit le' : 'Joined'}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c) => (
              <tr key={c.id}>
                <td>
                  <span className="cell-main">{c.full_name || c.email || (fr ? 'Inconnu' : 'Unknown')}</span>
                  <span className="cell-sub">{c.email || '—'}{c.preferred_locale ? ` · ${String(c.preferred_locale).toUpperCase()}` : ''}</span>
                </td>
                <td>
                  <Chip tone={c.role === 'guest' ? 'muted' : 'info'}>
                    {c.role === 'guest'
                      ? (fr ? 'Acheteur invité' : 'Guest buyer')
                      : c.role === 'admin'
                        ? (fr ? 'Administrateur' : 'Administrator')
                        : (fr ? 'Inscrit' : 'Registered')}
                  </Chip>
                </td>
                <td className="cell-num">{c.orders_count}</td>
                <td className="cell-num">{formatMoney(c.paid_total_minor || 0, baseCurrency)}</td>
                <td>{c.last_order_at ? fmtDate(c.last_order_at, lang, true) : '—'}</td>
                <td>{fmtDate(c.created_at, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <Empty
            icon={<Users size={20} />}
            title={customers.length
              ? (fr ? 'Aucun client ne correspond à ces filtres' : 'No customers match these filters')
              : (fr ? 'Aucun client pour l’instant' : 'No customers yet')}
            text={customers.length
              ? (fr ? 'Essayez un autre filtre ou effacez la recherche.' : 'Try a different filter or clear the search.')
              : (fr
                ? 'Les profils enregistrés et les acheteurs invités apparaîtront ici après la première commande.'
                : 'Registered profiles and guest buyers will appear here after the first order.')}
          />
        )}
      </div>
    </>
  );
}

'use client';

import { useMemo, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { formatMoney } from '../../../lib/money';
import type { CustomerRow } from '../types';
import { Chip, Empty, fmtDate } from '../ui';

export function CustomersPanel({
  customers,
  baseCurrency,
  onOpenOrders,
}: {
  customers: CustomerRow[];
  baseCurrency: string;
  onOpenOrders: () => void;
}) {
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

  return (
    <>
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">Customer directory</div>
          <h1>Customers</h1>
          <p>Registered profiles and guest buyers, with order counts and confirmed revenue.</p>
        </div>
        <div className="adm-head-actions">
          <button type="button" className="adm-link-btn" onClick={onOpenOrders}>Go to orders</button>
        </div>
      </div>

      <div className="adm-toolbar">
        <div className="adm-segment" role="group" aria-label="Filter customers">
          <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All <span className="n">{counts.all}</span></button>
          <button type="button" aria-pressed={scope === 'buyers'} onClick={() => setScope('buyers')}>Buyers <span className="n">{counts.buyers}</span></button>
          <button type="button" aria-pressed={scope === 'registered'} onClick={() => setScope('registered')}>Registered <span className="n">{counts.registered}</span></button>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-line-2)', background: '#fff', borderRadius: 9, padding: '0 11px', height: 38, flex: '1 1 200px', maxWidth: 320 }}>
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Search customers</span>
          <input placeholder="Name or email…" value={q} onChange={(e) => setQ(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 13.5 }} />
        </label>
        <span className="adm-count-label">{filtered.length} of {customers.length}</span>
      </div>

      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr><th>Customer</th><th>Type</th><th className="cell-num">Orders</th><th className="cell-num">Paid total ({baseCurrency})</th><th>Last order</th><th>Joined</th></tr>
          </thead>
          <tbody>
            {filtered.map((c) => (
              <tr key={c.id}>
                <td>
                  <span className="cell-main">{c.full_name || c.email || 'Unknown'}</span>
                  <span className="cell-sub">{c.email || '—'}{c.preferred_locale ? ` · ${String(c.preferred_locale).toUpperCase()}` : ''}</span>
                </td>
                <td><Chip tone={c.role === 'guest' ? 'muted' : 'info'}>{c.role === 'guest' ? 'Guest buyer' : c.role === 'admin' ? 'Administrator' : 'Registered'}</Chip></td>
                <td className="cell-num">{c.orders_count}</td>
                <td className="cell-num">{formatMoney(c.paid_total_minor || 0, baseCurrency)}</td>
                <td>{c.last_order_at ? fmtDate(c.last_order_at, 'en', true) : '—'}</td>
                <td>{fmtDate(c.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <Empty
            icon={<Users size={20} />}
            title={customers.length ? 'No customers match these filters' : 'No customers yet'}
            text={customers.length ? 'Try a different filter or clear the search.' : 'Registered profiles and guest buyers will appear here after the first order.'}
          />
        )}
      </div>
    </>
  );
}

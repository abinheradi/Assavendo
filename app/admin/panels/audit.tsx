'use client';

import { History } from 'lucide-react';
import type { AuditRow } from '../types';
import { Btn, Chip, Empty, Modal, fmtDate } from '../ui';

export function AuditPanel({ rows, onClose }: { rows: AuditRow[]; onClose: () => void }) {
  return (
    <Modal
      eyebrow="Security"
      title="Audit log"
      desc="Recent changes recorded automatically on sensitive tables."
      onClose={onClose}
      size="md"
      footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}
    >
      {rows.length ? (
        <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
          <table className="adm-table adm-table-compact" style={{ minWidth: 520 }}>
            <thead><tr><th>When</th><th>Action</th><th>Target</th><th>Actor</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{fmtDate(r.created_at, 'en', true)}</td>
                  <td><Chip tone="info">{String(r.action || '').replaceAll('_', ' ')}</Chip></td>
                  <td><span className="cell-main">{String(r.target_type || '—')}</span><span className="cell-sub"><code style={{ fontSize: 11 }}>{(r.target_id || '').slice(0, 12)}</code></span></td>
                  <td><code style={{ fontSize: 11 }}>{(r.actor_id || 'system').slice(0, 8)}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<History size={20} />} title="No audit entries" text="Sensitive changes will be recorded here automatically." />
      )}
    </Modal>
  );
}

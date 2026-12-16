'use client';

import { History } from 'lucide-react';
import type { AdminLang } from '../i18n';
import type { AuditRow } from '../types';
import { Btn, Chip, Empty, Modal, fmtDate } from '../ui';

export function AuditPanel({ lang, rows, onClose }: { lang: AdminLang; rows: AuditRow[]; onClose: () => void }) {
  const fr = lang === 'fr';
  return (
    <Modal
      eyebrow={fr ? 'Sécurité' : 'Security'}
      title={fr ? 'Journal d’audit' : 'Audit log'}
      desc={fr
        ? 'Modifications récentes enregistrées automatiquement sur les tables sensibles.'
        : 'Recent changes recorded automatically on sensitive tables.'}
      onClose={onClose}
      size="md"
      footer={<Btn variant="secondary" onClick={onClose}>{fr ? 'Fermer' : 'Close'}</Btn>}
    >
      {rows.length ? (
        <div className="adm-table-wrap" style={{ boxShadow: 'none' }}>
          <table className="adm-table adm-table-compact" style={{ minWidth: 520 }}>
            <thead><tr><th>{fr ? 'Quand' : 'When'}</th><th>{fr ? 'Action' : 'Action'}</th><th>{fr ? 'Cible' : 'Target'}</th><th>{fr ? 'Auteur' : 'Actor'}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{fmtDate(r.created_at, lang, true)}</td>
                  <td><Chip tone="info">{String(r.action || '').replaceAll('_', ' ')}</Chip></td>
                  <td><span className="cell-main">{String(r.target_type || '—')}</span><span className="cell-sub"><code style={{ fontSize: 11 }}>{(r.target_id || '').slice(0, 12)}</code></span></td>
                  <td><code style={{ fontSize: 11 }}>{(r.actor_id || 'system').slice(0, 8)}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty icon={<History size={20} />} title={fr ? 'Aucune entrée d’audit' : 'No audit entries'} text={fr ? 'Les modifications sensibles seront enregistrées ici automatiquement.' : 'Sensitive changes will be recorded here automatically.'} />
      )}
    </Modal>
  );
}

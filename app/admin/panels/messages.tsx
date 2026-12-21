'use client';

import { useMemo, useState } from 'react';
import { Inbox, Mail, Reply, Search, Trash2 } from 'lucide-react';
import type { AdminLang } from '../i18n';
import { Btn, Chip, Empty, Modal, fmtDate } from '../ui';
import { MESSAGE_STATUSES, statusChipClass, titleCase, type MessageRow } from '../types';

/* [English, French] labels for the message status chips and segments. */
const STATUS_LABELS: Record<string, [string, string]> = {
  new: ['New', 'Nouveau'],
  read: ['Read', 'Lu'],
  answered: ['Answered', 'Répondu'],
  archived: ['Archived', 'Archivé'],
};

function statusLabel(s: string, lang: AdminLang): string {
  const pair = STATUS_LABELS[s];
  return pair ? (lang === 'fr' ? pair[1] : pair[0]) : titleCase(s);
}

export function MessagesPanel({
  lang,
  requests,
  onUpdate,
  onDelete,
}: {
  lang: AdminLang;
  requests: MessageRow[];
  onUpdate: (id: string, patch: { status?: string; adminNote?: string }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const fr = lang === 'fr';
  const [status, setStatus] = useState<string>('all');
  const [q, setQ] = useState('');
  const [view, setView] = useState<MessageRow | null>(null);
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const counts = useMemo(() => {
    const base: Record<string, number> = { all: requests.length, new: 0, read: 0, answered: 0, archived: 0 };
    for (const r of requests) base[r.status] = (base[r.status] || 0) + 1;
    return base;
  }, [requests]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return requests.filter((r) => {
      if (status !== 'all' && r.status !== status) return false;
      if (!term) return true;
      return `${r.name} ${r.email} ${r.phone || ''} ${r.problem_title || ''} ${r.problem_slug || ''} ${r.message} ${r.test_tool || ''}`.toLowerCase().includes(term);
    });
  }, [requests, status, q]);

  function openMessage(r: MessageRow) {
    setView(r);
    setNote(r.admin_note || '');
    if (r.status === 'new') void onUpdate(r.id, { status: 'read' });
  }

  async function saveNote() {
    if (!view) return;
    setSavingNote(true);
    await onUpdate(view.id, { adminNote: note });
    setSavingNote(false);
  }

  async function changeStatus(next: string) {
    if (!view) return;
    await onUpdate(view.id, { status: next });
    setView({ ...view, status: next });
  }

  return (
    <>
      <div className="adm-head">
        <div>
          <div className="adm-eyebrow">{fr ? 'Demandes de contact diagnostic' : 'Diagnostic contact requests'}</div>
          <h1>{fr ? 'Messages' : 'Messages'}</h1>
          <p>{fr
            ? 'Demandes envoyées depuis les pages de problèmes, les résultats de tests et la page de contact. Chacune porte le problème ou l’outil qui l’a déclenchée.'
            : 'Requests sent from the problem pages, the test results and the contact page. Each one carries the problem or the tool that triggered it.'}</p>
        </div>
      </div>

      <div className="adm-toolbar">
        <div className="adm-segment" role="group" aria-label={fr ? 'Filtrer les messages par statut' : 'Filter messages by status'}>
          {['all', ...MESSAGE_STATUSES].map((s) => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
              {s === 'all' ? (fr ? 'Tous' : 'All') : statusLabel(s, lang)} <span className="n">{counts[s] || 0}</span>
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--adm-line-2)', background: 'var(--adm-panel)', borderRadius: 9, padding: '0 11px', height: 38, flex: '1 1 200px', maxWidth: 320 }}>
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">{fr ? 'Rechercher des messages' : 'Search messages'}</span>
          <input placeholder={fr ? 'Nom, e-mail, sujet…' : 'Name, email, topic…'} value={q} onChange={(e) => setQ(e.target.value)} style={{ border: 0, outline: 'none', background: 'transparent', width: '100%', fontSize: 13.5 }} />
        </label>
        <span className="adm-count-label">{fr ? `${filtered.length} sur ${requests.length}` : `${filtered.length} of ${requests.length}`}</span>
      </div>

      <div className="adm-card">
        {filtered.length ? (
          <div className="adm-message-list">
            {filtered.map((r) => (
              <button key={r.id} type="button" className={`adm-message-item${view?.id === r.id ? ' selected' : ''}`} onClick={() => openMessage(r)}>
                <div className="adm-message-item-top">
                  <b>{r.name}</b>
                  <span>{r.email}</span>
                  <Chip tone={statusChipClass(r.status) as any}>{statusLabel(r.status, lang)}</Chip>
                  <span style={{ marginLeft: 'auto' }}>{fmtDate(r.created_at, lang, true)}</span>
                </div>
                <p>{r.problem_title || r.message}</p>
              </button>
            ))}
          </div>
        ) : (
          <Empty
            icon={<Inbox size={20} />}
            title={requests.length
              ? (fr ? 'Aucun message ne correspond à ces filtres' : 'No messages match these filters')
              : (fr ? 'Aucune demande de contact pour l’instant' : 'No contact requests yet')}
            text={requests.length
              ? (fr ? 'Essayez un autre statut ou effacez la recherche.' : 'Try another status or clear the search.')
              : (fr
                ? 'Les demandes envoyées depuis les pages de problèmes, les résultats de tests et la page de contact apparaîtront ici.'
                : 'Requests sent from the diagnostic problems, the test results and the contact page will appear here.')}
          />
        )}
      </div>

      {view && (
        <Modal
          eyebrow={`${view.locale?.toUpperCase() || 'EN'} · ${view.source || 'contact'}`}
          title={`${view.name} · ${view.email}`}
          desc={fr
            ? `Reçu le ${fmtDate(view.created_at, lang, true)}`
            : `Received ${fmtDate(view.created_at, lang, true)}`}
          onClose={() => setView(null)}
          size="md"
          footer={
            <>
              <div className="left">
                <Btn variant="ghost" size="sm" icon={<Trash2 size={14} aria-hidden="true" />} onClick={() => { void onDelete(view.id); setView(null); }}>{fr ? 'Supprimer' : 'Delete'}</Btn>
              </div>
              <Btn variant="secondary" onClick={() => setView(null)}>{fr ? 'Fermer' : 'Close'}</Btn>
              <a className="btn btn-primary" href={`mailto:${view.email}?subject=${encodeURIComponent('Re: your Assavendo request')}`}>
                <Reply size={15} aria-hidden="true" /> {fr ? 'Répondre par e-mail' : 'Reply by email'}
              </a>
            </>
          }
        >
          <div className="adm-kv-list" style={{ marginBottom: 10 }}>
            {view.phone && <span><b>{fr ? 'Téléphone' : 'Phone'}</b>{view.phone}</span>}
            {view.website && <span><b>{fr ? 'Site web' : 'Website'}</b>{view.website}</span>}
            {view.problem_slug && <span><b>{fr ? 'Problème' : 'Problem'}</b>{view.problem_slug}</span>}
            {view.problem_title && <span><b>{fr ? 'Sujet' : 'Topic'}</b>{view.problem_title}</span>}
            {view.test_tool && <span><b>{fr ? 'Test' : 'Test'}</b>{view.test_tool}{view.test_target ? ` · ${view.test_target}` : ''}</span>}
          </div>
          <div className="adm-message-body">{view.message}</div>
          <div className="adm-form-grid">
            <div className="field">
              <label htmlFor="msg-status">{fr ? 'Statut' : 'Status'}</label>
              <select id="msg-status" className="select" value={view.status} onChange={(e) => void changeStatus(e.target.value)}>
                {MESSAGE_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, lang)}</option>)}
              </select>
            </div>
            <div className="field" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="msg-note">{fr ? 'Note interne' : 'Internal note'} <span style={{ fontWeight: 400, color: 'var(--adm-ink-3)' }}>{fr ? '(invisible pour le visiteur)' : '(not visible to the visitor)'}</span></label>
              <textarea id="msg-note" className="textarea" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== (view.admin_note || '')) void saveNote(); }} />
              <span className="hint">{savingNote
                ? (fr ? 'Enregistrement de la note…' : 'Saving note…')
                : (fr ? 'Enregistré automatiquement quand vous quittez le champ.' : 'Saved automatically when you leave the field.')}</span>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

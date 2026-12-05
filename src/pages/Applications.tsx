import { useState } from 'react';
import { Loading, check, fmtDate, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Row {
  id: string; user_id: string; kind: 'partner' | 'merchant'; status: 'pending' | 'needs_info' | 'accepted' | 'rejected';
  phone: string; city: string; business_name: string | null; message: string; reviewer_note: string | null;
  created_at: string; reviewed_at: string | null; email: string | null; display_name: string | null;
}
const KIND = { partner: 'Partenaire', merchant: 'Commerçant' } as const;
const STATUS = { pending: 'En attente', needs_info: 'Précisions demandées', accepted: 'Acceptée', rejected: 'Refusée' } as const;
const waLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '')}`;

/** Candidatures partenaire et commerçant : accepter ouvre l'espace, refuser ou demander des précisions exige un message pour le candidat. */
export function Applications() {
  const { sb } = useApp();
  const { run, busy } = useRun();
  const [scope, setScope] = useState<'open' | 'done'>('open');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const list = useLoad(async () => (must(await sb.rpc('admin_applications', { p_scope: scope })) as Row[] | null) ?? [], [scope]);

  const decide = (a: Row, status: 'accepted' | 'rejected' | 'needs_info') => run(async () => {
    check(await sb.rpc('review_application', { p_id: a.id, p_status: status, p_note: notes[a.id] ?? '' }));
    setNotes((n) => { const c = { ...n }; delete c[a.id]; return c; });
    list.reload();
  }, status === 'accepted' ? 'Candidature acceptée : l’espace est ouvert' : status === 'rejected' ? 'Candidature refusée' : 'Précisions demandées');

  return (
    <div className="content">
      <h1>Candidatures</h1>
      <div className="row">
        <button className={scope === 'open' ? 'primary' : ''} onClick={() => setScope('open')}>À traiter</button>
        <button className={scope === 'done' ? 'primary' : ''} onClick={() => setScope('done')}>Traitées</button>
      </div>
      <Loading s={list} />
      {!list.loading && (list.data ?? []).length === 0 && <p className="muted">{scope === 'open' ? 'Aucune candidature à traiter.' : 'Aucune candidature traitée.'}</p>}
      {(list.data ?? []).map((a) => (
        <div className="card" key={a.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b>{KIND[a.kind]}{a.business_name ? ` · ${a.business_name}` : ''}</b>
            <span className="badge">{STATUS[a.status]}</span>
          </div>
          <p className="muted">{a.display_name ?? 'Sans pseudo'} · {a.email ?? 'e-mail inconnu'} · {a.city} · {fmtDate(a.created_at)}</p>
          <p>Téléphone : <a href={`tel:${a.phone}`}>{a.phone}</a> · <a href={waLink(a.phone)} target="_blank" rel="noreferrer">WhatsApp</a></p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{a.message}</p>
          {scope === 'open' ? (
            <>
              <textarea value={notes[a.id] ?? ''} maxLength={500} placeholder="Message pour le candidat (obligatoire pour refuser ou demander des précisions)" onChange={(e) => setNotes((n) => ({ ...n, [a.id]: e.target.value }))} />
              <div className="row">
                <button className="primary" disabled={busy} onClick={() => void decide(a, 'accepted')}>Accepter</button>
                <button disabled={busy || !(notes[a.id] ?? '').trim()} onClick={() => void decide(a, 'needs_info')}>Demander des précisions</button>
                <button className="danger" disabled={busy || !(notes[a.id] ?? '').trim()} onClick={() => void decide(a, 'rejected')}>Refuser</button>
              </div>
            </>
          ) : (
            a.reviewer_note && <p className="muted">Message envoyé : {a.reviewer_note}</p>
          )}
        </div>
      ))}
    </div>
  );
}

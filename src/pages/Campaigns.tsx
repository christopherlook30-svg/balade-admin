import { useState } from 'react';
import { Loading, check, fmtDate, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Row {
  id: string; pack_label: string; title: string; body: string | null; cta_label: string | null; link_url: string | null; status: string; payment_status: string;
  payment_ref: string | null; ref_code: string; starts_on: string; days: number; price: number; currency: string; banner: boolean; popups_per_day: number;
  sponsored_list: boolean; map_pin: boolean; place_name: string | null; reviewer_note: string | null; created_at: string; email: string | null; business_name: string | null; phone: string | null;
}
const STATUS: Record<string, string> = { pending: 'À valider', approved: 'Validée, en attente de paiement', live: 'En ligne', ended: 'Terminée', rejected: 'Refusée', cancelled: 'Annulée' };
const contents = (c: Row) => [c.banner && 'bannière', c.popups_per_day > 0 && `jusqu’à ${c.popups_per_day} pop-up(s)/jour`, c.sponsored_list && 'lieu en avant (liste)', c.map_pin && 'repère carte'].filter(Boolean).join(' · ');
const addDays = (iso: string, n: number) => { const d = new Date(iso); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

/** Campagnes des commerçants : valider ou refuser, enregistrer le paiement (la campagne passe alors en ligne), arrêter. */
export function Campaigns() {
  const { sb } = useApp();
  const { run, busy } = useRun();
  const [scope, setScope] = useState<'open' | 'live' | 'done'>('open');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [refs, setRefs] = useState<Record<string, string>>({});
  const list = useLoad(async () => (must(await sb.rpc('admin_campaigns', { p_scope: scope })) as Row[] | null) ?? [], [scope]);

  const review = (c: Row, d: 'approved' | 'rejected') => run(async () => { check(await sb.rpc('review_campaign', { p_id: c.id, p_decision: d, p_note: notes[c.id] ?? '' })); list.reload(); }, d === 'approved' ? 'Campagne validée : le commerçant peut payer' : 'Campagne refusée');
  const paid = (c: Row) => run(async () => { check(await sb.rpc('mark_campaign_paid', { p_id: c.id, p_ref: refs[c.id] ?? '' })); list.reload(); }, 'Paiement enregistré : la campagne est en ligne');
  const stop = (c: Row) => run(async () => { check(await sb.rpc('end_campaign', { p_id: c.id })); list.reload(); }, 'Campagne arrêtée');

  return (
    <div className="content">
      <h1>Campagnes</h1>
      <div className="row">
        <button className={scope === 'open' ? 'primary' : ''} onClick={() => setScope('open')}>À traiter</button>
        <button className={scope === 'live' ? 'primary' : ''} onClick={() => setScope('live')}>En ligne</button>
        <button className={scope === 'done' ? 'primary' : ''} onClick={() => setScope('done')}>Terminées</button>
      </div>
      <Loading s={list} />
      {!list.loading && (list.data ?? []).length === 0 && <p className="muted">Aucune campagne ici.</p>}
      {(list.data ?? []).map((c) => (
        <div className="card" key={c.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}><b>{c.title}</b><span className="badge">{STATUS[c.status] ?? c.status}</span></div>
          <p className="muted">{c.business_name ?? 'Commerçant'} · {c.email ?? '—'} · {fmtDate(c.created_at)}{c.phone && <> · <a href={`tel:${c.phone}`}>{c.phone}</a> · <a href={`https://wa.me/${c.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a></>}</p>
          <p><b>{c.pack_label}</b> · {c.days} j · {c.price} {c.currency} · du {c.starts_on} au {addDays(c.starts_on, c.days)} · référence <b>{c.ref_code}</b></p>
          <p className="muted">{contents(c)}{c.place_name ? ` · lieu : ${c.place_name}` : ''}</p>
          {c.body && <p>{c.body}</p>}
          <p className="muted">Bouton : {c.cta_label ?? '—'} → {c.link_url ?? '—'}</p>
          {c.status === 'pending' && (
            <>
              <textarea value={notes[c.id] ?? ''} maxLength={500} placeholder="Motif (obligatoire pour refuser)" onChange={(e) => setNotes((n) => ({ ...n, [c.id]: e.target.value }))} />
              <div className="row">
                <button className="primary" disabled={busy} onClick={() => void review(c, 'approved')}>Valider</button>
                <button className="danger" disabled={busy || !(notes[c.id] ?? '').trim()} onClick={() => void review(c, 'rejected')}>Refuser</button>
              </div>
            </>
          )}
          {c.status === 'approved' && (
            <div className="row">
              <input value={refs[c.id] ?? ''} placeholder="Référence du paiement (Mobile Money)" maxLength={60} onChange={(e) => setRefs((r) => ({ ...r, [c.id]: e.target.value }))} />
              <button className="primary" disabled={busy || (refs[c.id] ?? '').trim().length < 2} onClick={() => void paid(c)}>Paiement reçu : mettre en ligne</button>
            </div>
          )}
          {c.status === 'live' && <button className="danger" disabled={busy} onClick={() => void stop(c)}>Arrêter la campagne</button>}
          {c.payment_ref && <p className="muted">Paiement : {c.payment_ref}</p>}
          {c.reviewer_note && <p className="muted">Message : {c.reviewer_note}</p>}
        </div>
      ))}
    </div>
  );
}

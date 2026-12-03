import { useState } from 'react';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Pack { id: string; kind: string; label: string; days: number; price: number; currency: string; active: boolean; sort: number }
interface Req { id: string; business_name: string; activity: string | null; city: string | null; phone: string; message: string | null; package_id: string | null; status: string; admin_note: string | null; created_at: string }
const KINDS: Record<string, string> = { place: 'Lieu mis en avant', banner: 'Bannière', popup: 'Pop-up', verified: 'Fiche vérifiée' };
const STATUS: Record<string, string> = { new: 'Nouvelle', contacted: 'Contactée', quoted: 'Devis envoyé', paid: 'Payée', live: 'En ligne', refused: 'Refusée', done: 'Terminée' };
const price = (n: number) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
const waUrl = (phone: string) => { const d = phone.replace(/\D/g, ''); return d.length < 8 ? null : `https://wa.me/${d.startsWith('242') ? d : `242${d}`}`; };

export function Promotion() {
  const { sb } = useApp();
  const packs = useLoad(async () => (must(await sb.from('promo_packages').select('id,kind,label,days,price,currency,active,sort').order('sort')) as Pack[] | null) ?? [], []);
  const [filter, setFilter] = useState('open');
  const reqs = useLoad(async () => (must(await sb.from('promo_requests').select('id,business_name,activity,city,phone,message,package_id,status,admin_note,created_at').order('created_at', { ascending: false }).limit(200)) as Req[] | null) ?? [], []);
  const { run } = useRun();
  const [f, setF] = useState({ id: '', kind: 'place', label: '', days: '7', price: '' });
  const packRows = packs.data ?? [];
  const label = (id: string | null) => { const p = packRows.find((x) => x.id === id); return p ? `${p.label} · ${p.days} j · ${price(p.price)}` : '—'; };
  const shown = (reqs.data ?? []).filter((r) => (filter === 'all' ? true : filter === 'open' ? !['refused', 'done'].includes(r.status) : r.status === filter));

  const addPack = () => run(async () => {
    const days = Number(f.days), amount = Number(f.price);
    if (!/^[a-z0-9_]{3,30}$/.test(f.id)) throw new Error('Identifiant : 3 à 30 lettres minuscules, chiffres ou _ (ex. place_14).');
    if (f.label.trim().length < 2 || !Number.isInteger(days) || days < 1 || !Number.isInteger(amount) || amount < 0) throw new Error('Nom, durée (jours) et prix (FCFA) à compléter.');
    check(await sb.from('promo_packages').insert({ id: f.id, kind: f.kind, label: f.label.trim(), days, price: amount, sort: Math.max(0, ...packRows.map((p) => p.sort)) + 1 }));
    setF({ id: '', kind: 'place', label: '', days: '7', price: '' }); packs.reload();
  }, 'Offre ajoutée');
  const setPrice = (p: Pack) => {
    const v = window.prompt(`Nouveau prix de « ${p.label} · ${p.days} j » (FCFA)`, String(p.price));
    if (v === null) return;
    const n = Number(v.replace(/\s/g, ''));
    void run(async () => { if (!Number.isInteger(n) || n < 0) throw new Error('Prix invalide.'); check(await sb.from('promo_packages').update({ price: n }).eq('id', p.id)); packs.reload(); }, 'Prix modifié');
  };
  const toggle = (p: Pack) => run(async () => { check(await sb.from('promo_packages').update({ active: !p.active }).eq('id', p.id)); packs.reload(); }, p.active ? 'Offre masquée' : 'Offre affichée');
  const setStatus = (r: Req, status: string) => run(async () => { check(await sb.from('promo_requests').update({ status }).eq('id', r.id)); reqs.reload(); }, 'Statut mis à jour');
  const note = (r: Req) => { const v = window.prompt('Note interne', r.admin_note ?? ''); if (v !== null) void run(async () => { check(await sb.from('promo_requests').update({ admin_note: v.trim() || null }).eq('id', r.id)); reqs.reload(); }, 'Note enregistrée'); };

  return (
    <>
      <h1>Promotion</h1>
      <h2>Demandes</h2>
      <div className="row"><select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="open">À suivre</option><option value="all">Toutes</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select><button onClick={() => reqs.reload()}>Actualiser</button></div>
      <Loading s={reqs} />
      <div className="card">
        {shown.length === 0 && !reqs.loading && <p className="muted">Aucune demande.</p>}
        {shown.map((r) => {
          const wa = waUrl(r.phone);
          return (
            <div className="item" key={r.id}>
              <div style={{ minWidth: 0 }}>
                <div><b>{r.business_name}</b> <span className="muted">· {[r.activity, r.city].filter(Boolean).join(' · ') || '—'}</span></div>
                <div className="muted">{label(r.package_id)} · {new Date(r.created_at).toLocaleDateString('fr-FR')}</div>
                <div><a href={`tel:${r.phone}`}>{r.phone}</a>{wa && <> · <a href={wa} target="_blank" rel="noreferrer">WhatsApp</a></>}</div>
                {r.message && <div className="muted" style={{ wordBreak: 'break-word' }}>« {r.message} »</div>}
                {r.admin_note && <div className="muted">Note : {r.admin_note}</div>}
              </div>
              <div className="row" style={{ flex: '0 0 auto' }}>
                <select value={r.status} onChange={(e) => void setStatus(r, e.target.value)} aria-label="Statut">{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                <button onClick={() => note(r)}>Note</button>
              </div>
            </div>
          );
        })}
      </div>
      <h2>Offres</h2>
      <div className="card row">
        <Field label="Identifiant"><input value={f.id} onChange={(e) => setF({ ...f, id: e.target.value.toLowerCase() })} placeholder="place_14" /></Field>
        <Field label="Type"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Nom"><input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        <Field label="Jours"><input inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></Field>
        <Field label="Prix (FCFA)"><input inputMode="numeric" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <button className="primary" onClick={() => void addPack()}>Ajouter</button>
      </div>
      <Loading s={packs} />
      <div className="card">
        {packRows.map((p) => (
          <div className="item" key={p.id} style={{ opacity: p.active ? 1 : 0.55 }}>
            <div><b>{p.label}</b> <span className="muted">· {p.days} j · {price(p.price)} · {KINDS[p.kind] ?? p.kind}</span> {!p.active && <span className="badge">Masquée</span>}</div>
            <div className="row" style={{ flex: '0 0 auto' }}><button onClick={() => setPrice(p)}>Prix</button><button onClick={() => void toggle(p)}>{p.active ? 'Masquer' : 'Afficher'}</button></div>
          </div>
        ))}
      </div>
      <p className="muted">Les offres actives apparaissent dans l'écran « Promouvoir mon activité » de l'app. Aucun paiement n'est pris dans l'app : vous rappelez le demandeur, puis changez le statut.</p>
    </>
  );
}

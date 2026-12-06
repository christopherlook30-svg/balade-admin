import { useState } from 'react';
import { Loading, check, fmtDate, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Req { id: string; kind: 'correction' | 'category'; place_name: string | null; message: string; status: string; admin_note: string | null; created_at: string; email: string | null; display_name: string | null }
interface ToReview { id: string; name: string; city: string; proposer_name: string | null; created_at: string }

/** Demandes des partenaires et commerçants (corrections, catégories) et lieux publiés directement par des partenaires de confiance, à relire. */
export function Requests() {
  const { sb } = useApp();
  const { run, busy } = useRun();
  const [scope, setScope] = useState<'open' | 'done'>('open');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const reqs = useLoad(async () => (must(await sb.rpc('admin_place_requests', { p_scope: scope })) as Req[] | null) ?? [], [scope]);
  const toReview = useLoad(async () => (must(await sb.rpc('admin_places_to_review')) as ToReview[] | null) ?? [], []);
  const setting = useLoad(async () => Number((must(await sb.from('app_settings').select('value').eq('key', 'partner_auto_publish_after').maybeSingle()) as { value: unknown } | null)?.value ?? 10), []);
  const [need, setNeed] = useState<string | null>(null);

  const handle = (r: Req, st: 'done' | 'dismissed') => run(async () => { check(await sb.rpc('handle_place_request', { p_id: r.id, p_status: st, p_note: notes[r.id] ?? '' })); reqs.reload(); }, st === 'done' ? 'Demande traitée' : 'Demande classée');
  const keep = (p: ToReview, k: boolean) => run(async () => { check(await sb.rpc('review_partner_place', { p_id: p.id, p_keep: k })); toReview.reload(); }, k ? 'Lieu validé' : 'Lieu remis en modération');
  const saveNeed = () => run(async () => { check(await sb.from('app_settings').upsert({ key: 'partner_auto_publish_after', value: Number(need) })); setNeed(null); setting.reload(); }, 'Seuil enregistré');

  return (
    <div className="content">
      <h1>Demandes des partenaires</h1>
      <h2>Lieux publiés directement, à relire</h2>
      <p className="muted">Un partenaire dont {String(setting.data ?? 10)} lieux ont déjà été acceptés voit ses nouveaux lieux publiés tout de suite. Relisez-les ici : « Garder » les valide, « Remettre en modération » les retire de l’application.</p>
      <div className="row">
        <input type="number" min={0} style={{ width: 120 }} value={need ?? String(setting.data ?? 10)} onChange={(e) => setNeed(e.target.value)} aria-label="Nombre de lieux acceptés avant la publication directe" />
        <button disabled={need === null} onClick={() => void saveNeed()}>Enregistrer le seuil (0 = jamais de publication directe)</button>
      </div>
      <Loading s={toReview} />
      {(toReview.data ?? []).map((p) => (
        <div className="item" key={p.id}>
          <div style={{ flex: 1 }}><b>{p.name}</b> <span className="muted">· {p.city} · par {p.proposer_name ?? 'partenaire'} · {fmtDate(p.created_at)}</span></div>
          <div className="row" style={{ flex: '0 0 auto' }}><button className="primary" disabled={busy} onClick={() => void keep(p, true)}>Garder</button><button disabled={busy} onClick={() => void keep(p, false)}>Remettre en modération</button></div>
        </div>
      ))}
      {!toReview.loading && (toReview.data ?? []).length === 0 && <p className="muted">Aucun lieu à relire.</p>}

      <h2>Corrections et catégories</h2>
      <div className="row"><button className={scope === 'open' ? 'primary' : ''} onClick={() => setScope('open')}>À traiter</button><button className={scope === 'done' ? 'primary' : ''} onClick={() => setScope('done')}>Traitées</button></div>
      <Loading s={reqs} />
      {!reqs.loading && (reqs.data ?? []).length === 0 && <p className="muted">Aucune demande ici.</p>}
      {(reqs.data ?? []).map((r) => (
        <div className="card" key={r.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}><b>{r.kind === 'correction' ? `Correction · ${r.place_name ?? 'lieu'}` : 'Suggestion de catégorie'}</b><span className="badge">{r.status === 'open' ? 'À traiter' : r.status === 'done' ? 'Traitée' : 'Non retenue'}</span></div>
          <p className="muted">{r.display_name ?? 'Sans pseudo'} · {r.email ?? '—'} · {fmtDate(r.created_at)}</p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{r.message}</p>
          {r.status === 'open' ? (
            <>
              <textarea value={notes[r.id] ?? ''} maxLength={500} placeholder="Réponse au demandeur (facultatif)" onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))} />
              <div className="row"><button className="primary" disabled={busy} onClick={() => void handle(r, 'done')}>Marquer comme traitée</button><button disabled={busy} onClick={() => void handle(r, 'dismissed')}>Non retenue</button></div>
            </>
          ) : r.admin_note && <p className="muted">Réponse : {r.admin_note}</p>}
        </div>
      ))}
    </div>
  );
}

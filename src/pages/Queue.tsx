import { Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

interface P { id: string; name: string; neighborhood: string | null; city: string }
interface R { id: string; reason: string; places: { name: string } | null }
interface S { id: string; proposed_name: string | null; network: string | null }
interface M { id: string; kind: string; message: string }
const REASON: Record<string, string> = { wrong_info: 'information incorrecte', closed: 'établissement fermé', wrong_price: 'prix incorrect', other: 'autre problème', abusive_review: 'avis abusif' };

/** Accueil : ce qui attend une décision, avec les actions directement dans la liste. */
export function Queue() {
  const { sb, go } = useApp();
  const { run, busy } = useRun();
  const s = useLoad(async () => {
    const [places, reports, subs, msgs] = await Promise.all([
      sb.from('places').select('id,name,neighborhood,city').eq('status', 'pending').order('created_at'),
      sb.from('reports').select('id,reason,places(name)').eq('resolved', false).order('created_at'),
      sb.from('source_submissions').select('id,proposed_name,network').eq('status', 'pending').order('created_at'),
      sb.from('feedback').select('id,kind,message').eq('handled', false).order('created_at'),
    ]);
    return {
      places: (must(places) as P[] | null) ?? [],
      reports: (must(reports) as unknown as R[] | null) ?? [],
      subs: (must(subs) as S[] | null) ?? [],
      msgs: (must(msgs) as M[] | null) ?? [],
    };
  }, []);
  const d = s.data;
  const total = d ? d.places.length + d.reports.length + d.subs.length + d.msgs.length : 0;
  const setStatus = (id: string, status: 'published' | 'draft') => run(async () => { check(await sb.rpc('set_place_status', { p_id: id, p_status: status })); s.reload(); }, status === 'published' ? 'Lieu publié' : 'Lieu renvoyé en brouillon');
  const solve = (id: string) => {
    if (!window.confirm('Marquer ce signalement comme traité ?\nIl disparaît de la file ; le signalement reste consultable dans « Signalements ».')) return;
    void run(async () => { check(await sb.from('reports').update({ resolved: true, resolved_at: new Date().toISOString() }).eq('id', id)); s.reload(); }, 'Signalement traité');
  };
  return (
    <>
      <div className="sechead"><h1 style={{ margin: 0 }}>Aujourd'hui</h1>{d && <span className="count" aria-label={`${total} éléments à traiter`}>{total}</span>}</div>
      {busy && <p className="muted" role="status">Traitement…</p>}
      <Loading s={s} />
      {d && total === 0 && <div className="card"><b>Rien à traiter.</b><p className="muted" style={{ margin: '4px 0 0' }}>Les lieux proposés, les signalements et les soumissions apparaîtront ici.</p></div>}
      {d?.places.map((p) => (
        <div className="q" key={p.id}><i className="bar" style={{ background: 'var(--attn)' }} /><div className="c">
          <b>{p.name}</b><span className="muted">Lieu proposé · {p.neighborhood ?? p.city}</span>
          <div className="acts"><button className="primary" disabled={busy} onClick={() => void setStatus(p.id, 'published')}>Publier</button><button disabled={busy} onClick={() => void setStatus(p.id, 'draft')}>Refuser</button><button disabled={busy} onClick={() => go('places')}>Ouvrir</button></div>
        </div></div>
      ))}
      {d?.reports.map((r) => (
        <div className="q" key={r.id}><i className="bar" style={{ background: 'var(--danger)' }} /><div className="c">
          <b>{r.places?.name ?? 'Lieu supprimé'}</b><span className="muted">Signalement : {REASON[r.reason] ?? r.reason}</span>
          <div className="acts"><button className="primary" disabled={busy} onClick={() => void solve(r.id)}>Marquer traité</button><button disabled={busy} onClick={() => go('flags')}>Détails</button></div>
        </div></div>
      ))}
      {d?.subs.map((x) => (
        <div className="q" key={x.id}><i className="bar" style={{ background: 'var(--sub)' }} /><div className="c">
          <b>{x.proposed_name ?? 'Sans nom'}</b><span className="muted">Soumission · {x.network ?? 'lien'}</span>
          <div className="acts"><button className="primary" disabled={busy} onClick={() => go('subs')}>Examiner</button></div>
        </div></div>
      ))}
      {d?.msgs.map((m) => (
        <div className="q" key={m.id}><i className="bar" style={{ background: 'var(--sub)' }} /><div className="c">
          <b>Message de l'app</b><span className="muted">{m.message.slice(0, 80)}{m.message.length > 80 ? '…' : ''}</span>
          <div className="acts"><button className="primary" disabled={busy} onClick={() => go('messages')}>Lire</button></div>
        </div></div>
      ))}
    </>
  );
}

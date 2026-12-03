import { Loading, check, fmtDate, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Err { id: number; created_at: string; code: string | null; message: string | null; stack: string | null; app_version: string | null; os: string | null; screen: string | null; device: string | null; fatal: boolean }

export function Errors() {
  const { sb } = useApp();
  const list = useLoad(async () => (must(await sb.from('client_errors').select('id,created_at,code,message,stack,app_version,os,screen,device,fatal').order('created_at', { ascending: false }).limit(200)) as Err[] | null) ?? [], []);
  const { run } = useRun();
  const rows = list.data ?? [];
  const day = Date.now() - 86_400_000;
  const last24 = rows.filter((e) => Date.parse(e.created_at) > day);
  const devices = new Set(last24.map((e) => e.device).filter(Boolean)).size;
  const byCode = new Map<string, number>();
  for (const e of rows) byCode.set(e.code ?? '—', (byCode.get(e.code ?? '—') ?? 0) + 1);
  const top = [...byCode.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  const del = (id: number) => run(async () => { check(await sb.from('client_errors').delete().eq('id', id)); list.reload(); }, 'Rapport supprimé');
  const purge = () => {
    if (!window.confirm('Supprimer les rapports de plus de 30 jours ?')) return;
    void run(async () => { check(await sb.from('client_errors').delete().lt('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())); list.reload(); }, 'Anciens rapports supprimés');
  };
  return (
    <>
      <h1>Erreurs de l'app</h1>
      <div className="stats">
        <div className="stat"><b>{last24.length}</b><span>rapports en 24 h</span></div>
        <div className="stat"><b>{last24.filter((e) => e.fatal).length}</b><span>plantages en 24 h</span></div>
        <div className="stat"><b>{devices}</b><span>appareils touchés en 24 h</span></div>
      </div>
      {top.length > 0 && <div className="card"><b>Codes les plus fréquents</b>{top.map(([c, n]) => <div className="item" key={c}><span>{c}</span><span className="badge">{n}</span></div>)}</div>}
      <div className="row"><button onClick={() => list.reload()}>Actualiser</button><button className="danger" onClick={purge}>Vider les rapports de plus de 30 jours</button></div>
      <Loading s={list} />
      <div className="card">
        {rows.length === 0 && !list.loading && <p className="muted">Aucun rapport : tout va bien.</p>}
        {rows.map((e) => (
          <div className="item" key={e.id}>
            <div style={{ minWidth: 0 }}>
              <div><b>{e.code ?? '—'}</b> {e.fatal && <span className="badge">PLANTAGE</span>} <span className="muted">· {new Date(e.created_at).toLocaleString('fr-FR')} · {e.screen ?? 'écran inconnu'} · v{e.app_version ?? '?'} · {e.os ?? '?'}</span></div>
              <div className="muted" style={{ wordBreak: 'break-word' }}>{e.message}</div>
              {e.stack && <details><summary className="muted">Détail technique</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, overflowX: 'auto' }}>{e.stack}</pre></details>}
            </div>
            <button className="danger" onClick={() => void del(e.id)} aria-label="Supprimer ce rapport">×</button>
          </div>
        ))}
      </div>
      <p className="muted">Dernière mise à jour : {fmtDate(new Date().toISOString())}. Seuls les 200 derniers rapports sont affichés ; les erreurs de réseau ou de session des utilisateurs ne sont pas envoyées.</p>
    </>
  );
}

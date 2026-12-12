import { useState } from 'react';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Photo { storage_path: string; rights_confirmed: boolean; sort: number | null }
interface History { id: string; action: 'approved' | 'rejected' | 'changes_requested'; reason: string | null; created_at: string; actor_id: string | null }
interface Prop {
  id: string; name: string; description: string | null; city: string; neighborhood: string | null; address: string | null;
  lat: number | null; lng: number | null; status: string; rejected_reason: string | null; needs_review: boolean; created_at: string; moderated_at: string | null; proposed_by: string;
  proposer: { display_name: string | null; email: string | null } | null;
  categories: { label_fr: string } | null;
  price_ranges: { basis: string; min_amount: number | null; currency: string }[] | null;
  place_photos: Photo[] | null;
}
interface Dup { id: string; name: string; status: string; meters: number }
const TABS = { pending: 'En attente', published: 'Publiées', archived: 'Refusées' } as const;
const MODERATION_REASONS = [
  { label: 'Informations incomplètes', value: 'Merci de compléter les informations manquantes (adresse, horaires ou coordonnées).' },
  { label: 'Position GPS incorrecte', value: 'Merci de vérifier et corriger la position GPS du lieu.' },
  { label: 'Photos à remplacer', value: 'Merci de fournir des photos nettes et pertinentes dont vous détenez les droits.' },
  { label: 'Source non vérifiable', value: 'Merci de fournir une source fiable permettant de confirmer les informations du lieu.' },
  { label: 'Doublon d’un lieu existant', value: 'Cette proposition semble correspondre à un lieu déjà présent dans Balade.' },
  { label: 'Lieu inexistant ou fermé', value: 'Nous ne pouvons pas confirmer que ce lieu existe ou qu’il est toujours en activité.' },
  { label: 'Contenu non conforme', value: 'Cette proposition ne respecte pas les critères de publication de Balade.' },
] as const;
type Tab = keyof typeof TABS;
const when = (d: string) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const priceText = (p: Prop) => {
  const r = p.price_ranges?.[0];
  if (!r || r.basis === 'unknown') return 'Non précisé';
  if (r.basis === 'free') return 'Gratuit';
  return `${r.min_amount ?? '?'} ${r.currency} ${r.basis === 'per_person' ? 'par personne' : 'par groupe'} (estimation du proposant)`;
};

function Detail({ p, all, onBack, reload }: { p: Prop; all: Prop[]; onBack: () => void; reload: () => void }) {
  const { sb } = useApp();
  const { run } = useRun();
  const [reason, setReason] = useState('');
  const history = useLoad(async () => (must(await sb.from('place_moderation_history').select('id,action,reason,created_at,actor_id').eq('place_id', p.id).order('created_at', { ascending: false })) as History[] | null) ?? [], [p.id]);
  const dups = useLoad(async () => {
    const r = await sb.rpc('place_duplicates', { p_id: p.id });
    if (r.error) throw new Error(r.error.message);
    return (r.data as Dup[] | null) ?? [];
  }, [p.id]);
  const mine = all.filter((x) => x.proposed_by === p.proposed_by);
  const photos = [...(p.place_photos ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const photoKey = photos.map((ph) => ph.storage_path).join('|');
  const photoUrls = useLoad(async () => {
    const pairs = await Promise.all(photos.map(async (ph) => {
      if (ph.storage_path.startsWith('proposals/')) {
        const signed = await sb.storage.from('proposal-photos').createSignedUrl(ph.storage_path, 3600);
        if (!signed.error && signed.data?.signedUrl) return [ph.storage_path, signed.data.signedUrl] as const;
      }
      return [ph.storage_path, sb.storage.from('place-photos').getPublicUrl(ph.storage_path).data.publicUrl] as const;
    }));
    return Object.fromEntries(pairs) as Record<string, string>;
  }, [p.id, photoKey]);
  const url = (path: string) => photoUrls.data?.[path] ?? '';
  const approve = () => run(async () => {
    const oldPaths: string[] = [];
    const newPaths: string[] = [];
    const uploaded: string[] = [];
    const sources: { bucket: string; path: string }[] = [];
    let pathsPromoted = false;
    try {
      // Les propositions récentes sont privées. On copie les originaux et vignettes
      // vers le bucket public seulement au moment de leur approbation.
      for (const ph of photos) {
        const prefix = `proposals/${p.proposed_by}/`;
        if (!ph.storage_path.startsWith(prefix)) continue;
        const parts = ph.storage_path.split('/');
        const fileName = parts[2];
        if (parts.length !== 3 || !/^[A-Za-z0-9_-]+\.jpg$/i.test(fileName)) {
          throw new Error('Chemin de photo de proposition invalide.');
        }
        let sourceBucket = 'proposal-photos';
        let sourceData: Blob | null = null;
        const privateSource = await sb.storage.from('proposal-photos').download(ph.storage_path);
        if (!privateSource.error && privateSource.data) sourceData = privateSource.data;
        if (!sourceData) {
          // Compatibilité avec les propositions créées avant le passage au bucket privé.
          sourceBucket = 'place-photos';
          const publicUrl = sb.storage.from('place-photos').getPublicUrl(ph.storage_path).data.publicUrl;
          const response = await fetch(publicUrl);
          if (!response.ok) throw new Error('Photo de proposition introuvable.');
          sourceData = await response.blob();
        }
        const destination = `${p.id}/${crypto.randomUUID()}.jpg`;
        check(await sb.storage.from('place-photos').upload(destination, sourceData, { contentType: 'image/jpeg', upsert: false }));
        uploaded.push(destination);
        const oldThumb = ph.storage_path.replace(/(\.[^.]+)$/i, '_t$1');
        const newThumb = destination.replace(/(\.[^.]+)$/i, '_t$1');
        let thumbData: Blob | null = null;
        if (sourceBucket === 'proposal-photos') {
          const thumb = await sb.storage.from('proposal-photos').download(oldThumb);
          if (!thumb.error && thumb.data) thumbData = thumb.data;
        } else {
          const thumbUrl = sb.storage.from('place-photos').getPublicUrl(oldThumb).data.publicUrl;
          const response = await fetch(thumbUrl);
          if (response.ok) thumbData = await response.blob();
        }
        if (thumbData) {
          check(await sb.storage.from('place-photos').upload(newThumb, thumbData, { contentType: 'image/jpeg', upsert: false }));
          uploaded.push(newThumb);
        }
        oldPaths.push(ph.storage_path);
        newPaths.push(destination);
        sources.push({ bucket: sourceBucket, path: ph.storage_path });
      }

      if (oldPaths.length) {
        check(await sb.rpc('promote_proposal_photo_paths', { p_place: p.id, p_old_paths: oldPaths, p_new_paths: newPaths }));
        pathsPromoted = true;
      }
      check(await sb.rpc('moderate_proposal', { p_id: p.id, p_action: 'approve', p_reason: null }));
    } catch (error) {
      if (pathsPromoted) {
        const rollback = await sb.rpc('promote_proposal_photo_paths', { p_place: p.id, p_old_paths: newPaths, p_new_paths: oldPaths });
        if (rollback.error) throw new Error('La publication a échoué et le retour des photos privées doit être vérifié dans la modération.');
      }
      if (uploaded.length) await sb.storage.from('place-photos').remove(uploaded);
      throw error;
    }

    // Les copies privées ne sont supprimées qu'après la publication et la mise à jour des chemins.
    for (const source of sources) {
      await sb.storage.from(source.bucket).remove([
        source.path,
        source.path.replace(/(\.[^.]+)$/i, '_t$1'),
      ]);
    }
    reload();
    onBack();
  }, 'Lieu publié et photos rendues publiques');
  const requestChanges = () => run(async () => {
    if (reason.trim().length < 3) throw new Error('Précisez les corrections attendues (3 caractères minimum).');
    check(await sb.rpc('moderate_proposal', { p_id: p.id, p_action: 'request_changes', p_reason: reason.trim() }));
    reload(); onBack();
  }, 'Demande de correction enregistrée');
  const reject = () => run(async () => {
    if (reason.trim().length < 3) throw new Error('Indiquez un motif de refus (3 caractères minimum).');
    check(await sb.rpc('moderate_proposal', { p_id: p.id, p_action: 'reject', p_reason: reason.trim() }));
    reload(); onBack();
  }, 'Proposition refusée');
  const open = p.status === 'pending' || p.status === 'archived';
  return (
    <>
      <button onClick={onBack}>← Retour aux propositions</button>
      <h1>{p.name}</h1>
      <div className="card">
        <p><b>Statut :</b> {p.status === 'pending' ? (p.needs_review ? 'Correction demandée' : 'En attente') : p.status === 'published' ? 'Publié' : 'Refusé'}{p.moderated_at ? ` · traité le ${when(p.moderated_at)}` : ''}</p>
        {p.rejected_reason && <p><b>Motif du refus :</b> {p.rejected_reason}</p>}
        <p><b>Catégorie :</b> {p.categories?.label_fr ?? '—'}</p>
        <p><b>Lieu :</b> {[p.address, p.neighborhood, p.city].filter(Boolean).join(', ')}</p>
        <p><b>Prix :</b> {priceText(p)}</p>
        <p><b>Description :</b> {p.description ?? <span className="muted">Aucune</span>}</p>
        {p.lat !== null && p.lng !== null && (
          <p><b>Position GPS :</b> {p.lat.toFixed(5)}, {p.lng.toFixed(5)} · <a href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=18/${p.lat}/${p.lng}`} target="_blank" rel="noreferrer">OpenStreetMap</a> · <a href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">Google Maps</a></p>
        )}
        <p className="muted">Proposé le {when(p.created_at)}</p>
      </div>
      <h2>Photos ({photos.length})</h2>
      <div className="card">
        {photos.length === 0 && <p className="muted">Aucune photo.</p>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
          {photos.map((ph) => (
            <a key={ph.storage_path} href={url(ph.storage_path) || undefined} target="_blank" rel="noreferrer">
              {url(ph.storage_path)
                ? <img src={url(ph.storage_path)} alt="Photo proposée" style={{ width: '100%', borderRadius: 8, display: 'block' }} />
                : <span className="muted">Chargement de la photo privée…</span>}
            </a>
          ))}
        </div>
        {photos.length > 0 && <p className="muted">Le proposant certifie être l'auteur de ces photos ou avoir le droit de les publier. L'approbation les rend publiques.</p>}
      </div>
      <h2>Proposant</h2>
      <div className="card">
        <p><b>{p.proposer?.display_name ?? '—'}</b> <span className="muted">{p.proposer?.email ?? ''}</span></p>
        <p className="muted">{mine.length} proposition(s) · {mine.filter((x) => x.status === 'published').length} publiée(s) · {mine.filter((x) => x.status === 'archived').length} refusée(s)</p>
      </div>
      <h2>Historique de modération</h2>
      <div className="card">
        <Loading s={history} />
        {(history.data ?? []).length === 0 && <p className="muted">Aucune décision enregistrée.</p>}
        {(history.data ?? []).map((h) => <div className="item" key={h.id}><div><b>{h.action === 'approved' ? 'Proposition approuvée' : h.action === 'rejected' ? 'Proposition refusée' : 'Correction demandée'}</b><div className="muted">{when(h.created_at)}{h.reason ? ` · ${h.reason}` : ''}</div></div></div>)}
      </div>
      <h2>Doublons possibles</h2>
      <div className="card">
        <Loading s={dups} />
        {(dups.data ?? []).length === 0 && <p className="muted">Aucun lieu du même nom ou à moins de 150 m.</p>}
        {(dups.data ?? []).map((d) => <div className="item" key={d.id}><div><b>{d.name}</b> <span className="muted">{d.status} · à {d.meters} m</span></div></div>)}
      </div>
      {open && (
        <div className="card">
          <Field label="Motif prédéfini (facultatif)">
            <select defaultValue="" onChange={(e) => { const preset = MODERATION_REASONS.find((r) => r.value === e.target.value); if (preset) setReason(preset.value); }}>
              <option value="">Choisir un motif à insérer…</option>
              {MODERATION_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </Field>
          <Field label="Motif du refus ou corrections attendues (modifiable avant envoi)"><textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="Choisissez un motif ou rédigez une explication personnalisée…" /></Field>
          <div className="row">
            <button className="primary" onClick={() => void approve()}>Approuver et publier</button>
            {p.status === 'pending' && <><button onClick={() => void requestChanges()}>Demander une correction</button><button className="danger" onClick={() => void reject()}>Refuser</button></>}
          </div>
        </div>
      )}
    </>
  );
}

export function Proposals() {
  const { sb } = useApp();
  const list = useLoad(async () => {
    const rows: Prop[] = [];
    for (let offset = 0; ; offset += 300) {
      const page = (must(await sb.from('places').select(
        'id,name,description,city,neighborhood,address,lat,lng,status,rejected_reason,needs_review,created_at,moderated_at,proposed_by,proposer:profiles!proposed_by(display_name,email),categories(label_fr),price_ranges(basis,min_amount,currency),place_photos(storage_path,rights_confirmed,sort)',
      ).not('proposed_by', 'is', null).order('created_at', { ascending: false }).range(offset, offset + 299)) as unknown as Prop[] | null) ?? [];
      rows.push(...page);
      if (page.length < 300) break;
    }
    return rows;
  }, []);
  const [tab, setTab] = useState<Tab>('pending');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState('');
  const all = list.data ?? [];
  const chosen = all.find((p) => p.id === sel);
  if (chosen) return <Detail p={chosen} all={all} onBack={() => setSel('')} reload={list.reload} />;
  const needle = q.trim().toLocaleLowerCase();
  const shown = all.filter((p) => p.status === tab && (!needle || [p.name, p.city, p.neighborhood ?? '', p.proposer?.display_name ?? '', p.proposer?.email ?? ''].join(' ').toLocaleLowerCase().includes(needle)));
  return (
    <>
      <h1>Propositions de lieux</h1>
      <div className="row">
        <input placeholder="Rechercher un lieu ou un proposant…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="row">
        {(Object.keys(TABS) as Tab[]).map((k) => <button key={k} className={tab === k ? 'primary' : ''} onClick={() => setTab(k)}>{TABS[k]} ({all.filter((p) => p.status === k).length})</button>)}
      </div>
      <Loading s={list} />
      <div className="card">
        {shown.length === 0 && <p className="muted">Aucune proposition ici.</p>}
        {shown.map((p) => (
          <div className="item" key={p.id}>
            <div>
              <b>{p.name}</b> <span className="muted">{p.categories?.label_fr ?? ''} · {p.city}</span>
              <div className="muted">Proposé par {p.proposer?.display_name ?? '—'} · {when(p.created_at)} · {(p.place_photos ?? []).length} photo(s)</div>
            </div>
            <button onClick={() => setSel(p.id)}>Voir le détail</button>
          </div>
        ))}
      </div>
    </>
  );
}

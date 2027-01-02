import { useEffect, useMemo, useRef, useState } from 'react';
import { can } from '../lib/permissions.ts';
import { UNSAVED_MSG } from '../lib/navigation.ts';
import { Activities } from './Activities.tsx';
import { compressImage } from '../lib/image.ts';
import { deletePhoto } from '../lib/photoDelete.ts';
import { parseLatLng, validatePlace, type PlaceForm } from '../lib/validate.ts';
import { publicUrl } from '../supabase.ts';
import { Errors, Field, Loading, check, errText, fmtDate, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Cat { id: number; label_fr: string }
interface Row { id: string; name: string; city: string; neighborhood: string | null; status: string; verification: string; is_demo: boolean; deleted_at: string | null; lat: number | null; lng: number | null; category_id: number | null; last_verified_at: string | null }
interface Photo { id: string; storage_path: string; credit: string | null; rights_confirmed: boolean; source_url?: string | null; license?: string | null; license_url?: string | null }
type Status = PlaceForm['status'];
const STATUS: Record<string, string> = { draft: 'Brouillon', pending: 'En attente', published: 'Publié', archived: 'Archivé' };
function PhotoPreview({ sb, photo }: { sb: ReturnType<typeof useApp>['sb']; photo: Photo }) {
  const image = useLoad(async () => {
    if (photo.storage_path.startsWith('moderation/') || photo.storage_path.startsWith('proposals/')) {
      const signed = await sb.storage.from('proposal-photos').createSignedUrl(photo.storage_path, 3600);
      if (!signed.error && signed.data?.signedUrl) return signed.data.signedUrl;
    }
    return publicUrl(sb, 'place-photos', photo.storage_path);
  }, [photo.storage_path]);
  return image.data
    ? <img className="thumb" src={image.data} alt="Photo du lieu" />
    : <span className="muted">Chargement de la photo…</span>;
}
const thumbPath = (path: string) => path.replace(/(\.[^./]+)$/i, '_t$1');
const photoMime = (path: string) => path.toLowerCase().endsWith('.png') ? 'image/png' : path.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg';


interface F {
  id: string | null; name: string; description: string; category_id: string; city: string; neighborhood: string; address: string;
  coords: string; hours: string; phone: string; website: string; source_url: string; status: Status; verification: string; last_verified_at: string | null;
  basis: PlaceForm['basis']; kind: string; min: string; max: string; extra: string;
}
const empty = (): F => ({ id: null, name: '', description: '', category_id: '', city: 'Brazzaville', neighborhood: '', address: '', coords: '', hours: '', phone: '', website: '', source_url: '', status: 'draft', verification: 'unverified', last_verified_at: null, basis: 'unknown', kind: '', min: '', max: '', extra: '0' });
const num = (s: string): number | null => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));
const toForm = (f: F): PlaceForm => {
  const c = parseLatLng(f.coords);
  return { name: f.name, city: f.city, category_id: f.category_id ? Number(f.category_id) : null, lat: c?.lat ?? null, lng: c?.lng ?? null, status: f.status, basis: f.basis, kind: (f.kind || null) as PlaceForm['kind'], min: num(f.min), max: num(f.max), extraFees: num(f.extra) ?? 0, website: f.website, phone: f.phone };
};

export function Places() {
  const { sb, profile, toast, markDirty, dirty } = useApp();
  const canWrite = can(profile.role, 'places.write');
  const canModerate = can(profile.role, 'places.moderate');
  const [editing, setEditing] = useState<F | null>(null);
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const [completeness, setCompleteness] = useState<'all' | 'missing-gps' | 'missing-category' | 'unverified'>('all');
  const cats = useLoad(async () => (must(await sb.from('categories').select('id,label_fr').order('sort')) as Cat[] | null) ?? [], []);
  const [view, setView] = useState<'active' | 'trash'>('active');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkVerification, setBulkVerification] = useState('');
  const list = useLoad(async () => {
    const rows: Row[] = [];
    for (let offset = 0; ; offset += 300) {
      const base = sb.from('places').select('id,name,city,neighborhood,status,verification,is_demo,deleted_at,lat,lng,category_id,last_verified_at');
      const filtered = view === 'trash' ? base.not('deleted_at', 'is', null) : base.is('deleted_at', null);
      const page = (must(await filtered.order('created_at', { ascending: false }).range(offset, offset + 299)) as Row[] | null) ?? [];
      rows.push(...page);
      if (page.length < 300) break;
    }
    setSel(new Set());
    return rows;
  }, [view]);
  const { run } = useRun();

  const open = async (id: string | null) => {
    if (!id) { setEditing(empty()); return; }
    const p = must(await sb.from('places').select('*').eq('id', id).single()) as Record<string, any>;
    const pr = must(await sb.from('price_ranges').select('*').eq('place_id', id).maybeSingle()) as Record<string, any> | null;
    setEditing({
      id, name: p.name, description: p.description ?? '', category_id: p.category_id ? String(p.category_id) : '', city: p.city, neighborhood: p.neighborhood ?? '', address: p.address ?? '',
      coords: p.lat != null && p.lng != null ? `${p.lat}, ${p.lng}` : '', hours: p.hours ?? '', phone: p.phone ?? '', website: p.website ?? '', source_url: p.source_url ?? '',
      status: p.status, verification: p.verification, last_verified_at: p.last_verified_at,
      basis: pr?.basis ?? 'unknown', kind: pr?.kind ?? '', min: pr?.min_amount != null ? String(pr.min_amount) : '', max: pr?.max_amount != null ? String(pr.max_amount) : '', extra: pr?.extra_fees != null ? String(pr.extra_fees) : '0',
    });
  };
  const setStatus = (id: string, status: Status) => run(async () => { check(await sb.rpc('set_place_status', { p_id: id, p_status: status })); list.reload(); }, 'État mis à jour');
  const shown = (list.data ?? []).filter((r) => (!st || r.status === st) && (!q || (r.name + ' ' + (r.city ?? '') + ' ' + (r.neighborhood ?? '')).toLowerCase().includes(q.toLowerCase())) && (completeness === 'all' || (completeness === 'missing-gps' ? r.lat == null || r.lng == null : completeness === 'missing-category' ? r.category_id == null : r.verification !== 'verified' || !r.last_verified_at)));

  const toggleSel = (id: string) => setSel((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const applyBulkEdit = () => {
    const ids = [...sel];
    if (!ids.length || (!bulkCategory && !bulkVerification)) return;
    const changes: Record<string, unknown> = {};
    if (bulkCategory) changes.category_id = Number(bulkCategory);
    if (bulkVerification) {
      changes.verification = bulkVerification;
      if (bulkVerification === 'verified') changes.last_verified_at = new Date().toISOString();
    }
    void run(async () => {
      check(await sb.from('places').update(changes).in('id', ids));
      setSel(new Set()); setBulkCategory(''); setBulkVerification('');
      list.reload();
    }, `Modifications appliquées à ${ids.length} lieu(x)`);
  };
  const allSelected = shown.length > 0 && shown.every((r) => sel.has(r.id));
  const bulk = async (kind: 'trash' | 'restore' | 'purge') => {
    const ids = [...sel];
    if (ids.length === 0) return;
    let counts = '';
    if (kind !== 'restore') {
      try {
        const i = (must(await sb.rpc('places_impact', { p_ids: ids })) as { reviews: number; favorites: number; photos: number }[])[0];
        counts = `\n\nConcernés : ${Number(i?.reviews ?? 0)} avis, ${Number(i?.favorites ?? 0)} favoris, ${Number(i?.photos ?? 0)} photos.`;
      } catch (e) { toast(errText(e), true); return; }
    }
    const n = `${ids.length} lieu${ids.length > 1 ? 'x' : ''}`;
    const ask = kind === 'trash' ? `Mettre ${n} à la corbeille ?\nIls disparaissent de l'application et pourront être restaurés.${counts}`
      : kind === 'restore' ? `Restaurer ${n} ?\nIls reviennent en brouillon : republiez-les ensuite.`
      : `SUPPRIMER DÉFINITIVEMENT ${n} ?\nLes avis, favoris et photos liés seront effacés. Impossible à annuler.${counts}`;
    if (!window.confirm(ask)) return;
    const fn = kind === 'trash' ? 'trash_places' : kind === 'restore' ? 'restore_places' : 'purge_places';
    await run(async () => { check(await sb.rpc(fn, { p_ids: ids })); setSel(new Set()); list.reload(); }, kind === 'trash' ? 'Mis à la corbeille' : kind === 'restore' ? 'Restaurés' : 'Supprimés définitivement');
  };

  if (editing) return <Editor f={editing} setF={setEditing} cats={cats.data ?? []} canWrite={canWrite} onClose={() => { if (dirty && !window.confirm(UNSAVED_MSG)) return; setEditing(null); markDirty(false); list.reload(); }} />;
  return (
    <>
      <div className="places-heading"><div><span className="places-eyebrow">CATALOGUE</span><h1>Lieux</h1><p className="muted">Recherchez, vérifiez et gérez les fiches de vos destinations.</p></div>{can(profile.role, 'places.propose') && view === 'active' && <button className="primary places-add" onClick={() => void open(null)}>＋ Ajouter un lieu</button>}</div>
      <div className="places-toolbar">
        <input placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="">Tous les états</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Filtrer les lieux incomplets" value={completeness} onChange={(e) => setCompleteness(e.target.value as typeof completeness)}><option value="all">Toutes les fiches</option><option value="missing-gps">Sans coordonnées GPS</option><option value="missing-category">Sans catégorie</option><option value="unverified">À vérifier</option></select>
        {canModerate && <button onClick={() => setView(view === 'active' ? 'trash' : 'active')}>{view === 'active' ? 'Corbeille' : '← Retour aux lieux'}</button>}
      </div>
      {canModerate && shown.length > 0 && (
        <div className="row" style={{ alignItems: 'center' }}>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={allSelected} onChange={() => setSel(allSelected ? new Set() : new Set(shown.map((r) => r.id)))} />Tout sélectionner ({shown.length})</label>
          {sel.size > 0 && view === 'active' && <>
            {canWrite && <div className="row" style={{ flexBasis: '100%' }}>
              <select aria-label="Catégorie à appliquer" value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)}><option value="">Ne pas modifier la catégorie</option>{cats.data?.map((cat) => <option key={cat.id} value={cat.id}>{cat.label_fr}</option>)}</select>
              <select aria-label="Fiabilité à appliquer" value={bulkVerification} onChange={(e) => setBulkVerification(e.target.value)}><option value="">Ne pas modifier la fiabilité</option><option value="unverified">Non vérifiées</option><option value="declared">Déclaratives</option><option value="verified">Vérifiées (date du jour)</option></select>
              <button className="primary" disabled={!bulkCategory && !bulkVerification} onClick={applyBulkEdit}>Appliquer aux {sel.size} lieux</button>
            </div>}
            <button className="danger" onClick={() => void bulk('trash')}>Mettre à la corbeille ({sel.size})</button>
          </>}
          {sel.size > 0 && view === 'trash' && <button className="primary" onClick={() => void bulk('restore')}>Restaurer ({sel.size})</button>}
          {sel.size > 0 && view === 'trash' && canWrite && <button className="danger" onClick={() => void bulk('purge')}>Supprimer définitivement ({sel.size})</button>}
        </div>
      )}
      <Loading s={list} />
      <div className="places-list">
        {shown.length === 0 && !list.loading && <p className="muted">{view === 'trash' ? 'La corbeille est vide.' : 'Aucun lieu.'}</p>}
        {shown.map((r) => (
          <div className="place-row" key={r.id}>
            {canModerate && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggleSel(r.id)} aria-label={`Sélectionner ${r.name}`} style={{ flex: '0 0 auto' }} />}
            <div className="place-row-main"><b>{r.name}</b> {r.is_demo && <span className="badge">DÉMO</span>}<div className="muted">{r.neighborhood ?? '—'} · {r.city} · <span className="badge">{STATUS[r.status]}</span></div>
              <div className="row" style={{ gap: 5, marginTop: 5 }}>
                {(r.lat == null || r.lng == null) && <span className="badge badge-warn">GPS manquant</span>}
                {r.category_id == null && <span className="badge badge-warn">Catégorie manquante</span>}
                {r.verification !== 'verified' && <span className="badge">À vérifier</span>}
              </div></div>
            <div className="place-row-actions">
              {canModerate && view === 'active' && r.status === 'pending' && <><button className="primary" onClick={() => void setStatus(r.id, 'published')}>Publier</button><button onClick={() => void setStatus(r.id, 'draft')}>Refuser</button></>}
              {view === 'active' && <button onClick={() => void open(r.id)}>Ouvrir</button>}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function Editor({ f, setF, cats, canWrite, onClose }: { f: F; setF: (f: F) => void; cats: Cat[]; canWrite: boolean; onClose: () => void }) {
  const { sb, profile, markDirty } = useApp();
  const { run, busy } = useRun();
  const [errors, setErrors] = useState<string[]>([]);
  // Dernier état du formulaire rendu : l'enregistrement doit préserver les
  // saisies faites pendant la sauvegarde, pas écraser avec le f figé au clic.
  const fRef = useRef(f);
  useEffect(() => { fRef.current = f; }, [f]);
  // Compteur d'éditions : si l'utilisateur tape pendant l'enregistrement,
  // dirty ne doit pas être effacé à la fin du save.
  const edits = useRef(0);
  const active = useRef(true);
  useEffect(() => () => { active.current = false; }, []);
  // Mettre à jour la ref synchroniquement évite qu'un callback GPS asynchrone
  // reparte d'un ancien rendu et écrase les champs saisis entre-temps.
  const set = <K extends keyof F>(k: K, v: F[K]) => {
    edits.current += 1;
    const next = { ...fRef.current, [k]: v };
    fRef.current = next;
    setF(next);
    markDirty(true);
  };
  const readOnly = !canWrite && f.id !== null && f.status !== 'draft' && f.status !== 'pending';
  const photos = useLoad(async () => (f.id ? ((must(await sb.from('place_photos').select('id,storage_path,credit,rights_confirmed,source_url,license,license_url').eq('place_id', f.id).order('sort')) as Photo[] | null) ?? []) : []), [f.id]);
  const [credit, setCredit] = useState('');
  const [rights, setRights] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const previews = useMemo(() => selectedFiles.map((file) => ({ file, url: URL.createObjectURL(file) })), [selectedFiles]);
  useEffect(() => () => previews.forEach((item) => URL.revokeObjectURL(item.url)), [previews]);

  const save = async () => {
    const form = toForm(f);
    if (!canWrite) form.status = 'pending';
    const e = validatePlace(form);
    if (f.coords.trim() && !parseLatLng(f.coords)) e.push('Position illisible : collez « latitude, longitude » (copiée depuis Google Maps).');
    setErrors(e);
    if (e.length) return;
    const editsAtSave = edits.current;
    await run(async () => {
      const row = {
        name: f.name.trim(), description: f.description.trim() || null, category_id: form.category_id, city: f.city.trim(), neighborhood: f.neighborhood.trim() || null, address: f.address.trim() || null,
        lat: form.lat, lng: form.lng, hours: f.hours.trim() || null, phone: f.phone.trim() || null, website: f.website.trim() || null, source_url: f.source_url.trim() || null,
        status: form.status, ...(canWrite ? { verification: f.verification, last_verified_at: f.last_verified_at } : {}),
      };
      let id = f.id;
      if (id) check(await sb.from('places').update(row).eq('id', id));
      else { const r = must(await sb.from('places').insert({ ...row, created_by: profile.id, is_demo: false }).select('id').single()) as { id: string }; id = r.id; }
      const price = { place_id: id, basis: f.basis, kind: f.basis === 'free' || f.basis === 'unknown' ? null : f.kind || null, min_amount: f.basis === 'free' || f.basis === 'unknown' ? null : form.min, max_amount: f.kind === 'range' ? form.max : null, extra_fees: form.extraFees, currency: 'XAF' };
      check(await sb.from('price_ranges').upsert(price, { onConflict: 'place_id' }));
      // On repart du dernier état rendu (fRef) : les saisies faites pendant la
      // sauvegarde sont conservées. dirty n'est effacé que si rien n'a changé
      // depuis le début du save — sinon les saisies en cours restent « non enregistrées ».
      // L'utilisateur peut fermer l'éditeur pendant la requête : ne pas
      // réinjecter alors le record dans le parent (ce qui le rouvrirait).
      if (!active.current) return;
      const saved = { ...fRef.current, id };
      fRef.current = saved;
      setF(saved);
      if (edits.current === editsAtSave) markDirty(false);
    }, 'Lieu enregistré');
  };
  const upload = async () => {
    if (!f.id || selectedFiles.length === 0) return;
    if (!photos.data) { setErrors(['Attendez le chargement de la galerie avant d’ajouter des images.']); return; }
    const remaining = Math.max(0, 4 - photos.data.length);
    if (selectedFiles.length > remaining) {
      setErrors([remaining === 0 ? 'Ce lieu possède déjà 4 images. Supprimez-en une avant d’en ajouter une autre.' : `Ce lieu possède déjà ${photos.data.length} image(s) : vous pouvez en ajouter ${remaining} au maximum.`]);
      return;
    }
    const batch = [...selectedFiles];
    await run(async () => {
      let sort = photos.data?.length ?? 0;
      const completed: { bucket: string; paths: string[]; id: string }[] = [];
      try {
        for (const file of batch) {
          const blob = await compressImage(file);
          const thumb = await compressImage(file, 480, 0.7);
          const name = crypto.randomUUID();
          const bucket = rights ? 'place-photos' : 'proposal-photos';
          const path = rights ? `${f.id}/${name}.jpg` : `moderation/${f.id}/${name}.jpg`;
          const paths = [path, thumbPath(path)];
          check(await sb.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg', upsert: false }));
          try {
            check(await sb.storage.from(bucket).upload(thumbPath(path), thumb, { contentType: 'image/jpeg', upsert: false }));
            const inserted = must(await sb.from('place_photos').insert({ place_id: f.id, storage_path: path, credit: credit.trim() || null, rights_confirmed: rights, sort }).select('id').single()) as { id: string };
            completed.push({ bucket, paths, id: inserted.id });
          } catch (error) {
            await sb.storage.from(bucket).remove(paths);
            throw error;
          }
          sort += 1;
        }
      } catch (error) {
        for (const item of completed) {
          await sb.from('place_photos').delete().eq('id', item.id);
          await sb.storage.from(item.bucket).remove(item.paths);
        }
        throw error;
      }
      setSelectedFiles([]);
      photos.reload();
    }, `${batch.length} photo(s) ajoutée(s)`);
  };
  const removePhoto = (p: Photo) => {
    // a572b2c : confirmation avant suppression (perte de données définitive)
    if (!window.confirm('Supprimer cette photo ?\nElle sera effacée du stockage et retirée de la fiche.')) return;
    void run(async () => {
      const bucket = p.storage_path.startsWith('moderation/') || p.storage_path.startsWith('proposals/') ? 'proposal-photos' : 'place-photos';
      // Base d'abord, stockage ensuite : un échec de suppression de ligne laisse
      // les fichiers intacts (jamais de référence cassée). Le contraire créait
      // une fiche pointant vers un fichier déjà effacé.
      const { orphan } = await deletePhoto(
        () => sb.from('place_photos').delete().eq('id', p.id),
        () => sb.storage.from(bucket).remove([p.storage_path, thumbPath(p.storage_path)]),
      );
      // Stockage non atomique avec la base : en cas d'échec, le fichier restant
      // est orphelin. On lève une erreur APRÈS le reload : le toast de réussite
      // de run() ne doit jamais écraser cet avertissement.
      photos.reload();
      if (orphan) throw new Error('Photo retirée de la fiche, mais un fichier reste dans le stockage : ' + orphan);
    }, 'Photo supprimée');
  };
  const togglePhoto = (p: Photo) => run(async () => {
    const privatePath = p.storage_path.startsWith('moderation/') || p.storage_path.startsWith('proposals/');
    const fileName = p.storage_path.split('/').pop();
    if (!f.id || !fileName) throw new Error('Chemin de photo invalide.');

    if (!p.rights_confirmed) {
      // Une photo en attente est copiée vers le bucket public uniquement après confirmation.
      let sourceBucket = 'proposal-photos';
      let sourceData: Blob | null = null;
      if (privatePath) {
        const privateSource = await sb.storage.from('proposal-photos').download(p.storage_path);
        if (!privateSource.error && privateSource.data) sourceData = privateSource.data;
      }
      if (!sourceData) {
        sourceBucket = 'place-photos';
        const response = await fetch(publicUrl(sb, 'place-photos', p.storage_path));
        if (!response.ok) throw new Error('Photo source introuvable.');
        sourceData = await response.blob();
      }
      const oldThumb = thumbPath(p.storage_path);
      let thumbData: Blob | null = null;
      if (sourceBucket === 'proposal-photos') {
        const privateThumb = await sb.storage.from('proposal-photos').download(oldThumb);
        if (!privateThumb.error && privateThumb.data) thumbData = privateThumb.data;
      } else {
        const thumbResponse = await fetch(publicUrl(sb, 'place-photos', oldThumb));
        if (thumbResponse.ok) thumbData = await thumbResponse.blob();
      }
      const nextPath = `${f.id}/${crypto.randomUUID()}-${fileName}`;
      const uploaded = [nextPath, thumbPath(nextPath)];
      try {
        check(await sb.storage.from('place-photos').upload(nextPath, sourceData, { contentType: photoMime(p.storage_path), upsert: false }));
        if (thumbData) check(await sb.storage.from('place-photos').upload(thumbPath(nextPath), thumbData, { contentType: photoMime(oldThumb), upsert: false }));
        const updated = await sb.from('place_photos').update({ storage_path: nextPath, rights_confirmed: true }).eq('id', p.id);
        if (updated.error) throw new Error(updated.error.message);
      } catch (error) {
        await sb.storage.from('place-photos').remove(uploaded);
        throw error;
      }
      // Le fichier source est supprimé seulement après que la référence publique est enregistrée.
      await sb.storage.from(sourceBucket).remove([p.storage_path, oldThumb]);
    } else {
      // Retirer les droits retire aussi le fichier public : un simple booléen ne protège pas un bucket public.
      const response = await fetch(publicUrl(sb, 'place-photos', p.storage_path));
      if (!response.ok) throw new Error('Photo publique introuvable.');
      const sourceData = await response.blob();
      const oldThumb = thumbPath(p.storage_path);
      const thumbResponse = await fetch(publicUrl(sb, 'place-photos', oldThumb));
      const thumbData = thumbResponse.ok ? await thumbResponse.blob() : null;
      const nextPath = `moderation/${f.id}/${crypto.randomUUID()}-${fileName}`;
      const privateCopies = [nextPath, thumbPath(nextPath)];
      try {
        check(await sb.storage.from('proposal-photos').upload(nextPath, sourceData, { contentType: photoMime(p.storage_path), upsert: false }));
        if (thumbData) check(await sb.storage.from('proposal-photos').upload(thumbPath(nextPath), thumbData, { contentType: photoMime(oldThumb), upsert: false }));
      } catch (error) {
        await sb.storage.from('proposal-photos').remove(privateCopies);
        throw error;
      }
      const removed = await sb.storage.from('place-photos').remove([p.storage_path, oldThumb]);
      if (removed.error) {
        await sb.storage.from('proposal-photos').remove(privateCopies);
        throw new Error(removed.error.message);
      }
      const updated = await sb.from('place_photos').update({ storage_path: nextPath, rights_confirmed: false }).eq('id', p.id);
      if (updated.error) {
        await sb.storage.from('place-photos').upload(p.storage_path, sourceData, { contentType: photoMime(p.storage_path), upsert: true });
        if (thumbData) await sb.storage.from('place-photos').upload(oldThumb, thumbData, { contentType: photoMime(oldThumb), upsert: true });
        await sb.storage.from('proposal-photos').remove(privateCopies);
        throw new Error(updated.error.message);
      }
    }
    photos.reload();
  }, 'Droits mis à jour et stockage sécurisé');
  const showPrice = f.basis === 'per_person' || f.basis === 'per_group';

  return (
    <>
      <div className="editor-heading"><button className="back-link" onClick={onClose}>← Tous les lieux</button><span className="places-eyebrow">FICHE DESTINATION</span><h1>{f.id ? 'Modifier le lieu' : 'Ajouter un lieu'}</h1><p className="muted">Renseignez les informations essentielles, puis complétez les détails et les photos.</p></div>
      <div className="card place-form-card"><div className="form-section-title"><span>01</span><div><h2>Informations générales</h2><p className="muted">Nom, catégorie et localisation du lieu.</p></div></div>
        <Field label="Nom *"><input value={f.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Description"><textarea value={f.description} disabled={readOnly} onChange={(e) => set('description', e.target.value)} /></Field>
        <div className="row">
          <Field label="Catégorie"><select value={f.category_id} disabled={readOnly} onChange={(e) => set('category_id', e.target.value)}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.label_fr}</option>)}</select></Field>
          <Field label="Ville *"><input value={f.city} disabled={readOnly} onChange={(e) => set('city', e.target.value)} /></Field>
          <Field label="Quartier"><input value={f.neighborhood} disabled={readOnly} onChange={(e) => set('neighborhood', e.target.value)} /></Field>
        </div>
        <Field label="Adresse"><input value={f.address} disabled={readOnly} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Position : collez « latitude, longitude » (Google Maps : appui long sur le lieu, puis copier les coordonnées)">
          <input value={f.coords} disabled={readOnly} placeholder="-4.2634, 15.2429" onChange={(e) => set('coords', e.target.value)} />
        </Field>
        <div className="row">
          <button disabled={readOnly} onClick={() => navigator.geolocation.getCurrentPosition((p) => set('coords', `${p.coords.latitude.toFixed(6)}, ${p.coords.longitude.toFixed(6)}`), () => setErrors(['Position indisponible sur cet appareil.']))}>Utiliser ma position</button>
          {parseLatLng(f.coords) && <a href={`https://www.openstreetmap.org/?mlat=${parseLatLng(f.coords)!.lat}&mlon=${parseLatLng(f.coords)!.lng}#map=17/${parseLatLng(f.coords)!.lat}/${parseLatLng(f.coords)!.lng}`} target="_blank" rel="noreferrer">Vérifier sur la carte ↗</a>}
        </div>
        <Field label="Horaires (texte libre, ex. Lun-Sam 10h-22h)"><input value={f.hours} disabled={readOnly} onChange={(e) => set('hours', e.target.value)} /></Field>
        <div className="row">
          <Field label="Téléphone professionnel (facultatif)"><input value={f.phone} disabled={readOnly} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="Site officiel (https://…)"><input value={f.website} disabled={readOnly} onChange={(e) => set('website', e.target.value)} /></Field>
        </div>
        <Field label="Publication source (lien)"><input value={f.source_url} disabled={readOnly} onChange={(e) => set('source_url', e.target.value)} /></Field>
      </div>

      <div className="card place-form-card">
        <div className="form-section-title"><span>02</span><div><h2>Tarifs</h2><p className="muted">Indiquez le coût réel ou laissez non communiqué.</p></div></div>
        <div className="row">
          <Field label="Type de prix"><select value={f.basis} disabled={readOnly} onChange={(e) => set('basis', e.target.value as F['basis'])}>
            <option value="unknown">Non communiqué</option><option value="free">Gratuit</option><option value="per_person">Par personne</option><option value="per_group">Par groupe</option></select></Field>
          {showPrice && <Field label="Nature du prix"><select value={f.kind} disabled={readOnly} onChange={(e) => set('kind', e.target.value)}>
            <option value="">—</option><option value="exact">Prix exact annoncé</option><option value="minimum">À partir de</option><option value="range">Fourchette</option><option value="estimated">Estimation (non confirmée)</option></select></Field>}
        </div>
        {showPrice && <div className="row">
          <Field label="Minimum (FCFA)"><input inputMode="numeric" value={f.min} disabled={readOnly} onChange={(e) => set('min', e.target.value)} /></Field>
          {f.kind === 'range' && <Field label="Maximum (FCFA)"><input inputMode="numeric" value={f.max} disabled={readOnly} onChange={(e) => set('max', e.target.value)} /></Field>}
          <Field label="Frais supplémentaires connus (FCFA)"><input inputMode="numeric" value={f.extra} disabled={readOnly} onChange={(e) => set('extra', e.target.value)} /></Field>
        </div>}
        <p className="muted">Un prix « estimation » est affiché comme tel dans l'app : ne le présentez jamais comme officiel.</p>
      </div>

      {canWrite && (
        <div className="card">
          <div className="form-section-title"><span>03</span><div><h2>Publication et fiabilité</h2><p className="muted">Contrôlez la visibilité et le niveau de vérification.</p></div></div>
          <div className="row">
            <Field label="État"><select value={f.status} onChange={(e) => set('status', e.target.value as Status)}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Fiabilité des informations"><select value={f.verification} onChange={(e) => set('verification', e.target.value)}><option value="unverified">Non vérifiées</option><option value="declared">Déclaratives</option><option value="verified">Vérifiées</option></select></Field>
          </div>
          <p className="muted">Dernière vérification : {fmtDate(f.last_verified_at)}</p>
          <button onClick={() => { edits.current += 1; setF({ ...f, last_verified_at: new Date().toISOString(), verification: 'verified' }); markDirty(true); }}>Marquer vérifié aujourd'hui</button>
        </div>
      )}
      {!canWrite && <p className="muted">Votre lieu sera enregistré « en attente » : un administrateur le validera avant publication.</p>}
      <Errors list={errors} />
      <div className="editor-savebar"><button className="primary" disabled={busy || readOnly} onClick={() => void save()}>{f.id ? "Enregistrer les modifications" : "Enregistrer le lieu"}</button></div>

      {f.id && canWrite && (
        <div className="card">
          <div className="form-section-title"><span>04</span><div><h2>Activités du lieu</h2><p className="muted">Gérez les activités rattachées à cette fiche, sans créer de lieux séparés.</p></div></div>
          <Activities initialPlaceId={f.id} />
        </div>
      )}

      {canWrite && (
        <div className="card">
          <div className="form-section-title"><span>05</span><div><h2>Galerie photos</h2><p className="muted">4 images maximum par lieu · ${Math.max(0, 4 - (photos.data?.length ?? 0))} emplacement(s) disponible(s).</p></div></div>
          {!f.id ? <p className="muted">Enregistrez d'abord le lieu pour ajouter des photos.</p> : (
            <>
              <Loading s={photos} />
              {(photos.data ?? []).map((p) => (
                <div className="photo-row" key={p.id}>
                  <div className="row" style={{ flexWrap: 'nowrap' }}><PhotoPreview sb={sb} photo={p} /><div className="muted">{p.credit ?? 'Sans crédit'}{p.license && ` · ${p.license}`}{p.source_url && <> · <a href={p.source_url} target="_blank" rel="noreferrer">source ↗</a></>}{p.license_url && <> · <a href={p.license_url} target="_blank" rel="noreferrer">licence ↗</a></>}<br />{p.rights_confirmed ? 'Droits confirmés' : 'Droits NON confirmés (photo masquée)'}</div></div>
                  <div className="row" style={{ flex: '0 0 auto' }}><button onClick={() => void togglePhoto(p)}>{p.rights_confirmed ? 'Retirer du public' : 'Confirmer droits'}</button><button className="danger" onClick={() => void removePhoto(p)}>Supprimer</button></div>
                </div>
              ))}
              <div className="photo-upload-panel">
                <label className="photo-picker">
                  <input type="file" accept="image/*" multiple disabled={photos.loading || !photos.data || photos.data.length >= 4} onChange={(e) => { const files = Array.from(e.target.files ?? []); const count = photos.data?.length; if (count === undefined) { setErrors(['Attendez le chargement de la galerie avant d’ajouter des images.']); setSelectedFiles([]); } else { const remaining = Math.max(0, 4 - count); if (files.length > remaining) { setErrors([remaining === 0 ? 'Ce lieu possède déjà 4 images.' : `Ce lieu possède déjà ${count} image(s) : ${remaining} ajout(s) maximum.`]); setSelectedFiles(files.slice(0, remaining)); } else { setErrors([]); setSelectedFiles(files); } } e.currentTarget.value = ''; }} />
                  <span className="photo-picker-icon">＋</span><b>Choisir des images</b><small>JPG, PNG ou WebP · 4 maximum à la fois</small>
                </label>
                {previews.length > 0 && <div className="photo-batch-grid">{previews.map(({ file, url }) => <div className="photo-batch-item" key={url}><img src={url} alt={file.name} /><span>{file.name}</span><button type="button" onClick={() => setSelectedFiles((items) => items.filter((item) => item !== file))} aria-label={`Retirer ${file.name}`}>×</button></div>)}</div>}
                <Field label="Crédit / auteur commun aux images"><input value={credit} onChange={(e) => setCredit(e.target.value)} /></Field>
                <label className="rights-check"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /> Je détiens les droits ou l’autorisation de publier ces images.</label>
                <button className="primary" disabled={busy || photos.loading || !photos.data || photos.data.length >= 4 || selectedFiles.length === 0} onClick={() => void upload()}>Envoyer {selectedFiles.length || ''} image(s)</button>
              </div>
              <p className="muted">Les images sont compressées automatiquement. Sans confirmation des droits, elles restent privées et ne sont pas visibles dans l’application. Enregistrez d’abord le lieu pour pouvoir envoyer sa galerie.</p>
            </>
          )}
        </div>
      )}
    </>
  );
}

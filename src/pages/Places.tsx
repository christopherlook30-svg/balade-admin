import { useEffect, useState } from 'react';
import { can } from '../lib/permissions.ts';
import { compressImage } from '../lib/image.ts';
import { parseLatLng, validatePlace, type PlaceForm } from '../lib/validate.ts';
import { publicUrl } from '../supabase.ts';
import { Errors, Field, Loading, check, errText, fmtDate, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Cat { id: number; label_fr: string }
interface Row { id: string; name: string; city: string; neighborhood: string | null; status: string; verification: string; is_demo: boolean; deleted_at: string | null; lat: number | null; lng: number | null; category_id: number | null; last_verified_at: string | null }
interface Photo { id: string; storage_path: string; credit: string | null; rights_confirmed: boolean; source_url?: string | null; license?: string | null; license_url?: string | null }
type Status = PlaceForm['status'];
const STATUS: Record<string, string> = { draft: 'Brouillon', pending: 'En attente', published: 'Publié', archived: 'Archivé' };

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
  const { sb, profile, toast } = useApp();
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

  if (editing) return <Editor f={editing} setF={setEditing} cats={cats.data ?? []} canWrite={canWrite} onClose={() => { setEditing(null); list.reload(); }} />;
  return (
    <>
      <h1>Lieux</h1>
      <div className="row">
        <input placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={st} onChange={(e) => setSt(e.target.value)}><option value="">Tous les états</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Filtrer les lieux incomplets" value={completeness} onChange={(e) => setCompleteness(e.target.value as typeof completeness)}><option value="all">Toutes les fiches</option><option value="missing-gps">Sans coordonnées GPS</option><option value="missing-category">Sans catégorie</option><option value="unverified">À vérifier</option></select>
        {can(profile.role, 'places.propose') && view === 'active' && <button className="primary" onClick={() => void open(null)}>+ Nouveau lieu</button>}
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
      <div className="card">
        {shown.length === 0 && !list.loading && <p className="muted">{view === 'trash' ? 'La corbeille est vide.' : 'Aucun lieu.'}</p>}
        {shown.map((r) => (
          <div className="item" key={r.id}>
            {canModerate && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggleSel(r.id)} aria-label={`Sélectionner ${r.name}`} style={{ flex: '0 0 auto' }} />}
            <div style={{ flex: 1 }}><b>{r.name}</b> {r.is_demo && <span className="badge">DÉMO</span>}<div className="muted">{r.neighborhood ?? '—'} · {r.city} · <span className="badge">{STATUS[r.status]}</span></div>
              <div className="row" style={{ gap: 5, marginTop: 5 }}>
                {(r.lat == null || r.lng == null) && <span className="badge badge-warn">GPS manquant</span>}
                {r.category_id == null && <span className="badge badge-warn">Catégorie manquante</span>}
                {r.verification !== 'verified' && <span className="badge">À vérifier</span>}
              </div></div>
            <div className="row" style={{ flex: '0 0 auto' }}>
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
  const { sb, profile } = useApp();
  const { run, busy } = useRun();
  const [errors, setErrors] = useState<string[]>([]);
  const set = <K extends keyof F>(k: K, v: F[K]) => setF({ ...f, [k]: v });
  const readOnly = !canWrite && f.id !== null && f.status !== 'draft' && f.status !== 'pending';
  const photos = useLoad(async () => (f.id ? ((must(await sb.from('place_photos').select('id,storage_path,credit,rights_confirmed,source_url,license,license_url').eq('place_id', f.id).order('sort')) as Photo[] | null) ?? []) : []), [f.id]);
  const [credit, setCredit] = useState('');
  const [rights, setRights] = useState(false);
  const photoKey = (photos.data ?? []).map((p) => p.storage_path).join('|');
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    const load = async () => {
      const entries = await Promise.all((photos.data ?? []).map(async (p) => {
        if (p.storage_path.startsWith('moderation/') || p.storage_path.startsWith('proposals/')) {
          const { data, error } = await sb.storage.from('proposal-photos').createSignedUrl(p.storage_path, 300);
          return [p.storage_path, error ? '' : data.signedUrl] as const;
        }
        return [p.storage_path, publicUrl(sb, 'place-photos', p.storage_path)] as const;
      }));
      if (!active) return;
      const next: Record<string, string> = {};
      for (const [path, value] of entries) if (value) next[path] = value;
      setPhotoUrls(next);
    };
    void load();
    return () => { active = false; };
  }, [photoKey, sb]);

  const save = async () => {
    const form = toForm(f);
    if (!canWrite) form.status = 'pending';
    const e = validatePlace(form);
    if (f.coords.trim() && !parseLatLng(f.coords)) e.push('Position illisible : collez « latitude, longitude » (copiée depuis Google Maps).');
    setErrors(e);
    if (e.length) return;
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
      setF({ ...f, id });
    }, 'Lieu enregistré');
  };
  const upload = async (file: File | undefined) => {
    if (!file || !f.id) return;
    await run(async () => {
      const blob = await compressImage(file);
      const thumb = await compressImage(file, 480, 0.7); // vignette légère pour les listes de l'app
      const name = crypto.randomUUID();
      const bucket = rights ? 'place-photos' : 'proposal-photos';
      const path = rights ? `${f.id}/${name}.jpg` : `moderation/${f.id}/${name}.jpg`;
      const thumbPath = path.replace(/\.jpg$/i, '_t.jpg');
      const uploaded: string[] = [];
      try {
        check(await sb.storage.from(bucket).upload(path, blob, { contentType: 'image/jpeg' }));
        uploaded.push(path);
        check(await sb.storage.from(bucket).upload(thumbPath, thumb, { contentType: 'image/jpeg' }));
        uploaded.push(thumbPath);
        check(await sb.from('place_photos').insert({ place_id: f.id, storage_path: path, credit: credit.trim() || null, rights_confirmed: rights, sort: (photos.data?.length ?? 0) }));
      } catch (error) {
        if (uploaded.length) await sb.storage.from(bucket).remove(uploaded);
        throw error;
      }
      photos.reload();
    }, rights ? 'Photo ajoutée et publiée' : 'Photo ajoutée en attente de confirmation des droits');
  };
  const removePhoto = (p: Photo) => run(async () => {
    const bucket = p.storage_path.startsWith('moderation/') || p.storage_path.startsWith('proposals/') ? 'proposal-photos' : 'place-photos';
    const paths = [p.storage_path];
    if (/\.jpg$/i.test(p.storage_path)) paths.push(p.storage_path.replace(/\.jpg$/i, '_t.jpg'));
    check(await sb.storage.from(bucket).remove(paths));
    check(await sb.from('place_photos').delete().eq('id', p.id));
    photos.reload();
  }, 'Photo supprimée');
  const togglePhoto = (p: Photo) => run(async () => {
    const isPrivate = p.storage_path.startsWith('moderation/') || p.storage_path.startsWith('proposals/');
    const ext = p.storage_path.split('.').pop()?.toLowerCase() || 'jpg';
    const hasJpegThumb = ext === 'jpg' || ext === 'jpeg';
    const thumbOf = (path: string) => path.replace(/\.(jpe?g)$/i, '_t.jpg');

    if (!p.rights_confirmed && isPrivate) {
      const source = await sb.storage.from('proposal-photos').download(p.storage_path);
      if (source.error || !source.data) throw new Error(source.error?.message ?? 'Photo privée introuvable.');
      const oldThumb = hasJpegThumb ? thumbOf(p.storage_path) : null;
      const thumbSource = oldThumb ? await sb.storage.from('proposal-photos').download(oldThumb) : null;
      const publicPath = `${f.id}/${crypto.randomUUID()}.${ext}`;
      const publicThumb = hasJpegThumb ? thumbOf(publicPath) : null;
      check(await sb.storage.from('place-photos').upload(publicPath, source.data, { contentType: source.data.type || 'image/jpeg' }));
      if (thumbSource?.data && publicThumb) {
        check(await sb.storage.from('place-photos').upload(publicThumb, thumbSource.data, { contentType: thumbSource.data.type || 'image/jpeg' }));
      }
      const updated = await sb.from('place_photos').update({ storage_path: publicPath, rights_confirmed: true }).eq('id', p.id);
      if (updated.error) {
        await sb.storage.from('place-photos').remove(publicThumb ? [publicPath, publicThumb] : [publicPath]);
        throw new Error(updated.error.message);
      }
      const oldFiles = oldThumb ? [p.storage_path, oldThumb] : [p.storage_path];
      const removed = await sb.storage.from('proposal-photos').remove(oldFiles);
      if (removed.error) console.warn('Nettoyage de la copie privée à terminer', removed.error);
    } else if (p.rights_confirmed && !isPrivate) {
      const source = await sb.storage.from('place-photos').download(p.storage_path);
      if (source.error || !source.data) throw new Error(source.error?.message ?? 'Photo publique introuvable.');
      const oldThumb = hasJpegThumb ? thumbOf(p.storage_path) : null;
      const thumbSource = oldThumb ? await sb.storage.from('place-photos').download(oldThumb) : null;
      const privatePath = `moderation/${f.id}/${crypto.randomUUID()}.${ext}`;
      const privateThumb = hasJpegThumb ? thumbOf(privatePath) : null;
      check(await sb.storage.from('proposal-photos').upload(privatePath, source.data, { contentType: source.data.type || 'image/jpeg' }));
      if (thumbSource?.data && privateThumb) {
        check(await sb.storage.from('proposal-photos').upload(privateThumb, thumbSource.data, { contentType: thumbSource.data.type || 'image/jpeg' }));
      }
      const updated = await sb.from('place_photos').update({ storage_path: privatePath, rights_confirmed: false }).eq('id', p.id);
      if (updated.error) {
        await sb.storage.from('proposal-photos').remove(privateThumb ? [privatePath, privateThumb] : [privatePath]);
        throw new Error(updated.error.message);
      }
      const oldFiles = oldThumb ? [p.storage_path, oldThumb] : [p.storage_path];
      const removed = await sb.storage.from('place-photos').remove(oldFiles);
      if (removed.error) {
        // Si la suppression publique échoue, restaure la référence et les fichiers publics.
        await sb.storage.from('place-photos').upload(p.storage_path, source.data, { contentType: source.data.type || 'image/jpeg', upsert: true });
        if (thumbSource?.data && oldThumb) {
          await sb.storage.from('place-photos').upload(oldThumb, thumbSource.data, { contentType: thumbSource.data.type || 'image/jpeg', upsert: true });
        }
        await sb.from('place_photos').update({ storage_path: p.storage_path, rights_confirmed: true }).eq('id', p.id);
        await sb.storage.from('proposal-photos').remove(privateThumb ? [privatePath, privateThumb] : [privatePath]);
        throw new Error('Impossible de masquer le fichier public ; les droits restent confirmés. Réessayez.');
      }
    } else {
      check(await sb.from('place_photos').update({ rights_confirmed: !p.rights_confirmed }).eq('id', p.id));
    }
    photos.reload();
  }, p.rights_confirmed ? 'Photo masquée : droits retirés' : 'Droits confirmés et photo publiée');
  const showPrice = f.basis === 'per_person' || f.basis === 'per_group';

  return (
    <>
      <p><button onClick={onClose}>← Retour à la liste</button></p>
      <h1>{f.id ? 'Modifier le lieu' : 'Nouveau lieu'}</h1>
      <div className="card">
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

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Prix</h2>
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
          <h2 style={{ marginTop: 0 }}>Publication</h2>
          <div className="row">
            <Field label="État"><select value={f.status} onChange={(e) => set('status', e.target.value as Status)}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Fiabilité des informations"><select value={f.verification} onChange={(e) => set('verification', e.target.value)}><option value="unverified">Non vérifiées</option><option value="declared">Déclaratives</option><option value="verified">Vérifiées</option></select></Field>
          </div>
          <p className="muted">Dernière vérification : {fmtDate(f.last_verified_at)}</p>
          <button onClick={() => setF({ ...f, last_verified_at: new Date().toISOString(), verification: 'verified' })}>Marquer vérifié aujourd'hui</button>
        </div>
      )}
      {!canWrite && <p className="muted">Votre lieu sera enregistré « en attente » : un administrateur le validera avant publication.</p>}
      <Errors list={errors} />
      <p><button className="primary" disabled={busy || readOnly} onClick={() => void save()}>Enregistrer</button></p>

      {canWrite && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Photos</h2>
          {!f.id ? <p className="muted">Enregistrez d'abord le lieu pour ajouter des photos.</p> : (
            <>
              <Loading s={photos} />
              {(photos.data ?? []).map((p) => (
                <div className="item" key={p.id}>
                  <div className="row" style={{ flexWrap: 'nowrap' }}><img className="thumb" src={photoUrls[p.storage_path] ?? ''} alt="" /><div className="muted">{p.credit ?? 'Sans crédit'}{p.license && ` · ${p.license}`}{p.source_url && <> · <a href={p.source_url} target="_blank" rel="noreferrer">source ↗</a></>}{p.license_url && <> · <a href={p.license_url} target="_blank" rel="noreferrer">licence ↗</a></>}<br />{p.rights_confirmed ? 'Droits confirmés' : 'Droits NON confirmés (photo masquée)'}</div></div>
                  <div className="row" style={{ flex: '0 0 auto' }}><button onClick={() => void togglePhoto(p)}>{p.rights_confirmed ? 'Retirer droits' : 'Confirmer droits'}</button><button className="danger" onClick={() => void removePhoto(p)}>Supprimer</button></div>
                </div>
              ))}
              <Field label="Crédit / auteur de la photo"><input value={credit} onChange={(e) => setCredit(e.target.value)} /></Field>
              <label><input type="checkbox" style={{ width: 'auto' }} checked={rights} onChange={(e) => setRights(e.target.checked)} /> Je détiens les droits (ou l'autorisation) de publier cette photo</label>
              <p><input type="file" accept="image/*" onChange={(e) => void upload(e.target.files?.[0])} /></p>
              <p className="muted">Les photos sont réduites automatiquement (1600 px) pour les connexions lentes. Sans droits confirmés, elles ne sont pas montrées au public.</p>
            </>
          )}
        </div>
      )}
    </>
  );
}

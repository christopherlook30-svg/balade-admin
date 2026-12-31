import { useEffect, useState } from 'react';
import { can } from '../lib/permissions.ts';
import { deleteActivity, moderationRow, updateActivity } from '../lib/moderation.ts';
import { Field, Loading, check, fmtDate, must, useApp, useLoad, useRun } from '../ui.tsx';

interface PlaceOption { id: string; name: string; city: string }
interface Activity {
  id: string; place_id: string; name: string; description: string | null; price_amount: number | null;
  price_currency: string; image_url: string | null; source_url: string | null; status: 'pending' | 'published' | 'rejected';
  reviewer_note: string | null; created_at: string;
}
type ActivityForm = { name: string; description: string; price: string; image: string; source: string };
const STATUS: Record<Activity['status'], string> = { pending: 'À valider', published: 'Publiée', rejected: 'Refusée' };
const empty = (): ActivityForm => ({ name: '', description: '', price: '', image: '', source: '' });

/** Gestion et modération des activités rattachées aux fiches de lieux existantes. */
export function Activities({ initialPlaceId = '' }: { initialPlaceId?: string } = {}) {
  const { sb, profile, toast } = useApp();
  const { run, busy } = useRun();
  const canWrite = can(profile.role, 'places.write');
  const places = useLoad(async () => (must(await sb.from('places').select('id,name,city').is('deleted_at', null).order('name')) as PlaceOption[] | null) ?? [], []);
  const [placeId, setPlaceId] = useState(initialPlaceId);
  useEffect(() => { if (initialPlaceId) setPlaceId(initialPlaceId); }, [initialPlaceId]);
  const [scope, setScope] = useState<'all' | Activity['status']>('all');
  const list = useLoad(async () => {
    let q = sb.from('place_activities').select('id,place_id,name,description,price_amount,price_currency,image_url,source_url,status,reviewer_note,created_at').order('created_at', { ascending: false });
    if (placeId) q = q.eq('place_id', placeId);
    if (scope !== 'all') q = q.eq('status', scope);
    return (must(await q) as Activity[] | null) ?? [];
  }, [placeId, scope]);
  const [form, setForm] = useState<ActivityForm>(empty());
  const [editing, setEditing] = useState<string | null>(null);

  const reset = () => { setEditing(null); setForm(empty()); };
  const edit = (a: Activity) => {
    setEditing(a.id);
    setPlaceId(a.place_id);
    setForm({ name: a.name, description: a.description ?? '', price: a.price_amount === null ? '' : String(a.price_amount), image: a.image_url ?? '', source: a.source_url ?? '' });
  };
  const save = () => run(async () => {
    if (!canWrite) throw new Error('Droits insuffisants.');
    if (!placeId) throw new Error('Choisissez un lieu.');
    if (!form.name.trim()) throw new Error('Le nom de l’activité est obligatoire.');
    const price = form.price.trim() ? Number(form.price) : null;
    if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Error('Le prix doit être un nombre positif ou vide.');
    // Le formulaire ne touche jamais au statut ni aux métadonnées de revue.
    const row = {
      place_id: placeId, name: form.name.trim(), description: form.description.trim() || null,
      price_amount: price, price_currency: 'XAF', image_url: form.image.trim() || null,
      source_url: form.source.trim() || null,
    };
    if (editing) await updateActivity(sb, row, editing, null, 'Aucune activité mise à jour : elle a peut-être été supprimée entre-temps.');
    else {
      const created = await sb.from('place_activities').insert({ ...row, status: 'pending', created_by: profile.id }).select('id');
      check(created);
      if (!created.data?.length) throw new Error('L’activité n’a pas été créée.');
    }
    reset(); list.reload();
  }, editing ? 'Activité mise à jour' : 'Activité ajoutée');

  const moderate = (a: Activity, status: Activity['status']) => {
    if (!canWrite) return toast('Droits insuffisants.', true);
    let note: string | null = null;
    if (status === 'rejected') {
      note = window.prompt(`Motif du refus de « ${a.name} » :`);
      if (note === null) return;
      if (!note.trim()) {
        window.alert('Le motif du refus est obligatoire.');
        return;
      }
    }
    void run(async () => {
      await updateActivity(sb, moderationRow(status, profile.id, note), a.id, a.status, 'Activité modifiée entre-temps par un autre compte : rechargez puis réessayez.');
      list.reload();
    }, status === 'published' ? 'Activité publiée' : status === 'rejected' ? 'Activité refusée' : 'Activité remise en attente');
  };
  const remove = (a: Activity) => {
    if (!canWrite) return toast('Droits insuffisants.', true);
    if (!window.confirm(`Supprimer l’activité « ${a.name} » ?`)) return;
    void run(async () => { await deleteActivity(sb, a.id); list.reload(); }, 'Activité supprimée');
  };

  return (
    <div className="content">
      <h1>Activités des lieux</h1>
      <p className="muted">Une activité appartient toujours à une fiche lieu existante. Elle ne crée ni lieu autonome ni marqueur sur la carte.</p>
      <div className="card">
        <h2>Filtrer les activités</h2>
        <Field label="Lieu">
          <select value={placeId} disabled={!!initialPlaceId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">Tous les lieux</option>
            {(places.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.city}</option>)}
          </select>
        </Field>
        <div className="row">
          {(['all', 'pending', 'published', 'rejected'] as const).map((s) => <button key={s} className={scope === s ? 'primary' : ''} onClick={() => setScope(s)}>{s === 'all' ? 'Toutes' : STATUS[s]}</button>)}
        </div>
      </div>
      {canWrite && <div className="card">
        <h2>{editing ? 'Modifier une activité' : 'Ajouter une activité'}</h2>
        <Field label="Lieu associé">
          <select value={placeId} disabled={!!initialPlaceId} onChange={(e) => setPlaceId(e.target.value)}>
            <option value="">Choisir un lieu existant</option>
            {(places.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.city}</option>)}
          </select>
        </Field>
        <Field label="Nom *"><input maxLength={120} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
        <Field label="Description (facultatif)"><textarea value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} /></Field>
        <Field label="Prix en FCFA (facultatif)"><input type="number" min="0" value={form.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} /></Field>
        <Field label="URL de l’image (facultatif)"><input type="url" value={form.image} onChange={(e) => setForm((f) => ({ ...f, image: e.target.value }))} /></Field>
        <Field label="Source (facultatif)"><input type="url" value={form.source} onChange={(e) => setForm((f) => ({ ...f, source: e.target.value }))} /></Field>
        <p className="muted">{editing ? 'La modification du contenu ne change pas le statut de modération.' : 'Toute nouvelle activité est créée en attente de validation.'}</p>
        <div className="row"><button className="primary" disabled={busy || !form.name.trim() || !placeId} onClick={() => void save()}>{editing ? 'Enregistrer les changements' : 'Ajouter l’activité'}</button>{editing && <button disabled={busy} onClick={reset}>Annuler</button>}</div>
      </div>}
      <Loading s={places} />
      <Loading s={list} />
      {!list.loading && (list.data ?? []).length === 0 && <p className="muted">Aucune activité dans cette sélection.</p>}
      {(list.data ?? []).map((a) => {
        const p = places.data?.find((x) => x.id === a.place_id);
        return <article className="card" key={a.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}><h3>{a.name}</h3><span className="badge">{STATUS[a.status]}</span></div>
          <p className="muted">{p ? `${p.name} · ${p.city}` : 'Lieu associé'} · {fmtDate(a.created_at)}</p>
          {a.description && <p>{a.description}</p>}
          {a.price_amount !== null && <p>{Number(a.price_amount).toLocaleString('fr-FR')} {a.price_currency}</p>}
          {a.image_url && <p><a href={a.image_url} target="_blank" rel="noreferrer">Voir l’image</a></p>}
          {a.reviewer_note && <p className="muted">Motif du refus : {a.reviewer_note}</p>}
          {canWrite && <div className="row">
            <button onClick={() => edit(a)}>Modifier</button>
            {a.status !== 'published' && <button className="primary" disabled={busy} onClick={() => void moderate(a, 'published')}>Publier</button>}
            {a.status !== 'rejected' && <button disabled={busy} onClick={() => void moderate(a, 'rejected')}>Refuser</button>}
            {a.status !== 'pending' && <button disabled={busy} onClick={() => void moderate(a, 'pending')}>Remettre en attente</button>}
            <button className="danger" disabled={busy} onClick={() => remove(a)}>Supprimer</button>
          </div>}
        </article>;
      })}
    </div>
  );
}

import { useState } from 'react';
import { isHexColor, PIN_COLORS, PIN_ICON_LABELS, PIN_ICONS } from '../lib/pinIcons.ts';
import { slugify } from '../lib/validate.ts';
import type { Role } from '../lib/permissions.ts';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Cat { id: number; slug: string; label_fr: string; sort: number; color: string | null; pin_icon: string | null }
const DEFAULT_COLOR = '#495057';

/** Aperçu du repère tel qu'il apparaît sur la carte de l'app : pastille de couleur, icône blanche. */
function PinPreview({ icon, color, size = 34 }: { icon: string | null; color: string | null; size?: number }) {
  return (
    <span style={{ display: 'inline-flex', width: size, height: size, borderRadius: '50%', background: color && isHexColor(color) ? color : DEFAULT_COLOR, alignItems: 'center', justifyContent: 'center', flex: '0 0 auto' }}>
      <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: PIN_ICONS[icon ?? 'pin'] ?? PIN_ICONS.pin! }} />
    </span>
  );
}

export function Categories() {
  const { sb } = useApp();
  const list = useLoad(async () => (must(await sb.from('categories').select('id,slug,label_fr,sort,color,pin_icon').order('sort')) as Cat[] | null) ?? [], []);
  const { run } = useRun();
  const [label, setLabel] = useState('');
  const [edit, setEdit] = useState<{ id: number; color: string; icon: string } | null>(null);
  const add = () => run(async () => {
    const slug = slugify(label);
    if (!slug) throw new Error('Nom invalide.');
    check(await sb.from('categories').insert({ slug, label_fr: label.trim(), sort: (list.data?.length ?? 0) + 1 }));
    setLabel('');
    list.reload();
  }, 'Catégorie ajoutée');
  const rename = (c: Cat) => {
    const v = window.prompt('Nouveau nom', c.label_fr);
    if (v && v.trim()) void run(async () => { check(await sb.from('categories').update({ label_fr: v.trim() }).eq('id', c.id)); list.reload(); }, 'Catégorie renommée');
  };
  const saveStyle = () => run(async () => {
    if (!edit) return;
    if (!isHexColor(edit.color)) throw new Error('Couleur invalide : format #RRGGBB.');
    if (!(edit.icon in PIN_ICONS)) throw new Error('Icône inconnue.');
    check(await sb.from('categories').update({ color: edit.color, pin_icon: edit.icon }).eq('id', edit.id));
    setEdit(null);
    list.reload();
  }, 'Style enregistré');
  const del = (c: Cat) => run(async () => { check(await sb.from('categories').delete().eq('id', c.id)); list.reload(); }, 'Catégorie supprimée');
  return (
    <>
      <h1>Catégories</h1>
      <div className="card row"><Field label="Nouvelle catégorie"><input value={label} onChange={(e) => setLabel(e.target.value)} /></Field><button className="primary" onClick={() => void add()}>Ajouter</button></div>
      <Loading s={list} />
      <div className="card">
        {(list.data ?? []).map((c) => (
          <div key={c.id}>
            <div className="item">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><PinPreview icon={c.pin_icon} color={c.color} /><span><b>{c.label_fr}</b> <span className="muted">({c.slug})</span></span></div>
              <div className="row" style={{ flex: '0 0 auto' }}>
                <button onClick={() => setEdit(edit?.id === c.id ? null : { id: c.id, color: c.color ?? DEFAULT_COLOR, icon: c.pin_icon ?? 'pin' })}>Style</button>
                <button onClick={() => rename(c)}>Renommer</button>
                <button className="danger" onClick={() => { if (window.confirm(`Supprimer « ${c.label_fr} » ?`)) void del(c); }}>Supprimer</button>
              </div>
            </div>
            {edit?.id === c.id && (
              <div style={{ padding: '4px 0 14px', display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><PinPreview icon={edit.icon} color={edit.color} size={52} /><span className="muted">Aperçu du repère sur la carte</span></div>
                <Field label="Icône">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {Object.keys(PIN_ICONS).map((k) => (
                      <button key={k} type="button" title={PIN_ICON_LABELS[k]} aria-label={PIN_ICON_LABELS[k]} aria-pressed={edit.icon === k} onClick={() => setEdit({ ...edit, icon: k })} style={{ padding: 4, borderRadius: 10, outline: edit.icon === k ? '2px solid var(--attn)' : 'none' }}>
                        <PinPreview icon={k} color={edit.color} size={34} />
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Couleur">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    {PIN_COLORS.map((k) => <button key={k} type="button" aria-label={k} aria-pressed={edit.color.toLowerCase() === k.toLowerCase()} onClick={() => setEdit({ ...edit, color: k })} style={{ width: 30, height: 30, borderRadius: '50%', background: k, border: '2px solid var(--surface)', outline: edit.color.toLowerCase() === k.toLowerCase() ? '2px solid var(--attn)' : '1px solid var(--line)', padding: 0 }} />)}
                    <input value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value.trim() })} maxLength={7} placeholder="#RRGGBB" style={{ width: 110 }} />
                  </div>
                </Field>
                <div className="row"><button className="primary" onClick={() => void saveStyle()}>Enregistrer le style</button><button onClick={() => setEdit(null)}>Annuler</button></div>
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="muted">Le style s'applique aux repères de la carte dès le prochain chargement de l'app. Une catégorie utilisée par des lieux ne peut pas être supprimée.</p>
    </>
  );
}

const UPDATE_SETTINGS = [
  { key: 'latest_version', label: "Dernière version de l’application", help: 'Format 1.2.3. Laisse vide si aucune mise à jour n’est annoncée.' },
  { key: 'download_url', label: 'Lien de téléchargement', help: 'Lien HTTPS de l’APK. Vide = aucun avertissement.' },
  { key: 'release_notes', label: 'Nouveautés', help: 'Texte affiché sous l’avertissement (200 caractères maximum).' },
] as const;

export function Settings() {
  const { sb } = useApp();
  const list = useLoad(async () => {
    const rows = (must(await sb.from('app_settings').select('key,value')) as { key: string; value: unknown }[] | null) ?? [];
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  }, []);
  const { run, busy } = useRun();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const value = (key: string) => key in draft ? draft[key] : String(list.data?.[key] ?? '');
  const dirty = Object.keys(draft).length > 0;
  const save = () => run(async () => {
    const rows = UPDATE_SETTINGS.map((s) => {
      const v = value(s.key).trim();
      if (s.key === 'latest_version' && v && !/^\\d+\\.\\d+\\.\\d+$/.test(v)) throw new Error('La version doit ressembler à 1.2.3.');
      if (s.key === 'download_url' && v && !/^https:\\/\\/\\S+$/i.test(v)) throw new Error('Le lien doit commencer par https://.');
      if (s.key === 'release_notes' && v.length > 200) throw new Error('Les nouveautés ne doivent pas dépasser 200 caractères.');
      return { key: s.key, value: v, updated_at: new Date().toISOString() };
    });
    check(await sb.from('app_settings').upsert(rows, { onConflict: 'key' }));
    setDraft({});
    list.reload();
  }, 'Informations de mise à jour enregistrées');
  return <>
    <h1>Mise à jour de l’application</h1>
    <p className="muted">Informations affichées dans Balade lorsqu’une nouvelle version est disponible.</p>
    <Loading s={list} />
    {list.data && <section className="card">
      {UPDATE_SETTINGS.map((s) => <div className="ad-setting" key={s.key}>
        <Field label={s.label}><input value={value(s.key)} onChange={(e) => setDraft((p) => ({ ...p, [s.key]: e.target.value }))} /></Field>
        <p className="muted">{s.help}</p>
      </div>)}
      <button className="primary" disabled={busy || !dirty} onClick={() => void save()}>Enregistrer</button>
    </section>}
  </>;
}

interface U { id: string; email: string | null; display_name: string | null; role: Role }
const ROLES: Record<Role, string> = { super_admin: 'Super administrateur', admin: 'Administrateur', moderator: 'Modérateur', creator: 'Créateur partenaire', user: 'Utilisateur (aucun accès)' };
export function Users() {
  const { sb, profile } = useApp();
  const [q, setQ] = useState('');
  const list = useLoad(async () => (must(await sb.from('profiles').select('id,email,display_name,role').order('created_at', { ascending: false }).limit(300)) as U[] | null) ?? [], []);
  const { run } = useRun();
  const change = (u: U, role: Role) => run(async () => { check(await sb.rpc('set_user_role', { p_user: u.id, p_role: role })); list.reload(); }, 'Rôle modifié');
  const shown = (list.data ?? []).filter((u) => !q || `${u.email ?? ''} ${u.display_name ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <h1>Utilisateurs</h1>
      <input placeholder="Rechercher par e-mail ou nom…" value={q} onChange={(e) => setQ(e.target.value)} />
      <Loading s={list} />
      <div className="card">
        {shown.map((u) => (
          <div className="item" key={u.id}>
            <div><b>{u.display_name ?? '—'}</b><div className="muted">{u.email ?? '—'}</div></div>
            <select value={u.role} disabled={u.id === profile.id} onChange={(e) => void change(u, e.target.value as Role)}>{(Object.keys(ROLES) as Role[]).map((r) => <option key={r} value={r}>{ROLES[r]}</option>)}</select>
          </div>
        ))}
      </div>
      <p className="muted">Les nouveaux comptes apparaissent ici après leur inscription (rôle « Utilisateur »). Seul un super administrateur peut changer un rôle.</p>
    </>
  );
}

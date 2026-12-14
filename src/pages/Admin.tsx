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

type SettingKind = 'bool' | 'int' | 'text';
interface SettingDef { key: string; label: string; kind: SettingKind; help: string }
const BALade_SETTINGS: SettingDef[] = [
  { key: 'banner_rotation_seconds', label: 'Durée avant de changer de bannière (secondes)', kind: 'int', help: 'Concerne uniquement les créations publicitaires que vous ajoutez dans « Publicités Balade ». Ce délai ne commande jamais les annonces Google AdMob.' },
];
const ADMOB_SETTINGS: SettingDef[] = [
  { key: 'admob_enabled', label: 'Activer Google AdMob', kind: 'bool', help: 'Autorise AdMob à fournir des annonces dans Balade. Les comptes Premium restent sans publicité.' },
  { key: 'admob_banner_enabled', label: 'Bannières AdMob', kind: 'bool', help: 'Active ou désactive uniquement les emplacements de bannières Google AdMob.' },
  { key: 'ads_test_mode', label: 'Mode test Google', kind: 'bool', help: 'Utilise les annonces de test Google au lieu des annonces commerciales. À désactiver uniquement lorsque la configuration de production est prête.' },
  { key: 'admob_banner_unit', label: 'Identifiant AdMob — bannière', kind: 'text', help: 'Identifiant du bloc de bannières fourni par AdMob. Vide = aucune bannière AdMob.' },
  { key: 'admob_interstitial_unit', label: 'Identifiant AdMob — plein écran', kind: 'text', help: 'Identifiant du bloc interstitiel fourni par AdMob. Vide = aucun plein écran AdMob.' },
];
const SHARED_SETTINGS: SettingDef[] = [
  { key: 'ads_enabled', label: 'Autoriser les publicités dans Balade', kind: 'bool', help: 'Interrupteur général. Désactivé, aucun système publicitaire ne s’affiche : ni les annonces Balade, ni AdMob.' },
  { key: 'popup_max_per_day', label: 'Pop-ups maximum par jour et par personne', kind: 'int', help: 'Limite commune de fréquence pour les annonces plein écran. Recommandation : 1.' },
  { key: 'popup_grace_days', label: 'Jours sans pop-up après l’installation', kind: 'int', help: 'Période de découverte avant la première annonce plein écran. Recommandation : 2.' },
  { key: 'popup_min_places_opened', label: 'Fiches de lieux ouvertes avant un pop-up', kind: 'int', help: 'Nombre minimum de fiches consultées avant une annonce plein écran. Recommandation : 2.' },
];
const OTHER_SETTINGS: SettingDef[] = [
  { key: 'latest_version', label: "Mise à jour de l'app : dernière version", kind: 'text', help: 'Format 1.2.3. Les utilisateurs ayant une version plus ancienne voient un avertissement.' },
  { key: 'download_url', label: 'Mise à jour : lien de téléchargement', kind: 'text', help: 'Lien https de l’APK. Vide = aucun avertissement.' },
  { key: 'release_notes', label: 'Mise à jour : nouveautés (200 caractères)', kind: 'text', help: 'Court texte affiché sous l’avertissement.' },
];
const SETTINGS = [...BALade_SETTINGS, ...ADMOB_SETTINGS, ...SHARED_SETTINGS, ...OTHER_SETTINGS];

function SettingsGroup({ title, description, settings, val, setDraft }: {
  title: string; description: string; settings: SettingDef[];
  val: (key: string) => unknown;
  setDraft: (key: string, value: unknown) => void;
}) {
  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>{title}</h2>
      <p className="muted">{description}</p>
      {settings.map((s) => (
        <div key={s.key} style={{ marginBottom: 14 }}>
          {s.kind === 'text'
            ? <Field label={s.label}><input value={String(val(s.key) ?? '')} onChange={(e) => setDraft(s.key, e.target.value)} /></Field>
            : s.kind === 'bool'
            ? <label><input type="checkbox" style={{ width: 'auto' }} checked={Boolean(val(s.key))} onChange={(e) => setDraft(s.key, e.target.checked)} /> <b>{s.label}</b></label>
            : <Field label={s.label}><input inputMode="numeric" value={String(val(s.key) ?? '')} onChange={(e) => setDraft(s.key, e.target.value)} /></Field>}
          <div className="muted">{s.help}</div>
        </div>
      ))}
    </section>
  );
}

export function Settings() {
  const { sb } = useApp();
  const list = useLoad(async () => {
    const rows = (must(await sb.from('app_settings').select('key,value')) as { key: string; value: unknown }[] | null) ?? [];
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  }, []);
  const { run } = useRun();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const val = (k: string) => (k in draft ? draft[k] : list.data?.[k]);
  const setValue = (key: string, value: unknown) => setDraft((current) => ({ ...current, [key]: value }));
  const save = () => run(async () => {
    for (const s of SETTINGS) {
      const v = val(s.key);
      if (v === undefined) continue;
      if (s.kind === 'text') {
        const t = String(v).trim();
        if (s.key === 'latest_version' && t !== '' && !/^\\d+\\.\\d+\\.\\d+$/.test(t)) throw new Error('La version doit ressembler à 1.2.3.');
        if (s.key === 'download_url' && t !== '' && !/^https:\\/\\/\\S+$/i.test(t)) throw new Error('Le lien de téléchargement doit commencer par https://');
        if (s.key.startsWith('admob_') && t !== '' && !/^ca-app-pub-\\d+\\/\\d+$/.test(t)) throw new Error('Identifiant AdMob invalide : vérifiez le format ca-app-pub-…/….');
        if (s.key === 'release_notes' && t.length > 200) throw new Error('Les nouveautés ne doivent pas dépasser 200 caractères.');
        check(await sb.from('app_settings').upsert({ key: s.key, value: t, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
        continue;
      }
      if (s.kind === 'int' && !(Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 1000)) throw new Error(`« ${s.label} » doit être un entier entre 0 et 1000.`);
      check(await sb.from('app_settings').upsert({ key: s.key, value: s.kind === 'int' ? Number(v) : Boolean(v), updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    }
    setDraft({});
    list.reload();
  }, 'Réglages enregistrés');
  return (
    <>
      <h1>Réglages</h1>
      <p className="muted">Les trois blocs publicitaires sont séparés : les annonces que vous créez dans Balade, Google AdMob et les règles communes de diffusion. Modifier un réglage AdMob ne modifie pas la rotation des créations Balade.</p>
      <Loading s={list} />
      {list.data && (
        <>
          <SettingsGroup title="Publicités Balade" description="Vos propres annonces : images, partenaires, textes, liens et emplacements se gèrent dans le menu « Publicités Balade ». Ici, vous réglez uniquement leur rotation." settings={BALade_SETTINGS} val={val} setDraft={setValue} />
          <SettingsGroup title="Google AdMob" description="Réglages réservés aux annonces servies par Google. AdMob gère lui-même le chargement et le renouvellement de ses bannières ; le délai de rotation Balade ne s’applique pas ici." settings={ADMOB_SETTINGS} val={val} setDraft={setValue} />
          <SettingsGroup title="Règles communes" description="Ces règles s’appliquent à l’ensemble des publicités. L’interrupteur général peut couper les deux systèmes." settings={SHARED_SETTINGS} val={val} setDraft={setValue} />
          <SettingsGroup title="Mise à jour de l’application" description="Informations de version affichées aux utilisateurs." settings={OTHER_SETTINGS} val={val} setDraft={setValue} />
          <p><button className="primary" onClick={() => void save()}>Enregistrer les réglages</button></p>
        </>
      )}
    </>
  );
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

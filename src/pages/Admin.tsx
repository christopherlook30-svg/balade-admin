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

type Setting = { key: string; label: string; kind: 'bool' | 'int' | 'text'; help: string; initial: boolean | number | string; group: string };
const SETTINGS: Setting[] = [
  { group: 'Général', key: 'ads_enabled', label: 'Annonces directes Balade activées', kind: 'bool', initial: true, help: 'Active ou désactive les annonces directes Balade (bandeau, pop-up et listes). AdMob se règle séparément ci-dessous. Les comptes Premium restent sans publicité directe.' },
  { group: 'Général', key: 'admob_enabled', label: 'AdMob activé', kind: 'bool', initial: true, help: 'Autorise les formats AdMob activés individuellement ci-dessous.' },
  { group: 'Général', key: 'ads_test_mode', label: 'Mode test AdMob', kind: 'bool', initial: true, help: 'Utilise les identifiants de test Google. Désactive-le uniquement après avoir renseigné tes identifiants de production.' },

  { group: 'Bandeau', key: 'admob_banner_enabled', label: 'Bandeau AdMob activé', kind: 'bool', initial: true, help: 'Autoriser le format Banner.' },
  { group: 'Bandeau', key: 'admob_banner_unit', label: 'Identifiant AdMob Banner', kind: 'text', initial: '', help: 'Identifiant ca-app-pub-… fourni par ton compte AdMob. Vide en mode production = désactivé.' },
  { group: 'Bandeau', key: 'banner_rotation_seconds', label: 'Rotation des annonces directes (secondes)', kind: 'int', initial: 10, help: 'Délai entre deux annonces dans le bandeau.' },
  { group: 'Bandeau', key: 'direct_banner_max_per_day', label: 'Maximum Banner direct Balade par jour', kind: 'int', initial: 100, help: 'Plafond réservé aux annonces directes Balade.' },
  { group: 'Bandeau', key: 'direct_banner_max_per_session', label: 'Maximum Banner direct Balade par session', kind: 'int', initial: 30, help: 'Plafond réservé aux annonces directes Balade.' },
  { group: 'Bandeau', key: 'admob_banner_max_per_day', label: 'Maximum Banner AdMob par jour', kind: 'int', initial: 100, help: 'Plafond indépendant des annonces directes Balade.' },
  { group: 'Bandeau', key: 'admob_banner_max_per_session', label: 'Maximum Banner AdMob par session', kind: 'int', initial: 30, help: 'Plafond indépendant des annonces directes Balade.' },

  { group: 'Pop-up', key: 'popup_max_per_day', label: 'Pop-ups par jour et appareil', kind: 'int', initial: 1, help: 'Limite individuelle du format Popup.' },
  { group: 'Pop-up', key: 'popup_max_per_session', label: 'Pop-ups par session', kind: 'int', initial: 1, help: 'Limite individuelle du format Popup.' },
  { group: 'Pop-up', key: 'popup_grace_days', label: 'Jours de grâce après installation', kind: 'int', initial: 2, help: 'Aucun pop-up pendant cette période après la première installation.' },
  { group: 'Pop-up', key: 'popup_min_places_opened', label: 'Fiches à ouvrir avant un pop-up', kind: 'int', initial: 2, help: 'Nombre de fiches consultées depuis le dernier pop-up.' },

  { group: 'Interstitial', key: 'admob_interstitial_enabled', label: 'Interstitial AdMob activé', kind: 'bool', initial: true, help: 'Autoriser les annonces plein écran classiques.' },
  { group: 'Interstitial', key: 'admob_interstitial_unit', label: 'Identifiant AdMob Interstitial', kind: 'text', initial: '', help: 'Identifiant de bloc publicitaire fourni par AdMob.' },
  { group: 'Interstitial', key: 'interstitial_max_per_day', label: 'Maximum Interstitial par jour', kind: 'int', initial: 1, help: 'Limite individuelle, en plus du plafond global plein écran.' },
  { group: 'Interstitial', key: 'interstitial_max_per_session', label: 'Maximum Interstitial par session', kind: 'int', initial: 1, help: 'Limite individuelle, en plus du plafond global plein écran.' },

  { group: 'App Open', key: 'admob_app_open_enabled', label: 'App Open activé', kind: 'bool', initial: false, help: 'Autoriser les annonces à l’ouverture ou au retour dans l’application.' },
  { group: 'App Open', key: 'admob_app_open_unit', label: 'Identifiant AdMob App Open', kind: 'text', initial: '', help: 'Identifiant de bloc App Open fourni par AdMob.' },
  { group: 'App Open', key: 'app_open_max_per_day', label: 'Maximum App Open par jour', kind: 'int', initial: 2, help: 'Limite individuelle, en plus du plafond global plein écran.' },
  { group: 'App Open', key: 'app_open_max_per_session', label: 'Maximum App Open par session', kind: 'int', initial: 1, help: 'Limite individuelle, en plus du plafond global plein écran.' },
  { group: 'App Open', key: 'app_open_grace_days', label: 'Jours de grâce App Open', kind: 'int', initial: 2, help: 'Délai après installation avant la première annonce App Open.' },
  { group: 'App Open', key: 'app_open_min_launches', label: 'Lancements minimum avant App Open', kind: 'int', initial: 3, help: 'Nombre de lancements avant autorisation.' },
  { group: 'App Open', key: 'app_open_cooldown_hours', label: 'Délai minimum entre App Open (heures)', kind: 'int', initial: 4, help: 'Temps minimum entre deux annonces App Open.' },

  { group: 'Native', key: 'admob_native_enabled', label: 'Native AdMob activé', kind: 'bool', initial: false, help: 'Autoriser les annonces natives dans les listes.' },
  { group: 'Native', key: 'admob_native_unit', label: 'Identifiant AdMob Native', kind: 'text', initial: '', help: 'Identifiant de bloc Native fourni par AdMob.' },
  { group: 'Native', key: 'native_every', label: 'Insérer une annonce après N fiches', kind: 'int', initial: 6, help: 'Fréquence d’insertion des annonces natives/directes.' },
  { group: 'Native', key: 'direct_native_max_per_day', label: 'Maximum Native direct Balade par jour', kind: 'int', initial: 20, help: 'Plafond réservé aux annonces directes Balade.' },
  { group: 'Native', key: 'direct_native_max_per_session', label: 'Maximum Native direct Balade par session', kind: 'int', initial: 10, help: 'Plafond réservé aux annonces directes Balade.' },
  { group: 'Native', key: 'admob_native_max_per_day', label: 'Maximum Native AdMob par jour', kind: 'int', initial: 20, help: 'Plafond indépendant des annonces directes Balade.' },
  { group: 'Native', key: 'admob_native_max_per_session', label: 'Maximum Native AdMob par session', kind: 'int', initial: 10, help: 'Plafond indépendant des annonces directes Balade.' },

  { group: 'Rewarded', key: 'admob_rewarded_enabled', label: 'Rewarded activé', kind: 'bool', initial: false, help: 'Autoriser les vidéos récompensées.' },
  { group: 'Rewarded', key: 'admob_rewarded_unit', label: 'Identifiant AdMob Rewarded', kind: 'text', initial: '', help: 'Identifiant de bloc Rewarded fourni par AdMob.' },
  { group: 'Rewarded', key: 'rewarded_daily_limit', label: 'Maximum Rewarded par jour', kind: 'int', initial: 3, help: 'Rewarded ne consomme pas le plafond global plein écran.' },
  { group: 'Rewarded', key: 'rewarded_session_limit', label: 'Maximum Rewarded par session', kind: 'int', initial: 3, help: 'Limite individuelle par session.' },

  { group: 'Rewarded Interstitial', key: 'admob_rewarded_interstitial_enabled', label: 'Rewarded Interstitial activé', kind: 'bool', initial: false, help: 'Autoriser le plein écran avec récompense et choix explicite de l’utilisateur.' },
  { group: 'Rewarded Interstitial', key: 'admob_rewarded_interstitial_unit', label: 'Identifiant AdMob Rewarded Interstitial', kind: 'text', initial: '', help: 'Identifiant de bloc fourni par AdMob.' },
  { group: 'Rewarded Interstitial', key: 'rewarded_interstitial_max_per_day', label: 'Maximum Rewarded Interstitial par jour', kind: 'int', initial: 1, help: 'Hors plafond global partagé.' },
  { group: 'Rewarded Interstitial', key: 'rewarded_interstitial_max_per_session', label: 'Maximum Rewarded Interstitial par session', kind: 'int', initial: 1, help: 'Limite individuelle par session.' },

  { group: 'Plafond global plein écran', key: 'fullscreen_global_max_per_day', label: 'Maximum global Popup + Interstitial + App Open par jour', kind: 'int', initial: 3, help: 'Plafond partagé par appareil. Rewarded et Rewarded Interstitial en sont exclus.' },
  { group: 'Plafond global plein écran', key: 'fullscreen_global_max_per_session', label: 'Maximum global plein écran par session', kind: 'int', initial: 1, help: 'Plafond partagé par session. Rewarded et Rewarded Interstitial en sont exclus.' },

  { group: 'Mise à jour de l’application', key: 'latest_version', label: 'Dernière version', kind: 'text', initial: '', help: 'Format 1.2.3. Laisse vide si aucune mise à jour n’est annoncée.' },
  { group: 'Mise à jour de l’application', key: 'download_url', label: 'Lien de téléchargement', kind: 'text', initial: '', help: 'Lien HTTPS de l’APK.' },
  { group: 'Mise à jour de l’application', key: 'release_notes', label: 'Nouveautés', kind: 'text', initial: '', help: '200 caractères maximum.' },
];

const LIMITS: Record<string, [number, number]> = {
  popup_max_per_day: [0, 20], popup_max_per_session: [0, 10],
  popup_grace_days: [0, 365], popup_min_places_opened: [0, 100],
  banner_rotation_seconds: [3, 120],
  direct_banner_max_per_day: [0, 1000], direct_banner_max_per_session: [0, 500],
  admob_banner_max_per_day: [0, 1000], admob_banner_max_per_session: [0, 500],
  interstitial_max_per_day: [0, 20], interstitial_max_per_session: [0, 10],
  app_open_max_per_day: [0, 20], app_open_max_per_session: [0, 10],
  app_open_grace_days: [0, 365], app_open_min_launches: [1, 100], app_open_cooldown_hours: [1, 24],
  native_every: [3, 20],
  direct_native_max_per_day: [0, 100], direct_native_max_per_session: [0, 50],
  admob_native_max_per_day: [0, 100], admob_native_max_per_session: [0, 50],
  rewarded_daily_limit: [0, 20], rewarded_session_limit: [0, 20],
  rewarded_interstitial_max_per_day: [0, 5], rewarded_interstitial_max_per_session: [0, 5],
  fullscreen_global_max_per_day: [0, 20], fullscreen_global_max_per_session: [0, 10],
};

export function Settings() {
  const { sb } = useApp();
  const list = useLoad(async () => {
    const rows = (must(await sb.from('app_settings').select('key,value')) as { key: string; value: unknown }[] | null) ?? [];
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  }, []);
  const { run } = useRun();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const val = (k: string) => {
    const setting = SETTINGS.find((s) => s.key === k);
    return k in draft ? draft[k] : (list.data?.[k] ?? setting?.initial);
  };
  const save = () => run(async () => {
    // Valider toute la saisie avant la moindre écriture pour éviter une sauvegarde partielle.
    const rows = SETTINGS.map((s) => {
      const v = val(s.key);
      if (s.kind === 'text') {
        const t = String(v ?? '').trim();
        if (s.key === 'latest_version' && t !== '' && !/^\d+\.\d+\.\d+$/.test(t)) throw new Error('La version doit ressembler à 1.2.3.');
        if (s.key === 'download_url' && t !== '' && !/^https:\/\/\S+$/i.test(t)) throw new Error('Le lien de téléchargement doit commencer par https://');
        if (s.key.startsWith('admob_') && s.key.endsWith('_unit') && t !== '' && !/^ca-app-pub-\d+\/\d+$/.test(t)) throw new Error('Identifiant AdMob invalide.');
        if (s.key === 'release_notes' && t.length > 200) throw new Error('Les nouveautés ne doivent pas dépasser 200 caractères.');
        return { key: s.key, value: t, updated_at: new Date().toISOString() };
      }
      if (s.kind === 'int') {
        const n = Number(v);
        const [min, max] = LIMITS[s.key] ?? [0, 0];
        if (!Number.isInteger(n) || n < min || n > max) throw new Error('« ' + s.label + ' » doit être un entier entre ' + min + ' et ' + max + '.');
        return { key: s.key, value: n, updated_at: new Date().toISOString() };
      }
      return { key: s.key, value: Boolean(v), updated_at: new Date().toISOString() };
    });
    check(await sb.from('app_settings').upsert(rows, { onConflict: 'key' }));
    setDraft({});
    list.reload();
  }, 'Réglages enregistrés');
  const groups = [...new Set(SETTINGS.map((s) => s.group))];
  return (
    <>
      <h1>Réglages</h1>
      <Loading s={list} />
      {list.data && groups.map((group) => (
        <section className="card" key={group}>
          <h2>{group}</h2>
          {SETTINGS.filter((s) => s.group === group).map((s) => (
            <div key={s.key} style={{ paddingBottom: 12 }}>
              {s.kind === 'text'
                ? <Field label={s.label}><input value={String(val(s.key) ?? '')} onChange={(e) => setDraft({ ...draft, [s.key]: e.target.value })} /></Field>
                : s.kind === 'bool'
                ? <label><input type="checkbox" style={{ width: 'auto' }} checked={Boolean(val(s.key))} onChange={(e) => setDraft({ ...draft, [s.key]: e.target.checked })} /> <b>{s.label}</b></label>
                : <Field label={s.label}><input inputMode="numeric" value={String(val(s.key) ?? '')} onChange={(e) => setDraft({ ...draft, [s.key]: e.target.value })} /></Field>}
              <div className="muted">{s.help}</div>
            </div>
          ))}
        </section>
      ))}
      {list.data && <p><button className="primary" onClick={() => void save()}>Enregistrer tous les réglages publicitaires</button></p>}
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

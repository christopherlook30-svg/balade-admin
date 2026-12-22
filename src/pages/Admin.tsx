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

const SETTINGS: { key: string; label: string; kind: 'bool' | 'int' | 'text'; help: string }[] = [
  { key: 'ads_enabled', label: 'Publicités directes Balade activées', kind: 'bool', help: 'Active ou coupe uniquement les annonces partenaires Balade. Google AdMob reste piloté séparément.' },
  { key: 'admob_enabled', label: 'AdMob activé', kind: 'bool', help: 'Active ou coupe les formats Google AdMob indépendamment des annonces directes Balade.' },
  { key: 'ads_test_mode', label: 'Mode test AdMob', kind: 'bool', help: 'Utilise les identifiants de test Google, même dans une build installée. À désactiver seulement après validation.' },
  { key: 'admob_banner_enabled', label: 'Autoriser les bannières AdMob', kind: 'bool', help: 'Bandeau adaptatif dans Découverte et Favoris.' },
  { key: 'admob_banner_unit', label: 'Identifiant AdMob · Bannière', kind: 'text', help: 'ca-app-pub-…/… ; vide = aucun bandeau AdMob.' },
  { key: 'banner_rotation_seconds', label: 'Rotation des bannières directes (secondes)', kind: 'int', help: 'Recommandé : 10 secondes.' },
  { key: 'admob_interstitial_enabled', label: 'Autoriser les interstitiels classiques', kind: 'bool', help: 'Plein écran à une transition naturelle, sous les limites ci-dessous.' },
  { key: 'admob_interstitial_unit', label: 'Identifiant AdMob · Interstitiel', kind: 'text', help: 'ca-app-pub-…/… ; identifiant distinct de la bannière.' },
  { key: 'popup_max_per_day', label: 'Interstitiels classiques maximum par jour', kind: 'int', help: 'Plafond quotidien par personne.' },
  { key: 'popup_max_per_session', label: 'Interstitiels classiques maximum par session', kind: 'int', help: 'Nombre maximum de pop-ups pendant une même session. Recommandé : 2.' },
  { key: 'popup_grace_days', label: 'Jours de grâce après installation', kind: 'int', help: 'Recommandé : 2 jours sans interstitiel.' },
  { key: 'popup_min_places_opened', label: 'Fiches de lieux ouvertes avant interstitiel', kind: 'int', help: 'Recommandé : 2 fiches.' },
  { key: 'admob_native_enabled', label: 'Autoriser les annonces natives AdMob', kind: 'bool', help: 'Affiche une carte publicitaire native entre les lieux si aucune annonce directe de liste ne prend cet emplacement.' },
  { key: 'admob_native_unit', label: 'Identifiant AdMob · Native', kind: 'text', help: 'Bloc Native Advanced créé dans AdMob.' },
  { key: 'native_every', label: 'Une annonce native toutes les X fiches', kind: 'int', help: 'Valeur recommandée : 6. Minimum 3 pour éviter de surcharger la liste.' },
  { key: 'admob_rewarded_enabled', label: 'Autoriser les vidéos récompensées', kind: 'bool', help: 'Format volontaire : l’utilisateur choisit de regarder la vidéo pour obtenir un bonus.' },
  { key: 'admob_rewarded_unit', label: 'Identifiant AdMob · Vidéo récompensée', kind: 'text', help: 'Bloc Rewarded distinct.' },
  { key: 'rewarded_daily_limit', label: 'Vidéos récompensées maximum par jour', kind: 'int', help: 'Limite par appareil/utilisateur à respecter dans le parcours de récompense.' },
  { key: 'admob_app_open_enabled', label: 'Autoriser App Open', kind: 'bool', help: 'Affichage uniquement sur écran de chargement ou retour au premier plan, jamais au milieu d’un écran en cours.' },
  { key: 'admob_app_open_unit', label: 'Identifiant AdMob · App Open', kind: 'text', help: 'Bloc App Open distinct.' },
  { key: 'app_open_grace_days', label: 'Jours de grâce avant App Open', kind: 'int', help: 'Recommandé : 2 jours après installation.' },
  { key: 'app_open_min_launches', label: 'Ouvertures minimum avant App Open', kind: 'int', help: 'Recommandé : 3 lancements.' },
  { key: 'app_open_cooldown_hours', label: 'Délai minimum entre App Open (heures)', kind: 'int', help: 'Recommandé : 4 heures.' },
  { key: 'admob_rewarded_interstitial_enabled', label: 'Autoriser les interstitiels récompensés', kind: 'bool', help: 'À une transition : écran explicatif avec récompense et choix Regarder / Passer avant toute diffusion.' },
  { key: 'admob_rewarded_interstitial_unit', label: 'Identifiant AdMob · Rewarded Interstitial', kind: 'text', help: 'Bloc Rewarded Interstitial distinct.' },
  { key: 'rewarded_interstitial_max_per_day', label: 'Rewarded Interstitial maximum par jour', kind: 'int', help: 'Recommandé : 1. La récompense ne doit être accordée qu’après le callback EARNED_REWARD.' },
  { key: 'latest_version', label: "Mise à jour de l'app : dernière version", kind: 'text', help: 'Format 1.2.3.' },
  { key: 'download_url', label: 'Mise à jour : lien de téléchargement', kind: 'text', help: 'Lien https de l’APK.' },
  { key: 'release_notes', label: 'Mise à jour : nouveautés', kind: 'text', help: '200 caractères maximum.' },
];
export function Settings() {
  const { sb } = useApp();
  const list = useLoad(async () => {
    const rows = (must(await sb.from('app_settings').select('key,value')) as { key: string; value: unknown }[] | null) ?? [];
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  }, []);
  const { run } = useRun();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const val = (k: string) => (k in draft ? draft[k] : list.data?.[k]);
  const save = () => run(async () => {
    for (const s of SETTINGS) {
      const v = val(s.key);
      if (v === undefined) continue;
      if (s.kind === 'text') {
        const t = String(v).trim();
        if (s.key.endsWith('_unit') && t !== '' && !/^ca-app-pub-\d+\/\d+$/.test(t)) throw new Error(`Identifiant invalide pour « ${s.label} ».`);
        if (s.key === 'latest_version' && !/^\d+\.\d+\.\d+$/.test(t)) throw new Error('La version doit ressembler à 1.2.3.');
        if (s.key === 'download_url' && t !== '' && !/^https:\/\/\S+$/i.test(t)) throw new Error('Le lien doit commencer par https://');
        if (s.key === 'release_notes' && t.length > 200) throw new Error('Les nouveautés ne doivent pas dépasser 200 caractères.');
        check(await sb.from('app_settings').upsert({ key: s.key, value: t, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
        continue;
      }
      if (s.kind === 'int' && (String(v).trim() === '' || !Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > 1000)) {
        throw new Error(`« ${s.label} » doit être un entier renseigné entre 0 et 1000.`);
      }
      const n = Number(v);
      check(await sb.from('app_settings').upsert({ key: s.key, value: s.kind === 'int' ? n : Boolean(v), updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    }
    setDraft({});
    list.reload();
  }, 'Réglages publicitaires enregistrés');
  const renderSettings = (items: typeof SETTINGS) => items.map((s) => (
    <div key={s.key} style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
      {s.kind === 'text'
        ? <Field label={s.label}><input value={String(val(s.key) ?? '')} onChange={(e) => setDraft({ ...draft, [s.key]: e.target.value })} /></Field>
        : s.kind === 'bool'
        ? <label><input type="checkbox" style={{ width: 'auto' }} checked={Boolean(val(s.key))} onChange={(e) => setDraft({ ...draft, [s.key]: e.target.checked })} /> <b>{s.label}</b></label>
        : <Field label={s.label}><input inputMode="numeric" value={String(val(s.key) ?? '')} onChange={(e) => setDraft({ ...draft, [s.key]: e.target.value })} /></Field>}
      <div className="muted">{s.help}</div>
    </div>
  ));
  const directSettings = SETTINGS.filter((s) => ['ads_enabled', 'banner_rotation_seconds'].includes(s.key));
  const admobSettings = SETTINGS.filter((s) => s.key.startsWith('admob_') || s.key === 'ads_test_mode'
    || ['native_every', 'app_open_grace_days', 'app_open_min_launches', 'app_open_cooldown_hours', 'rewarded_daily_limit', 'rewarded_interstitial_max_per_day'].includes(s.key));
  const sharedSettings = SETTINGS.filter((s) => s.key.startsWith('popup_'));
  const appSettings = SETTINGS.filter((s) => ['latest_version', 'download_url', 'release_notes'].includes(s.key));
  return (
    <>
      <h1>Réglages</h1>
      <Loading s={list} />
      {list.data && (
        <>
          <div className="card">
            <h2>Publicités Balade</h2>
            <p className="muted">Vos annonces partenaires et créations directes : images, textes, liens, lieux sponsorisés et rotation. Cette rubrique est indépendante des annonces Google.</p>
            {renderSettings(directSettings)}
          </div>
          <div className="card">
            <h2>Google AdMob</h2>
            <p className="muted">Formats et identifiants AdMob. Les identifiants des blocs sont distincts de l’App ID Android utilisé à la compilation.</p>
            {renderSettings(admobSettings)}
            <p className="muted">L’App ID Android (format ca-app-pub-…~…) est intégré à la compilation via la variable d’environnement EAS ADMOB_ANDROID_APP_ID. Une compilation Android de production est bloquée si cet App ID réel est absent. La page « Diagnostic publicitaire » dans Balade affiche l’App ID compilé.</p>
            <p className="muted">Unity Ads est intégré comme réseau de médiation AdMob sur Android. Pour cette intégration React Native Android, la documentation officielle de l’adaptateur natif Unity indique les formats Bannière, Native, Interstitiel et Rewarded, en Bidding ou Waterfall. App Open et Rewarded Interstitial restent servis par AdMob directement : ne configure pas Unity pour ces deux formats. Configure le Game ID et les placements dans Unity Dashboard, puis les groupes dans AdMob (Médiation). Ajoute Unity aux partenaires de consentement UMP et active le mode test Unity pendant les essais. Les identifiants Unity ne sont pas des blocs AdMob.</p>
          </div>
          <div className="card">
            <h2>Limites et fréquence</h2>
            <p className="muted">Ces règles encadrent les annonces plein écran Balade et évitent les interruptions pendant un itinéraire.</p>
            {renderSettings(sharedSettings)}
          </div>
          <div className="card">
            <h2>Mise à jour de l’application</h2>
            {renderSettings(appSettings)}
          </div>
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

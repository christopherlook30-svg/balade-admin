import { useState } from 'react';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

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


const AD_SETTINGS = SETTINGS.filter((s) => !['latest_version', 'download_url', 'release_notes'].includes(s.key));
const AD_GROUPS = [...new Set(AD_SETTINGS.map((s) => s.group))];

export function AdControls() {
  const { sb } = useApp();
  const list = useLoad(async () => {
    const rows = (must(await sb.from('app_settings').select('key,value')) as { key: string; value: unknown }[] | null) ?? [];
    return Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  }, []);
  const { run, busy } = useRun();
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const val = (key: string) => key in draft ? draft[key] : (list.data?.[key] ?? AD_SETTINGS.find((s) => s.key === key)?.initial);
  const dirty = Object.keys(draft).length > 0;

  const save = () => run(async () => {
    const rows = AD_SETTINGS.map((s) => {
      const v = val(s.key);
      if (s.kind === 'text') {
        const t = String(v ?? '').trim();
        if (s.key.startsWith('admob_') && s.key.endsWith('_unit') && t !== '' && !/^ca-app-pub-\\d+\\/\\d+$/.test(t)) {
          throw new Error('Identifiant AdMob invalide pour « ' + s.label + ' ».');
        }
        return { key: s.key, value: t, updated_at: new Date().toISOString() };
      }
      if (s.kind === 'int') {
        const n = Number(v);
        const [min, max] = LIMITS[s.key] ?? [0, 10000];
        if (!Number.isInteger(n) || n < min || n > max) {
          throw new Error('« ' + s.label + ' » doit être un entier entre ' + min + ' et ' + max + '.');
        }
        return { key: s.key, value: n, updated_at: new Date().toISOString() };
      }
      return { key: s.key, value: Boolean(v), updated_at: new Date().toISOString() };
    });
    check(await sb.from('app_settings').upsert(rows, { onConflict: 'key' }));
    setDraft({});
    list.reload();
  }, 'Réglages publicitaires enregistrés');

  return <>
    <h1>Publicité & monétisation</h1>
    <p className="muted">Les réglages sont regroupés par format. Les plafonds Balade direct et AdMob restent indépendants pour les bandeaux et les annonces natives ; le plafond plein écran est partagé selon les règles du moteur.</p>
    <Loading s={list} />
    {list.data && <>
      {AD_GROUPS.map((group) => <section className="card ad-settings-group" key={group}>
        <h2>{group}</h2>
        {AD_SETTINGS.filter((s) => s.group === group).map((s) => <div className="ad-setting" key={s.key}>
          {s.kind === 'text'
            ? <Field label={s.label}><input value={String(val(s.key) ?? '')} onChange={(e) => setDraft((p) => ({ ...p, [s.key]: e.target.value }))} placeholder={s.key.endsWith('_unit') ? 'ca-app-pub-…/…' : ''} /></Field>
            : s.kind === 'bool'
            ? <label className="ad-setting-toggle"><input type="checkbox" style={{ width: 'auto' }} checked={Boolean(val(s.key))} onChange={(e) => setDraft((p) => ({ ...p, [s.key]: e.target.checked }))} /> <b>{s.label}</b></label>
            : <Field label={s.label}><input inputMode="numeric" value={String(val(s.key) ?? '')} onChange={(e) => setDraft((p) => ({ ...p, [s.key]: e.target.value }))} /></Field>}
          <p className="muted">{s.help}</p>
        </div>)}
      </section>)}
      <div className="row ad-controls-actions">
        <button className="primary" disabled={busy || !dirty} onClick={() => void save()}>Enregistrer tous les réglages</button>
        <button disabled={busy || !dirty} onClick={() => setDraft({})}>Annuler les modifications</button>
      </div>
    </>}
  </>;
}

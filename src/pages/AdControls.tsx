import { useState } from 'react';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

type Setting = { key: string; value: unknown };
const CORE = [
  { key: 'ads_enabled', label: 'Publicités Balade activées', kind: 'boolean' },
  { key: 'popup_max_per_day', label: 'Pop-up · maximum par jour', kind: 'number', min: 0, max: 20 },
  { key: 'popup_grace_days', label: 'Délai après installation (jours)', kind: 'number', min: 0, max: 365 },
  { key: 'popup_min_places_opened', label: 'Lieux ouverts avant le premier pop-up', kind: 'number', min: 0, max: 100 },
  { key: 'banner_rotation_seconds', label: 'Rotation des bandeaux (secondes)', kind: 'number', min: 3, max: 120 },
  { key: 'admob_enabled', label: 'AdMob activé', kind: 'boolean' },
  { key: 'admob_banner_unit', label: 'AdMob · identifiant bandeau', kind: 'unit' },
  { key: 'admob_interstitial_unit', label: 'AdMob · identifiant interstitiel', kind: 'unit' },
] as const;
const QUOTA_KEY = /(quota|_max_per_(day|session)$|^direct_(banner|native)|^admob_(banner|native))/i;

export function AdControls() {
  const { sb } = useApp();
  const list = useLoad(async () => (must(await sb.from('app_settings').select('key,value').order('key')) as Setting[] | null) ?? [], []);
  const { run, busy } = useRun();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const value = (key: string) => key in draft ? draft[key] : String(list.data?.find((r) => r.key === key)?.value ?? '');
  const exists = (key: string) => !!list.data?.some((r) => r.key === key);
  const quotas = (list.data ?? []).filter((r) => QUOTA_KEY.test(r.key) && !CORE.some((x) => x.key === r.key));
  const dirty = Object.keys(draft).length > 0;

  const save = () => run(async () => {
    for (const key of Object.keys(draft)) {
      const raw = draft[key].trim();
      const spec = CORE.find((x) => x.key === key);
      const old = list.data?.find((r) => r.key === key)?.value;
      let next: unknown = raw;
      if (spec?.kind === 'boolean' || typeof old === 'boolean') {
        if (!['true', 'false'].includes(raw)) throw new Error('Valeur booléenne invalide : ' + key);
        next = raw === 'true';
      } else if (spec?.kind === 'number' || typeof old === 'number' || /_max_per_(day|session)$/.test(key)) {
        if (!/^\\d+$/.test(raw)) throw new Error('Entrez un nombre entier : ' + key);
        const n = Number(raw);
        if (spec?.kind === 'number' && ('min' in spec) && (n < spec.min || n > spec.max)) throw new Error(`Valeur autorisée : ${spec.min} à ${spec.max} pour ${key}`);
        if (n > 10000) throw new Error('Valeur trop élevée : ' + key);
        next = n;
      } else if (spec?.kind === 'unit' && raw && !/^ca-app-pub-\\d+\\/\\d+$/.test(raw)) {
        throw new Error('Identifiant AdMob invalide : ' + key);
      }
      check(await sb.from('app_settings').upsert({ key, value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    }
    setDraft({});
    list.reload();
  }, 'Réglages publicitaires enregistrés');

  const edit = (key: string, next: string) => setDraft((p) => ({ ...p, [key]: next }));
  const renderField = (spec: typeof CORE[number]) => <Field key={spec.key} label={spec.label}>
    {spec.kind === 'boolean'
      ? <select value={value(spec.key)} onChange={(e) => edit(spec.key, e.target.value)}><option value="true">Activé</option><option value="false">Désactivé</option></select>
      : <input inputMode={spec.kind === 'number' ? 'numeric' : 'text'} value={value(spec.key)} placeholder={spec.kind === 'unit' ? 'ca-app-pub-…/…' : ''} onChange={(e) => edit(spec.key, e.target.value)} />}
    {!exists(spec.key) && <small className="muted">Clé absente : elle sera créée à l’enregistrement. Cette clé est lue par le moteur Balade actuellement publié.</small>}
  </Field>;

  return <>
    <h1>Publicité & monétisation</h1>
    <p className="muted">Réglages centralisés de la publicité Balade et d’AdMob. Seules les clés réellement lues par la version publiée de l’application sont proposées ici.</p>
    <Loading s={list} />
    {list.data && <>
      <div className="card">
        <h2>Publicités Balade</h2>
        {CORE.filter((x) => !x.key.startsWith('admob_')).map(renderField)}
      </div>
      <div className="card">
        <h2>AdMob</h2>
        <p className="muted">La version actuellement publiée lit les identifiants du bandeau et de l’interstitiel. Les formats natif, récompensé, ouverture et interstitiel récompensé ne sont pas exposés comme réglages actifs tant que leur lecture n’est pas confirmée dans le code livré.</p>
        {CORE.filter((x) => x.key.startsWith('admob_')).map(renderField)}
      </div>
      <div className="card">
        <h2>Quotas avancés</h2>
        {quotas.length === 0
          ? <p className="muted">Aucune clé de quota avancé détectée dans app_settings. Les quotas du moteur serveur nécessitent leurs migrations et leur schéma dédiés.</p>
          : quotas.map((r) => <Field key={r.key} label={r.key.replaceAll('_', ' ')}><input value={value(r.key)} onChange={(e) => edit(r.key, e.target.value)} /><small className="muted">Clé existante dans app_settings</small></Field>)}
      </div>
      <div className="row ad-controls-actions">
        <button className="primary" disabled={busy || !dirty} onClick={() => void save()}>Enregistrer les réglages</button>
        <button disabled={!dirty || busy} onClick={() => setDraft({})}>Annuler les modifications</button>
      </div>
    </>}
  </>;
}

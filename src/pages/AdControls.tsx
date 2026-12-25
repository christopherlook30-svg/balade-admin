import { useState } from 'react';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

type Setting = { key: string; value: unknown };
const UNIT_KEYS = [
  ['admob_banner_unit', 'AdMob · Bandeau'],
  ['admob_interstitial_unit', 'AdMob · Interstitiel'],
  ['admob_native_unit', 'AdMob · Natif'],
  ['admob_rewarded_unit', 'AdMob · Récompensée'],
  ['admob_app_open_unit', 'AdMob · Ouverture de l’app'],
  ['admob_rewarded_interstitial_unit', 'AdMob · Interstitiel récompensé'],
] as const;
const label = (key: string) => ({
  popup_max_per_day: 'Pop-up · maximum par jour',
  popup_max_per_session: 'Pop-up · maximum par session',
  interstitial_max_per_day: 'Interstitiel · maximum par jour',
  interstitial_max_per_session: 'Interstitiel · maximum par session',
  app_open_max_per_day: 'Ouverture · maximum par jour',
  app_open_max_per_session: 'Ouverture · maximum par session',
  rewarded_max_per_day: 'Récompensée · maximum par jour',
  rewarded_max_per_session: 'Récompensée · maximum par session',
  rewarded_interstitial_max_per_day: 'Interstitiel récompensé · maximum par jour',
  rewarded_interstitial_max_per_session: 'Interstitiel récompensé · maximum par session',
}[key] ?? key.replaceAll('_', ' '));

export function AdControls() {
  const { sb } = useApp();
  const list = useLoad(async () => (must(await sb.from('app_settings').select('key,value').order('key')) as Setting[] | null) ?? [], []);
  const { run, busy } = useRun();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const value = (key: string) => key in draft ? draft[key] : String(list.data?.find((r) => r.key === key)?.value ?? '');
  const exists = (key: string) => !!list.data?.some((r) => r.key === key);
  const quotaRows = (list.data ?? []).filter((r) => /quota|_max_per_(day|session)$|^direct_(banner|native)/i.test(r.key));
  const save = () => run(async () => {
    const keys = [...UNIT_KEYS.map(([k]) => k).filter(exists), ...quotaRows.map((r) => r.key)];
    for (const key of keys) {
      if (!(key in draft)) continue;
      const raw = draft[key].trim();
      let next: unknown = raw;
      const old = list.data?.find((r) => r.key === key)?.value;
      if (typeof old === 'boolean') {
        if (!['true', 'false'].includes(raw)) throw new Error('Valeur booléenne invalide : ' + key);
        next = raw === 'true';
      } else if (typeof old === 'number' || /_max_per_(day|session)$/.test(key)) {
        if (!/^\d+$/.test(raw) || Number(raw) > 10000) throw new Error('Entrez un entier entre 0 et 10000 : ' + key);
        next = Number(raw);
      } else if (key.startsWith('admob_') && raw && !/^ca-app-pub-\d+\/\d+$/.test(raw)) {
        throw new Error('Identifiant AdMob invalide : ' + key);
      } else if (old !== null && typeof old === 'object') {
        try { next = JSON.parse(raw); } catch { throw new Error('JSON invalide : ' + key); }
      }
      check(await sb.from('app_settings').upsert({ key, value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    }
    setDraft({});
    list.reload();
  }, 'Contrôles publicitaires enregistrés');

  return <>
    <h1>Contrôle des publicités</h1>
    <p className="muted">Les paramètres sont lus depuis app_settings. Les champs de quotas affichés correspondent aux clés déjà présentes dans la base : aucune limite inconnue n’est inventée.</p>
    <Loading s={list} />
    {list.data && <>
      <div className="card">
        <h2>Identifiants AdMob</h2>
        {UNIT_KEYS.map(([key, title]) => <Field key={key} label={title}>
          <input value={value(key)} placeholder="ca-app-pub-…/…" onChange={(e) => setDraft((p) => ({ ...p, [key]: e.target.value }))} />
          {!exists(key) && <small className="muted">Clé absente de la base. Elle sera créée à l’enregistrement ; vérifiez que l’application la lit avant activation.</small>}
        </Field>)}
      </div>
      <div className="card">
        <h2>Quotas et plafonds</h2>
        {quotaRows.length === 0 && <p className="muted">Aucune clé de quota détectée dans app_settings. Les migrations de quotas doivent être appliquées sur le projet Supabase avant de pouvoir les régler ici.</p>}
        {quotaRows.map((r) => <Field key={r.key} label={label(r.key)}>
          <input value={value(r.key)} onChange={(e) => setDraft((p) => ({ ...p, [r.key]: e.target.value }))} />
          <small className="muted">{r.key}</small>
        </Field>)}
      </div>
      <div className="card">
        <h2>Répartition des formats</h2>
        <p className="muted">Les quotas Balade direct et AdMob doivent rester distincts pour les bandeaux et les annonces natives. Les plafonds plein écran peuvent être partagés selon la règle du moteur publicitaire.</p>
        <p className="muted">Clés de quotas détectées : {quotaRows.length} · Identifiants déjà configurés : {UNIT_KEYS.filter(([k]) => exists(k)).length}/6</p>
      </div>
      <button className="primary" disabled={busy || Object.keys(draft).length === 0} onClick={() => void save()}>Enregistrer les contrôles</button>
    </>}
  </>;
}

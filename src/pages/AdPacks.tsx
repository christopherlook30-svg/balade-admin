import { useState } from 'react';
import { Field, Loading, check, must, useApp, useLoad, useRun } from '../ui.tsx';

interface Pack {
  id: string; label: string; description: string | null; days: number; price: number; currency: string;
  banner: boolean; popups_per_day: number; sponsored_list: boolean; map_pin: boolean; highlight: string | null; active: boolean; sort: number;
}
const BOX = { width: 'auto', minHeight: 0 } as const;
const EMPTY: Pack = { id: '', label: '', description: '', days: 7, price: 0, currency: 'XAF', banner: true, popups_per_day: 0, sponsored_list: true, map_pin: false, highlight: '', active: false, sort: 10 };

/** Grille des packs d'annonces : ce que contient chaque pack, sa durée et son prix. Les commerçants ne voient que les packs actifs. */
export function AdPacks() {
  const { sb } = useApp();
  const { run } = useRun();
  const list = useLoad(async () => (must(await sb.from('ad_packs').select('*').order('sort')) as Pack[] | null) ?? [], []);
  const cap = useLoad(async () => (must(await sb.from('app_settings').select('value').eq('key', 'popup_max_per_day').maybeSingle()) as { value: unknown } | null)?.value ?? null, []);
  const [drafts, setDrafts] = useState<Record<string, Partial<Pack>>>({});
  const [neu, setNeu] = useState<Pack>(EMPTY);
  const val = <K extends keyof Pack>(p: Pack, k: K): Pack[K] => ((drafts[p.id] as Partial<Pack> | undefined)?.[k] ?? p[k]) as Pack[K];
  const edit = (id: string, patch: Partial<Pack>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = (p: Pack) => run(async () => {
    const d = drafts[p.id] ?? {};
    const body = { ...d, ...(d.days !== undefined ? { days: Number(d.days) } : {}), ...(d.price !== undefined ? { price: Number(d.price) } : {}), ...(d.popups_per_day !== undefined ? { popups_per_day: Number(d.popups_per_day) } : {}), ...(d.sort !== undefined ? { sort: Number(d.sort) } : {}) };
    check(await sb.from('ad_packs').update(body).eq('id', p.id));
    setDrafts((x) => { const n = { ...x }; delete n[p.id]; return n; });
    list.reload();
  }, 'Pack enregistré');
  const create = () => run(async () => {
    check(await sb.from('ad_packs').insert({ ...neu, description: neu.description || null, highlight: neu.highlight || null }));
    setNeu(EMPTY); list.reload();
  }, 'Pack créé (masqué : activez-le quand il est prêt)');

  const fields = (p: Pack, on: (k: keyof Pack, v: unknown) => void, get: <K extends keyof Pack>(k: K) => Pack[K]) => (
    <>
      <Field label="Nom"><input value={get('label')} maxLength={60} onChange={(e) => on('label', e.target.value)} /></Field>
      <Field label="Description (facultatif)"><input value={get('description') ?? ''} maxLength={300} onChange={(e) => on('description', e.target.value)} /></Field>
      <div className="row">
        <Field label="Durée (jours)"><input type="number" min={1} max={365} value={get('days')} onChange={(e) => on('days', e.target.value)} /></Field>
        <Field label="Prix (FCFA)"><input type="number" min={0} value={get('price')} onChange={(e) => on('price', e.target.value)} /></Field>
        <Field label="Pop-ups par jour (jusqu'à)"><input type="number" min={0} max={5} value={get('popups_per_day')} onChange={(e) => on('popups_per_day', e.target.value)} /></Field>
        <Field label="Ordre"><input type="number" value={get('sort')} onChange={(e) => on('sort', e.target.value)} /></Field>
      </div>
      <div className="row">
        <label><input type="checkbox" style={BOX} checked={get('banner')} onChange={(e) => on('banner', e.target.checked)} /> Bannière</label>
        <label><input type="checkbox" style={BOX} checked={get('sponsored_list')} onChange={(e) => on('sponsored_list', e.target.checked)} /> Lieu mis en avant dans les listes</label>
        <label><input type="checkbox" style={BOX} checked={get('map_pin')} onChange={(e) => on('map_pin', e.target.checked)} /> Repère mis en avant sur la carte</label>
      </div>
      <Field label="Mention (ex. Populaire, facultatif)"><input value={get('highlight') ?? ''} maxLength={30} onChange={(e) => on('highlight', e.target.value)} /></Field>
      <span className="muted" style={{ display: 'none' }}>{p.id}</span>
    </>
  );

  return (
    <div className="content">
      <h1>Packs d’annonces</h1>
      <p className="muted">Les commerçants choisissent un pack, rédigent leur annonce, puis vous la validez et enregistrez leur paiement. Les pop-ups sont toujours « jusqu’à » : le plafond global actuel est de {String(cap.data ?? '1')} par jour (réglage popup_max_per_day) et les règles de fréquence de l’application priment.</p>
      <Loading s={list} />
      {(list.data ?? []).map((p) => (
        <div className="card" key={p.id}>
          <div className="row" style={{ justifyContent: 'space-between' }}><b>{p.id}</b><label><input type="checkbox" style={BOX} checked={val(p, 'active')} onChange={(e) => edit(p.id, { active: e.target.checked })} /> Visible par les commerçants</label></div>
          {fields(p, (k, v) => edit(p.id, { [k]: v } as Partial<Pack>), (k) => val(p, k))}
          <button className="primary" disabled={!drafts[p.id]} onClick={() => void save(p)}>Enregistrer</button>
        </div>
      ))}
      <h2>Nouveau pack</h2>
      <div className="card">
        <Field label="Identifiant (lettres minuscules, chiffres, _)"><input value={neu.id} maxLength={40} onChange={(e) => setNeu({ ...neu, id: e.target.value.toLowerCase() })} /></Field>
        {fields(neu, (k, v) => setNeu({ ...neu, [k]: v } as Pack), (k) => neu[k])}
        <button className="primary" disabled={!neu.id || !neu.label} onClick={() => void create()}>Créer le pack</button>
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { parseCsv } from '../lib/import/csv.ts';
import { parseXlsx } from '../lib/import/xlsx.ts';
import { canImport, defaultSelected, licenseDuties, effectiveVerif, parseNumber, photoCheck, photoState, photoToUpload, stateBadges, prepareAll, rowsFromTable, runImport, toInsert, type Cat, type Existing, type ImportRow, type PhotoCand, type Report, type Verif } from '../lib/import/model.ts';
import { collect, fetchCommons, searchCommons, KINDS, OVERPASS_LIMIT, type Kind } from '../lib/import/sources.ts';
import { Errors, Field, errText, must, useApp } from '../ui.tsx';

const VERIF: Record<Verif, string> = { verified: 'Vérifié', to_check: 'À vérifier', rejected: 'Rejeté' };
const TEMPLATE = 'nom;description;categorie;pays;ville;quartier;adresse;latitude;longitude;horaires;telephone;site;source;source_ref;statut;photo_url;photo_source;photo_auteur;photo_licence;photo_licence_url;photo_autorisation;photo_autorisation_note\n';

export function Import() {
  const { sb, profile } = useApp();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [cats, setCats] = useState<Cat[]>([]);
  const [existing, setExisting] = useState<Existing[]>([]);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [fv, setFv] = useState('');
  const [fd, setFd] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [errs, setErrs] = useState<string[]>([]);
  const [info, setInfo] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [createdPlaceIds, setCreatedPlaceIds] = useState<Record<string, string>>({});
  const [country, setCountry] = useState('République du Congo');
  const [city, setCity] = useState('Brazzaville');
  const [kind, setKind] = useState<Kind>('all');

  const prepared = useMemo(() => prepareAll(rows, cats, existing), [rows, cats, existing]);
  const patch = (key: string, p: Partial<ImportRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const load = async (list: ImportRow[]) => {
    if (list.length === 0) throw new Error('Aucune ligne exploitable.');
    const cs = (must(await sb.from('categories').select('id,slug,label_fr').order('sort')) as Cat[] | null) ?? [];
    const ex: Existing[] = [];
    for (let from = 0; ; from += 1000) {
      const r = (must(await sb.from('places').select('id,name,city,address,lat,lng,import_ref').range(from, from + 999)) as Existing[] | null) ?? [];
      ex.push(...r);
      if (r.length < 1000) break;
    }
    setCats(cs); setExisting(ex); setRows(list); setReport(null); setCreatedPlaceIds({});
    setSel(Object.fromEntries(prepareAll(list, cs, ex).map((p) => [p.row.key, defaultSelected(p)])));
    setStep(2);
  };
  const guard = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErrs([]); setInfo('');
    try { await fn(); } catch (e) { const m = errText(e); setErrs([m.includes('import_ref') ? 'La migration 0010_import_lieux.sql n’est pas appliquée sur Supabase.' : m]); } finally { setBusy(''); }
  };

  const onFile = (f: File | undefined) => f && guard('Lecture du fichier…', async () => {
    const table = /\.xlsx$/i.test(f.name) ? await parseXlsx(await f.arrayBuffer()) : parseCsv(await f.text());
    await load(rowsFromTable(table));
  });
  const onCollect = () => guard('Recherche en cours (peut prendre une minute)…', async () => {
    const { rows: found, truncated } = await collect(city.trim(), country.trim(), kind);
    if (found.length === 0) throw new Error('Aucun lieu nommé trouvé dans cette zone avec ces critères. Ce n’est pas une preuve d’absence : OpenStreetMap peut être incomplet.');
    const files = [...new Set(found.map((r) => r.commonsFile).filter((x): x is string => !!x))];
    let photos = new Map<string, PhotoCand>();
    try { photos = await fetchCommons(files); } catch { setInfo('Photos Wikimedia Commons indisponibles pour le moment : fiches chargées sans photo.'); }
    const list: ImportRow[] = [];
    let searchedPhotos = 0;
    for (const r of found) {
      let photo = r.commonsFile ? (photos.get(r.commonsFile) ?? null) : null;
      // Quand OSM ne fournit aucun fichier Commons, chercher une suggestion par nom.
      // La photo reste toujours à examiner et nécessite une acceptation manuelle.
      if (!photo && !r.commonsFile && searchedPhotos < 20) {
        searchedPhotos++;
        try { photo = await searchCommons(r.name); } catch { /* la fiche reste importable sans photo */ }
      }
      list.push({ ...r, photo });
    }
    await load(list);
    const suggested = list.filter((r) => r.photo !== null).length;
    setInfo(`${list.length} lieu(x) trouvé(s) dans OpenStreetMap · ${suggested} photo(s) proposée(s) (à examiner manuellement)${truncated ? ` — résultats limités à ${OVERPASS_LIMIT} : la collecte n’est PAS exhaustive` : ' — la collecte reste non exhaustive (dépend des contributions OSM)'}.`);
  });

  const shown = prepared.filter((p) => (!fv || effectiveVerif(p.row) === fv) && (!fd || (fd === 'err' ? p.issues.errors.length > 0 : p.dup.level === fd)));
  const chosen = prepared.filter((p) => sel[p.row.key]);

  const addPhoto = async (placeId: string, ph: PhotoCand) => {
    // Le téléchargement distant et l'enregistrement sont réalisés côté serveur :
    // cela évite les blocages CORS des hébergeurs d'images dans le navigateur.
    const { data, error } = await sb.functions.invoke('import-place-photo', {
      body: {
        placeId,
        imageUrl: ph.url,
        sourceUrl: ph.source,
        author: ph.author,
        license: ph.license,
        licenseUrl: ph.licenseUrl,
        permissionConfirmed: ph.permissionConfirmed === true,
        permissionNote: ph.permissionNote ?? null,
      },
    });
    if (error) {
      // Supabase renvoie une FunctionsHttpError dont context contient la réponse HTTP
      // de l'Edge Function. Lire son JSON permet d'afficher la vraie cause (hôte refusé,
      // licence invalide, Storage, etc.) au lieu du message générique « non-2xx ».
      let reason = error.message;
      const response = (error as typeof error & { context?: Response }).context;
      if (response) {
        try {
          const payload = await response.clone().json() as { error?: string; message?: string };
          reason = payload.error || payload.message || reason;
        } catch { /* réponse non JSON : conserver le message SDK */ }
      }
      throw new Error(`Transfert photo impossible : ${reason}`);
    }
    if (!data?.ok || !data?.storagePath) throw new Error(data?.error || 'Le serveur n’a pas confirmé l’enregistrement de la photo.');
  };
  const doImport = () => guard('Importation en cours…', async () => {
    const ids: Record<string, string> = {};
    const rep = await runImport(chosen, async (p) => {
      const ins = must(await sb.from('places').insert(toInsert(p.row, profile.id)).select('id').single()) as { id: string };
      ids[p.row.key] = ins.id;
      const notes: string[] = [];
      const pr = await sb.from('price_ranges').upsert({ place_id: ins.id, basis: 'unknown', extra_fees: 0, currency: 'XAF' }, { onConflict: 'place_id' });
      if (pr.error) notes.push('Prix non initialisé : ' + pr.error.message);
      const up = photoToUpload(p.row);
      if (up) { try { await addPhoto(ins.id, up); notes.push('Photo ajoutée, droits NON confirmés : à valider dans « Lieux »'); } catch (e) { notes.push('Photo non ajoutée : ' + errText(e)); } }
      else notes.push(!p.row.photo ? 'Photo à trouver' : photoState(p.row) === 'review' ? 'Photo non téléversée (restée « à examiner »)' : 'Photo non téléversée (refusée ou non conforme)');
      return notes;
    });
    setCreatedPlaceIds(ids);
    setReport(rep); setStep(3);
  });

  const retryPhoto = (key: string) => guard('Transfert de la photo en cours…', async () => {
    const placeId = createdPlaceIds[key];
    const item = prepared.find((p) => p.row.key === key);
    const photo = item ? photoToUpload(item.row) : null;
    if (!placeId || !photo) throw new Error('Cette photo n’est plus admissible au transfert. Revenez à la prévisualisation pour vérifier son acceptation et ses droits.');
    const existing = must(await sb.from('place_photos').select('id').eq('place_id', placeId).eq('source_url', photo.source).maybeSingle()) as { id: string } | null;
    if (!existing) await addPhoto(placeId, photo);
    setReport((current) => current ? {
      ...current,
      imported: current.imported.map((entry) => entry.key !== key ? entry : {
        ...entry,
        notes: [...entry.notes.filter((note) => !note.startsWith('Photo non ajoutée')),
          existing ? 'Photo déjà transférée : aucun doublon créé.' : 'Photo ajoutée, droits NON confirmés : à valider dans « Lieux »'],
      }),
    } : current);
  });

  return (
    <>
      <h1>Importation de lieux</h1>
      <p className="muted">Étape {step}/3 · {step === 1 ? 'Préparation et collecte' : step === 2 ? 'Prévisualisation et validation' : 'Bilan'} · Les lieux importés sont toujours enregistrés en <b>brouillon</b> : rien n’est publié automatiquement.</p>
      {busy && <p className="muted">{busy}</p>}
      <Errors list={errs} />
      {info && <p className="muted">{info}</p>}

      {step === 1 && (
        <>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Importer un fichier</h2>
            <p className="muted">CSV ou Excel (.xlsx), première ligne = titres de colonnes (« nom » obligatoire). <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(TEMPLATE)} download="modele-import-lieux.csv">Télécharger le modèle vide</a></p>
            <input type="file" accept=".csv,.xlsx,text/csv" disabled={!!busy} onChange={(e) => void onFile(e.target.files?.[0])} />
          </div>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Collecter des lieux d’une destination</h2>
            <div className="row">
              <Field label="Pays"><input value={country} onChange={(e) => setCountry(e.target.value)} /></Field>
              <Field label="Ville"><input value={city} onChange={(e) => setCity(e.target.value)} /></Field>
              <Field label="Type"><select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            </div>
            <p className="muted">Source : OpenStreetMap (existence, coordonnées), Wikidata et Wikimedia Commons (photos sous licence libre). Rien n’est inventé : un champ inconnu reste vide. Cette recherche n’est jamais exhaustive.</p>
            <button className="primary" disabled={!!busy || !city.trim() || !country.trim()} onClick={() => void onCollect()}>Rechercher</button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <div className="import-filters">
            <div className="import-filter-fields">
              <Field label="Vérification"><select value={fv} onChange={(e) => setFv(e.target.value)}><option value="">Toutes vérifications</option>{Object.entries(VERIF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Doublons"><select value={fd} onChange={(e) => setFd(e.target.value)}><option value="">Tous les doublons</option><option value="none">Aucun doublon</option><option value="possible">Doublon possible</option><option value="sure">Doublon certain</option><option value="err">Avec erreurs</option></select></Field>
            </div>
            <div className="import-bulk-actions">
              <button onClick={() => setSel(Object.fromEntries(prepared.map((p) => [p.row.key, defaultSelected(p)])))}>Sélection conseillée</button>
              <button onClick={() => setSel(Object.fromEntries(prepared.map((p) => [p.row.key, canImport(p)])))}>Tout sélectionner (importables)</button>
              <button onClick={() => setSel({})}>Tout désélectionner</button>
            </div>
          </div>
          <p className="muted">{prepared.length} fiche(s) · {chosen.length} sélectionnée(s). Seules les fiches « Prêt à importer » sont cochées par défaut (aucune fiche issue d’OpenStreetMap seul n’est vérifiée automatiquement) ; « Rejeté » et les doublons certains ne peuvent pas être importés.</p>
          <div className="import-cards">
            {shown.map((p) => <ImportMobileCard key={p.row.key} p={p} ok={canImport(p)} checked={!!sel[p.row.key]} cats={cats} me={profile.email ?? profile.id} onCheck={(v) => setSel({ ...sel, [p.row.key]: v })} onPatch={(x) => patch(p.row.key, x)} />)}
            {shown.length === 0 && <p className="muted">Aucune fiche pour ce filtre.</p>}
          </div>
          <div className="card hscroll import-table">
            <table className="tbl">
              <thead><tr><th /><th>Nom</th><th>Catégorie</th><th>Ville</th><th>Adresse</th><th>GPS</th><th>Photo</th><th>Sources</th><th>Vérif.</th><th>Doublon</th><th>Erreurs</th><th /></tr></thead>
              <tbody>
                {shown.map((p) => {
                  const r = p.row, ok = canImport(p);
                  return (
                    <RowView key={r.key} p={p} ok={ok} me={profile.email ?? profile.id} checked={!!sel[r.key]} open={open === r.key} cats={cats}
                      onCheck={(v) => setSel({ ...sel, [r.key]: v })} onOpen={() => setOpen(open === r.key ? null : r.key)} onPatch={(x) => patch(r.key, x)} />
                  );
                })}
              </tbody>
            </table>
            {shown.length === 0 && <p className="muted">Aucune fiche pour ce filtre.</p>}
          </div>
          <div className="row import-footer-actions">
            <button onClick={() => setStep(1)}>← Autre source</button>
            <button className="primary" disabled={!!busy || chosen.length === 0} onClick={() => void doImport()}>Importer {chosen.length} fiche(s) en brouillon</button>
          </div>
        </>
      )}

      {step === 3 && report && (
        <>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Bilan</h2>
            <p><b>{report.imported.length}</b> importé(s) · <b>{report.skipped.length}</b> ignoré(s) · <b>{report.errors.length}</b> en erreur</p>
            {report.errors.map((x) => <p className="err" key={x.key}>• {x.name} : {x.message}</p>)}
            {report.skipped.map((x) => <p className="muted" key={x.key}>• {x.name} ignoré : {x.reason}</p>)}
            {report.imported.map((x) => {
              const failedPhoto = x.notes.some((note) => note.startsWith('Photo non ajoutée'));
              const preparedRow = prepared.find((p) => p.row.key === x.key);
              const retryable = preparedRow ? photoToUpload(preparedRow.row) !== null : false;
              return <div key={x.key} className="muted"><p>• {x.name}</p>{x.notes.map((note, i) => <p key={i} className={note.startsWith('Photo non ajoutée') ? 'err' : 'muted'} style={{ marginTop: 2 }}>{note}</p>)}
                {failedPhoto && retryable && createdPlaceIds[x.key] && <button disabled={!!busy} onClick={() => retryPhoto(x.key)}>Réessayer l’envoi de la photo</button>}
              </div>;
            })}
          </div>
          <p className="muted">Les lieux sont en brouillon : relisez-les dans « Lieux », complétez-les, puis publiez-les.</p>
          <div className="row"><button onClick={() => { setStep(1); setRows([]); setReport(null); }}>Nouvelle importation</button><button className="primary" onClick={() => setStep(2)}>Retour à la liste</button></div>
        </>
      )}
    </>
  );
}

interface RV { me: string; p: ReturnType<typeof prepareAll>[number]; ok: boolean; checked: boolean; open: boolean; cats: Cat[]; onCheck: (v: boolean) => void; onOpen: () => void; onPatch: (x: Partial<ImportRow>) => void }
function RowView({ me, p, ok, checked, open, cats, onCheck, onOpen, onPatch }: RV) {
  const r = p.row;
  const cat = cats.find((c) => c.id === r.categoryId)?.label_fr;
  const gps = r.lat !== null && r.lng !== null && Number.isFinite(r.lat) && Number.isFinite(r.lng);
  const num = (s: string) => parseNumber(s);
  return (
    <>
      <tr>
        <td><input type="checkbox" style={{ width: 'auto' }} checked={checked && ok} disabled={!ok} onChange={(e) => onCheck(e.target.checked)} aria-label={`Sélectionner ${r.name}`} /></td>
        <td><b>{r.name || '—'}</b><div>{stateBadges(p).map((x) => <span className="badge" key={x} style={{ marginRight: 4 }}>{x}</span>)}</div></td>
        <td>{cat ? <>{cat}{p.catAuto && <div className="muted">proposée</div>}</> : <span className="err">{r.categoryLabel || '—'} ?</span>}{p.catNote && <div className="muted">{p.catNote}</div>}</td>
        <td>{r.city || '—'}</td><td>{r.address || '—'}</td>
        <td>{gps ? <a href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=17/${r.lat}/${r.lng}`} target="_blank" rel="noreferrer">{r.lat!.toFixed(4)}, {r.lng!.toFixed(4)} ↗</a> : '—'}</td>
        <td>{r.photo ? <>{photoCheck(r.photo).state !== 'incomplete' || r.photo.url.startsWith('https://') ? <img className="thumb" style={{ width: 56, height: 42 }} src={r.photo.url} alt={`Photo proposée : ${r.name}`} loading="lazy" referrerPolicy="no-referrer" /> : null}<div className="muted">{{ review: 'À examiner (non utilisée)', accepted: 'Acceptée', rejected: 'Refusée' }[photoState(r)]}</div></> : 'Photo à trouver'}</td>
        <td>{r.sources.length}</td>
        <td><span className="badge">{VERIF[effectiveVerif(r)]}</span></td>
        <td>{p.dup.level === 'none' ? '—' : <span className="badge">{p.dup.level === 'sure' ? 'Certain' : 'Possible'}</span>}{p.dup.reason && <div className="muted">{p.dup.reason}</div>}</td>
        <td>{p.issues.errors.map((e) => <div className="err" key={e}>• {e}</div>)}</td>
        <td><button onClick={onOpen}>{open ? 'Fermer' : 'Fiche'}</button></td>
      </tr>
      {open && (
        <tr><td colSpan={12}>
          <div className="row">
            <Field label="Nom"><input defaultValue={r.name} onBlur={(e) => onPatch({ name: e.target.value })} /></Field>
            <Field label="Catégorie"><select value={r.categoryId ?? ''} onChange={(e) => onPatch({ categoryId: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.label_fr}</option>)}</select></Field>
            <Field label="Vérification"><select value={r.verif} onChange={(e) => onPatch({ verif: e.target.value as Verif, verifiedBy: e.target.value === 'verified' ? me : null })}>{Object.entries(VERIF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          </div>
          <Field label="Description"><textarea defaultValue={r.description} onBlur={(e) => onPatch({ description: e.target.value })} /></Field>
          <div className="row">
            <Field label="Ville"><input defaultValue={r.city} onBlur={(e) => onPatch({ city: e.target.value })} /></Field>
            <Field label="Quartier"><input defaultValue={r.neighborhood} onBlur={(e) => onPatch({ neighborhood: e.target.value })} /></Field>
            <Field label="Adresse"><input defaultValue={r.address} onBlur={(e) => onPatch({ address: e.target.value })} /></Field>
          </div>
          <div className="row">
            <Field label="Latitude"><input defaultValue={r.lat === null || Number.isNaN(r.lat) ? '' : String(r.lat)} onBlur={(e) => onPatch({ lat: num(e.target.value) })} /></Field>
            <Field label="Longitude"><input defaultValue={r.lng === null || Number.isNaN(r.lng) ? '' : String(r.lng)} onBlur={(e) => onPatch({ lng: num(e.target.value) })} /></Field>
            <Field label="Horaires"><input defaultValue={r.hours} onBlur={(e) => onPatch({ hours: e.target.value })} /></Field>
          </div>
          <div className="row">
            <Field label="Téléphone"><input defaultValue={r.phone} onBlur={(e) => onPatch({ phone: e.target.value })} /></Field>
            <Field label="Site officiel (https://…)"><input defaultValue={r.website} onBlur={(e) => onPatch({ website: e.target.value })} /></Field>
          </div>
          <p className="muted">Sources : {r.sources.length ? r.sources.map((s) => <a key={s} href={s} target="_blank" rel="noreferrer">{s} ↗ </a>) : 'aucune'}</p>
          {r.photo && (
            <div className="card">
              <img className="thumb" style={{ width: 160, height: 120 }} src={r.photo.url} alt={`Photo proposée : ${r.name}`} loading="lazy" referrerPolicy="no-referrer" />
              <p><b>{r.name}</b> — {{ review: 'À examiner (ne sera pas téléversée tant que vous ne l’acceptez pas)', accepted: 'Acceptée (sera téléversée, droits non confirmés)', rejected: 'Refusée' }[photoState(r)]}</p>
              <p className="muted">Auteur : {r.photo.author ?? 'non renseigné'} · Licence : {r.photo.license ?? 'non renseignée'}{licenseDuties(r.photo.license) && ` (${licenseDuties(r.photo.license)})`}<br />
                {r.photo.source ? <a href={r.photo.source} target="_blank" rel="noreferrer">Page source ↗</a> : 'Page source : absente'} · {r.photo.licenseUrl ? <a href={r.photo.licenseUrl} target="_blank" rel="noreferrer">Texte de la licence ↗</a> : 'URL de licence : absente'}</p>
              {photoCheck(r.photo).state !== 'eligible' && <p className="err">Acceptation bloquée : {photoCheck(r.photo).reasons.join(' ; ')}. Pour une photo autorisée directement par son titulaire, cochez l’attestation et saisissez une référence d’au moins 10 caractères.</p>}
              <p className="muted">Une photo importée reste invisible du public tant que ses droits ne sont pas confirmés dans « Lieux ». Si la photo vient du site officiel, cochez cette case uniquement après avoir obtenu l’autorisation du titulaire des droits et indiquez la référence (ex. e-mail, message ou accord écrit). Cette attestation est enregistrée avec votre compte administrateur.</p>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '10px 0' }}><input type="checkbox" style={{ width: 'auto' }} checked={r.photo.permissionConfirmed === true} onChange={(e) => onPatch({ photo: { ...r.photo!, permissionConfirmed: e.target.checked, permissionNote: r.photo?.permissionNote ?? null } })} /> Autorisation du titulaire des droits obtenue</label>
              <Field label="Référence de l’autorisation (obligatoire, 10 caractères minimum)"><input defaultValue={r.photo.permissionNote ?? ''} onBlur={(e) => onPatch({ photo: { ...r.photo!, permissionNote: e.target.value } })} placeholder="Ex. accord reçu par e-mail le 06/12/2026" /></Field>
              <div className="row">
                <button disabled={photoCheck(r.photo).state !== 'eligible'} onClick={() => onPatch({ photoDecision: 'accepted' })}>Accepter la photo</button>
                <button onClick={() => onPatch({ photoDecision: 'rejected' })}>Écarter la photo</button>
              </div>
            </div>
          )}
          {p.issues.warnings.map((w) => <div className="muted" key={w}>⚠ {w}</div>)}
        </td></tr>
      )}
    </>
  );
}

interface IMProps { p: ReturnType<typeof prepareAll>[number]; ok: boolean; checked: boolean; cats: Cat[]; me: string; onCheck: (v: boolean) => void; onPatch: (x: Partial<ImportRow>) => void }
function ImportMobileCard({ p, ok, checked, cats, me, onCheck, onPatch }: IMProps) {
  const [expanded, setExpanded] = useState(false);
  const r = p.row;
  const cat = cats.find((x) => x.id === r.categoryId)?.label_fr ?? r.categoryLabel ?? 'Catégorie inconnue';
  const gps = r.lat !== null && r.lng !== null && Number.isFinite(r.lat) && Number.isFinite(r.lng);
  const photoStatus = r.photo ? ({ review: 'À examiner', accepted: 'Acceptée', rejected: 'Refusée' }[photoState(r)]) : 'Aucune photo';
  return <article className="import-place-card">
    <div className="import-place-head">
      <input type="checkbox" checked={checked && ok} disabled={!ok} onChange={(e) => onCheck(e.target.checked)} aria-label={`Sélectionner ${r.name}`} />
      {r.photo ? <img className="import-place-photo" src={r.photo.url} alt={`Photo proposée : ${r.name}`} loading="lazy" referrerPolicy="no-referrer" /> : <div className="import-place-photo import-no-photo">Photo absente</div>}
      <div className="import-place-title"><b>{r.name || 'Lieu sans nom'}</b><span>{r.city || 'Ville non renseignée'} · {cat}</span></div>
    </div>
    <div className="import-place-badges"><span className="badge">{VERIF[effectiveVerif(r)]}</span><span className="badge">{photoStatus}</span><span className={`badge ${p.dup.level !== 'none' ? 'badge-warn' : ''}`}>{p.dup.level === 'none' ? 'Pas de doublon' : p.dup.level === 'sure' ? 'Doublon certain' : 'Doublon possible'}</span></div>
    <div className="import-place-meta">
      <div><small>Adresse</small><span>{r.address || 'Non renseignée'}</span></div>
      <div><small>Coordonnées GPS</small><span>{gps ? <a href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=17/${r.lat}/${r.lng}`} target="_blank" rel="noreferrer">{r.lat!.toFixed(5)}, {r.lng!.toFixed(5)} ↗</a> : 'Non renseignées'}</span></div>
    </div>
    {p.issues.errors.length > 0 && <div className="import-place-errors">{p.issues.errors.map((e) => <div key={e}>• {e}</div>)}</div>}
    <button className="import-expand" onClick={() => setExpanded(!expanded)}>{expanded ? 'Masquer les détails' : 'Voir et modifier la fiche'}</button>
    {expanded && <div className="import-place-details">
      <Field label="Nom"><input value={r.name} onChange={(e) => onPatch({ name: e.target.value })} /></Field>
      <Field label="Catégorie"><select value={r.categoryId ?? ''} onChange={(e) => onPatch({ categoryId: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{cats.map((x) => <option key={x.id} value={x.id}>{x.label_fr}</option>)}</select></Field>
      <Field label="Vérification"><select value={r.verif} onChange={(e) => onPatch({ verif: e.target.value as Verif, verifiedBy: e.target.value === 'verified' ? me : null })}>{Object.entries(VERIF).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Description"><textarea value={r.description} onChange={(e) => onPatch({ description: e.target.value })} /></Field>
      <Field label="Ville"><input value={r.city} onChange={(e) => onPatch({ city: e.target.value })} /></Field>
      <Field label="Quartier"><input value={r.neighborhood} onChange={(e) => onPatch({ neighborhood: e.target.value })} /></Field>
      <Field label="Adresse"><input value={r.address} onChange={(e) => onPatch({ address: e.target.value })} /></Field>
      <div className="import-place-grid">
        <Field label="Latitude"><input value={r.lat === null || Number.isNaN(r.lat) ? '' : String(r.lat)} onChange={(e) => onPatch({ lat: parseNumber(e.target.value) })} /></Field>
        <Field label="Longitude"><input value={r.lng === null || Number.isNaN(r.lng) ? '' : String(r.lng)} onChange={(e) => onPatch({ lng: parseNumber(e.target.value) })} /></Field>
      </div>
      <Field label="Horaires"><input value={r.hours} onChange={(e) => onPatch({ hours: e.target.value })} /></Field>
      <Field label="Téléphone"><input value={r.phone} onChange={(e) => onPatch({ phone: e.target.value })} /></Field>
      <Field label="Site officiel"><input value={r.website} onChange={(e) => onPatch({ website: e.target.value })} /></Field>
      {r.photo && <div className="import-photo-review">
        <img src={r.photo.url} alt={`Photo proposée : ${r.name}`} loading="lazy" referrerPolicy="no-referrer" />
        <p><b>Photo proposée</b> · {photoStatus}</p>
        <p className="muted">Auteur : {r.photo.author ?? 'non renseigné'} · Licence : {r.photo.license ?? 'non renseignée'}</p>
        {r.photo.source && <p><a href={r.photo.source} target="_blank" rel="noreferrer">Ouvrir la page source ↗</a></p>}
        {r.photo.licenseUrl && <p><a href={r.photo.licenseUrl} target="_blank" rel="noreferrer">Consulter la licence ↗</a></p>}
        {photoCheck(r.photo).state !== 'eligible' && <p className="err">Acceptation bloquée : {photoCheck(r.photo).reasons.join(' ; ')}. Si le titulaire vous a donné son autorisation, cochez l’attestation et saisissez une référence d’au moins 10 caractères.</p>}
        <p className="muted">La photo reste invisible au public jusqu'à validation des droits. Cochez uniquement si le titulaire a réellement donné son accord.</p>
        <label className="import-consent"><input type="checkbox" checked={r.photo.permissionConfirmed === true} onChange={(e) => onPatch({ photo: { ...r.photo!, permissionConfirmed: e.target.checked, permissionNote: r.photo?.permissionNote ?? null } })} /> Autorisation du titulaire obtenue</label>
        <Field label="Référence de l'autorisation (10 caractères minimum)"><input value={r.photo.permissionNote ?? ''} onChange={(e) => onPatch({ photo: { ...r.photo!, permissionNote: e.target.value } })} placeholder="Référence de l'accord écrit" /></Field>
        <div className="import-photo-actions"><button disabled={photoCheck(r.photo).state !== 'eligible'} onClick={() => onPatch({ photoDecision: 'accepted' })}>Accepter la photo</button><button className="danger" onClick={() => onPatch({ photoDecision: 'rejected' })}>Refuser la photo</button></div>
      </div>}
      <p className="muted">Sources : {r.sources.length ? r.sources.map((s) => <a key={s} href={s} target="_blank" rel="noreferrer">{s} ↗ </a>) : 'Aucune source'}</p>
      {p.issues.warnings.map((w) => <p className="muted" key={w}>⚠ {w}</p>)}
    </div>}
  </article>;
}

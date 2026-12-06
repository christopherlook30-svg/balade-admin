/** Logique pure de l'importation de lieux (testée) : lecture des lignes, validation, catégories, doublons, licences, bilan. */
import { isSafeLink } from '../validate.ts';

export type Verif = 'verified' | 'to_check' | 'rejected';
export interface PhotoCand { url: string; source: string; author: string | null; license: string | null; licenseUrl: string | null; permissionConfirmed?: boolean; permissionNote?: string | null }
export interface ImportRow {
  key: string; name: string; description: string; categoryLabel: string; categoryId: number | null;
  country: string; city: string; neighborhood: string; address: string; lat: number | null; lng: number | null;
  hours: string; phone: string; website: string; sources: string[]; sourceRef: string | null;
  verif: Verif; verifiedBy: string | null; commonsFile: string | null; photo: PhotoCand | null; photoDecision: 'review' | 'accepted' | 'rejected';
}
export interface Cat { id: number; slug: string; label_fr: string }
export interface Existing { id: string; name: string; city: string; address: string | null; lat: number | null; lng: number | null; import_ref: string | null }
export interface Issues { errors: string[]; warnings: string[] }
export interface Dup { level: 'none' | 'possible' | 'sure'; reason: string | null; ids: string[] }
export interface Prepared { row: ImportRow; issues: Issues; dup: Dup; catNote: string | null; catAuto: boolean }

export const norm = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['le', 'la', 'les', 'l', 'de', 'du', 'des', 'd', 'et', 'the']);
export const normName = (s: string): string => norm(s).split(' ').filter((w) => w && !STOP.has(w)).join(' ');

export const emptyRow = (key: string): ImportRow => ({
  key, name: '', description: '', categoryLabel: '', categoryId: null, country: '', city: '', neighborhood: '', address: '', lat: null, lng: null,
  hours: '', phone: '', website: '', sources: [], sourceRef: null, verif: 'to_check', verifiedBy: null, commonsFile: null, photo: null, photoDecision: 'review',
});

// ---------- Lecture d'un tableau (CSV / XLSX) ----------
const HEADERS: Record<string, string[]> = {
  name: ['nom', 'name', 'nom_du_lieu', 'lieu'], description: ['description'], category: ['categorie', 'category', 'type'],
  country: ['pays', 'country'], city: ['ville', 'city'], neighborhood: ['quartier', 'neighborhood'], address: ['adresse', 'address'],
  lat: ['latitude', 'lat'], lng: ['longitude', 'lng', 'lon', 'long'], hours: ['horaires', 'hours', 'opening_hours'],
  phone: ['telephone', 'phone', 'tel', 'contact'], website: ['site', 'site_web', 'site_internet', 'website', 'url'],
  source: ['source', 'sources', 'source_url', 'url_source'], ref: ['source_ref', 'id_source', 'osm_id', 'import_ref'],
  status: ['statut', 'status', 'verification'], verified_by: ['verifie_par', 'verified_by', 'valide_par'],
  photo: ['photo', 'photo_url'], photo_source: ['photo_source', 'source_photo'], photo_author: ['photo_auteur', 'photo_author', 'auteur_photo'],
  photo_license: ['photo_licence', 'photo_license', 'licence_photo', 'licence'], photo_license_url: ['photo_licence_url', 'photo_license_url', 'url_licence'], photo_permission: ['photo_autorisation', 'photo_permission', 'autorisation_photo'], photo_permission_note: ['photo_autorisation_note', 'photo_permission_note', 'preuve_autorisation'],
};
const hkey = (h: string) => norm(h).replace(/ /g, '_');

export function parseNumber(s: string): number | null {
  const t = s.trim().replace(/−/g, '-').replace(',', '.');
  if (t === '') return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}
export function parseVerif(s: string): Verif {
  const n = norm(s);
  if (/^(verifie|verified|ok|confirme)$/.test(n)) return 'verified';
  if (/^(rejete|rejected|refuse)$/.test(n)) return 'rejected';
  return 'to_check';
}

export function rowsFromTable(table: string[][]): ImportRow[] {
  const head = table[0];
  if (!head) return [];
  const idx: Record<string, number> = {};
  head.forEach((h, i) => { for (const [field, names] of Object.entries(HEADERS)) if (names.includes(hkey(h)) && idx[field] === undefined) idx[field] = i; });
  if (idx.name === undefined) throw new Error("Colonne « nom » introuvable : la première ligne doit contenir les titres de colonnes.");
  return table.slice(1).map((r, i) => {
    const g = (f: string) => (idx[f] === undefined ? '' : (r[idx[f]!] ?? '').trim());
    const row = emptyRow(`r${i + 1}`);
    const lat = parseNumber(g('lat')), lng = parseNumber(g('lng'));
    const photoUrl = g('photo');
    const src = g('source');
    Object.assign(row, {
      name: g('name'), description: g('description'), categoryLabel: g('category'), country: g('country'), city: g('city'), neighborhood: g('neighborhood'),
      address: g('address'), lat, lng, hours: g('hours'), phone: g('phone'), website: g('website'), sources: src ? [src] : [], sourceRef: g('ref') || null,
      verif: parseVerif(g('status')), verifiedBy: g('verified_by') || null,
      photo: photoUrl ? { url: photoUrl, source: g('photo_source'), author: g('photo_author') || null, license: g('photo_license') || null, licenseUrl: g('photo_license_url') || null, permissionConfirmed: /^(oui|yes|true|1)$/i.test(g('photo_permission')), permissionNote: g('photo_permission_note') || null } : null,
    });
    return row;
  }).filter((r) => r.name !== '' || r.city !== '' || r.address !== '');
}

// ---------- Coordonnées ----------
interface Zone { box: [number, number, number, number] } // minLat, maxLat, minLng, maxLng
const ZONES: Record<string, Zone> = {
  congo: { box: [-5.1, 3.8, 11.1, 18.7] }, rdc: { box: [-13.5, 5.5, 12.1, 31.4] }, gabon: { box: [-4.0, 2.4, 8.6, 14.6] },
  cameroun: { box: [1.6, 13.2, 8.4, 16.3] }, france: { box: [41.2, 51.2, -5.3, 9.7] }, senegal: { box: [12.2, 16.8, -17.6, -11.3] }, cotedivoire: { box: [4.3, 10.8, -8.7, -2.4] },
};
export function zoneOf(country: string): string | null {
  const n = norm(country);
  if (!n) return null;
  if (/democratique|kinshasa|\brdc\b|\brd congo\b/.test(n)) return 'rdc';
  if (/^(republique du congo|congo|congo brazzaville|cg|rep du congo)$/.test(n)) return 'congo';
  if (n === 'gabon') return 'gabon';
  if (n === 'cameroun' || n === 'cameroon') return 'cameroun';
  if (n === 'france') return 'france';
  if (n === 'senegal') return 'senegal';
  if (/cote d ivoire|ivory coast/.test(n)) return 'cotedivoire';
  return null;
}
const CITIES: Record<string, [number, number]> = {
  brazzaville: [-4.2634, 15.2429], 'pointe noire': [-4.7692, 11.8664], kinshasa: [-4.3276, 15.3136], libreville: [0.4162, 9.4673],
  douala: [4.0511, 9.7679], yaounde: [3.848, 11.5021], dakar: [14.7167, -17.4677], abidjan: [5.36, -4.0083], paris: [48.8566, 2.3522],
};
export function distanceM(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}
export function checkCoords(lat: number | null, lng: number | null, country: string, city: string): Issues {
  const out: Issues = { errors: [], warnings: [] };
  if (lat === null && lng === null) { out.warnings.push('Coordonnées manquantes : le lieu ne sera pas localisable (aucune n’est inventée).'); return out; }
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) { out.errors.push('Coordonnées illisibles ou incomplètes (latitude ET longitude requises).'); return out; }
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) { out.errors.push('Coordonnées invalides (latitude -90 à 90, longitude -180 à 180).'); return out; }
  if (lat === 0 && lng === 0) { out.errors.push('Coordonnées 0, 0 : valeur par défaut suspecte.'); return out; }
  const z = zoneOf(country);
  if (z) {
    const [a, b, c, d] = ZONES[z]!.box;
    if (lat < a || lat > b || lng < c || lng > d) out.errors.push(`Coordonnées en dehors de la zone du pays « ${country} ».`);
  } else if (country) out.warnings.push(`Pays « ${country} » : cohérence des coordonnées non vérifiable automatiquement.`);
  const cc = CITIES[norm(city)];
  if (cc && !out.errors.length && distanceM(cc, [lat, lng]) > 60000) out.warnings.push(`Coordonnées à vérifier : plus de 60 km du centre de ${city}.`);
  return out;
}

// ---------- Licences photo ----------
/** Reconnaissance stricte : jamais une simple recherche de « CC BY » (qui accepterait CC BY-NC / CC BY-ND). */
export function photoLicense(license: string | null): 'ok' | 'refused' | 'unknown' {
  const w = norm(license ?? '').split(' ').filter(Boolean);
  if (w.length === 0) return 'unknown';
  const s = w.join(' ');
  if (w.includes('nc') || w.includes('nd') || /non commercial|noncommercial|no deriv|tous droits|all rights|copyright|fair use/.test(s)) return 'refused';
  if (w[0] === 'cc0' || (w[0] === 'cc' && w[1] === 'zero')) return 'ok';
  if (/^(pd|pdm|public domain|domaine public)( |$)/.test(s)) return 'ok';
  if (w[0] === 'cc' && w[1] === 'by') {
    let rest = w.slice(2);
    if (rest[0] === 'sa') rest = rest.slice(1);
    return rest.every((t) => /^\d+$/.test(t) || /^[a-z]{2}$/.test(t) || t === 'igo') ? 'ok' : 'unknown';
  }
  return 'unknown';
}
/** Obligations de la licence, à afficher à l'administrateur. */
export function licenseDuties(license: string | null): string {
  const w = norm(license ?? '').split(' ');
  if (w[0] === 'cc0' || w[0] === 'pd' || w[0] === 'public' || w[0] === 'domaine') return 'Aucune obligation légale (attribution conseillée)';
  if (w[0] === 'cc' && w[1] === 'by') return w[2] === 'sa' ? 'Attribution + partage sous la même licence' : 'Attribution obligatoire';
  return '';
}
const httpsUrl = (u: string | null | undefined): boolean => { if (!u) return false; try { const x = new URL(u); return x.protocol === 'https:' && x.hostname.length > 0; } catch { return false; } };
export interface PhotoCheck { state: 'eligible' | 'refused' | 'incomplete'; reasons: string[] }
/** Une photo n'est admissible que si image, page source, licence reconnue, URL de licence et auteur (hors CC0/domaine public) sont présents. */
export function photoCheck(ph: PhotoCand | null): PhotoCheck {
  if (!ph) return { state: 'incomplete', reasons: ['Photo à trouver'] };
  const lic = photoLicense(ph.license);
  const permission = ph.permissionConfirmed === true && (ph.permissionNote?.trim().length ?? 0) >= 10;
  const reasons: string[] = [];
  if (!httpsUrl(ph.url)) reasons.push('image absente ou non HTTPS');
  if (!httpsUrl(ph.source)) reasons.push('page source absente ou non HTTPS');
  // Une autorisation explicite du titulaire (avec référence) permet l'usage même
  // si la licence publique est inconnue ou restrictive. Elle ne dispense jamais
  // de conserver l'URL de la photo et sa page source.
  if (lic === 'refused' && !permission) return { state: 'refused', reasons: [`Licence non réutilisable : ${ph.license}`, 'ou fournir une autorisation écrite du titulaire des droits'] };
  if (lic === 'unknown' && !permission) reasons.push(ph.license ? `licence non reconnue (${ph.license})` : 'licence absente');
  if (!permission && !httpsUrl(ph.licenseUrl)) reasons.push('URL de licence absente ou non HTTPS');
  const free = /^(cc0|pd|pdm|public|domaine|cc zero)/.test(norm(ph.license ?? ''));
  if (!permission && !ph.author?.trim() && !free) reasons.push('auteur absent');
  if (ph.permissionConfirmed && !permission) reasons.push('préciser la référence de l’autorisation (10 caractères minimum)');
  return { state: reasons.length ? 'incomplete' : 'eligible', reasons };
}

// ---------- Catégories ----------
const GROUPS: Record<string, string[]> = {
  musee: ['musee', 'museum', 'galerie', 'gallery'], monument: ['monument', 'memorial', 'statue', 'sculpture'],
  restaurant: ['restaurant', 'cafe', 'bar', 'maquis', 'gastronomie', 'gastronomique'], hotel: ['hotel', 'hebergement', 'auberge', 'lodge'],
  parc: ['parc', 'jardin', 'garden', 'park'], plage: ['plage', 'beach'], marche: ['marche', 'market'],
  historique: ['historique', 'histoire', 'patrimoine', 'heritage', 'historic'], loisirs: ['loisir', 'divertissement', 'sport', 'leisure'],
  culture: ['culture', 'culturel', 'theatre', 'cinema', 'art'], nature: ['nature', 'naturel', 'reserve', 'cascade', 'chute', 'riviere', 'fleuve'],
};
const sing = (w: string) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
export function conceptOf(label: string): string | null {
  const words = norm(label).split(' ').map(sing);
  for (const [g, terms] of Object.entries(GROUPS)) if (words.some((w) => terms.includes(w))) return g;
  return null;
}
export interface CatMatch { id: number | null; kind: 'exact' | 'synonym' | 'ambiguous' | 'none'; candidates: number[] }
export function matchCategory(label: string, cats: Cat[]): CatMatch {
  const n = norm(label);
  if (!n) return { id: null, kind: 'none', candidates: [] };
  const exact = cats.filter((c) => norm(c.label_fr) === n || norm(c.slug) === n || sing(norm(c.label_fr)) === sing(n));
  if (exact.length === 1) return { id: exact[0]!.id, kind: 'exact', candidates: [exact[0]!.id] };
  const k = conceptOf(label);
  if (!k) return { id: null, kind: 'none', candidates: [] };
  const same = cats.filter((c) => conceptOf(c.label_fr) === k || conceptOf(c.slug) === k);
  if (same.length === 1) return { id: same[0]!.id, kind: 'synonym', candidates: [same[0]!.id] };
  if (same.length > 1) return { id: null, kind: 'ambiguous', candidates: same.map((c) => c.id) };
  return { id: null, kind: 'none', candidates: [] };
}

// ---------- Doublons ----------
const jaccard = (a: string, b: string): number => { const x = new Set(a.split(' ')), y = new Set(b.split(' ')); const i = [...x].filter((t) => y.has(t)).length; return i / (x.size + y.size - i || 1); };
export function findDup(row: ImportRow, existing: Existing[]): Dup {
  const ids: string[] = [];
  let level: Dup['level'] = 'none';
  let reason: string | null = null;
  const bump = (l: 'possible' | 'sure', why: string, id: string) => { ids.push(id); if (level === 'none' || (level === 'possible' && l === 'sure')) { level = l; reason = why; } };
  const nn = normName(row.name), nc = norm(row.city), na = norm(row.address);
  for (const e of existing) {
    if (row.sourceRef && e.import_ref === row.sourceRef) { bump('sure', 'Même identifiant de source', e.id); continue; }
    if (nn && normName(e.name) === nn && norm(e.city) === nc) { bump('sure', 'Même nom et même ville', e.id); continue; }
    if (nn && norm(e.city) === nc && jaccard(nn, normName(e.name)) >= 0.75) { bump('possible', 'Nom très proche dans la même ville', e.id); continue; }
    if (row.lat !== null && row.lng !== null && Number.isFinite(row.lat) && Number.isFinite(row.lng) && e.lat !== null && e.lng !== null && distanceM([row.lat, row.lng], [e.lat, e.lng]) < 50) { bump('possible', 'Même position (moins de 50 m)', e.id); continue; }
    if (na.length > 5 && e.address && norm(e.address) === na && norm(e.city) === nc) bump('possible', 'Même adresse', e.id);
  }
  return { level, reason, ids };
}

// ---------- Validation d'une ligne ----------
export function validateRow(row: ImportRow): Issues {
  const errors: string[] = [], warnings: string[] = [];
  if (row.name.trim().length < 2 || row.name.trim().length > 120) errors.push('Nom obligatoire (2 à 120 caractères).');
  if (!row.city.trim()) errors.push('Ville obligatoire.');
  if (row.categoryId === null) errors.push('Catégorie à choisir.');
  const c = checkCoords(row.lat, row.lng, row.country, row.city);
  errors.push(...c.errors); warnings.push(...c.warnings);
  if (row.website && !isSafeLink(row.website)) errors.push('Le site doit commencer par https://');
  if (row.verif === 'verified' && effectiveVerif(row) !== 'verified') warnings.push('Marqué « vérifié » sans source https ou sans validateur : traité comme « à vérifier ».');
  if (!row.description.trim()) warnings.push('Description à rédiger.');
  if (row.photo) {
    const pc = photoCheck(row.photo);
    if (pc.state !== 'eligible') warnings.push(`Photo écartée : ${pc.reasons.join(' ; ')}.`);
  } else warnings.push('Photo à trouver.');
  return { errors, warnings };
}
/** « Vérifié » exige une source https réelle ET un validateur nommé : la simple présence d'une source ne suffit jamais. */
export const effectiveVerif = (r: ImportRow): Verif => (r.verif === 'verified' && !(r.sources.some(httpsUrl) && r.verifiedBy?.trim()) ? 'to_check' : r.verif);
/** Une photo n'est téléversée que si elle est admissible ET explicitement acceptée par l'administrateur. */
export const photoUsable = (r: ImportRow): boolean =>
  photoCheck(r.photo).state === 'eligible' && r.photoDecision === 'accepted';
/** État affiché : « review » (à examiner, non utilisable), « accepted » ou « rejected » (refusée ou non conforme). */
export const photoState = (r: ImportRow): 'review' | 'accepted' | 'rejected' =>
  photoCheck(r.photo).state !== 'eligible' || r.photoDecision === 'rejected' ? 'rejected' : r.photoDecision === 'accepted' ? 'accepted' : 'review';
/** Photo à téléverser pour cette fiche, ou null (en attente, refusée, non conforme ou absente). */
export const photoToUpload = (r: ImportRow): PhotoCand | null => (photoUsable(r) ? r.photo : null);

/** Applique la correspondance de catégories (sans écraser un choix manuel), valide, détecte les doublons (base + lot). */
export function prepareAll(rows: ImportRow[], cats: Cat[], existing: Existing[]): Prepared[] {
  const seen: Existing[] = [];
  return rows.map((r) => {
    let catNote: string | null = null, catAuto = false;
    const row = { ...r };
    if (row.categoryId === null && row.categoryLabel) {
      const m = matchCategory(row.categoryLabel, cats);
      if (m.id !== null) { row.categoryId = m.id; catAuto = true; }
      else catNote = m.kind === 'ambiguous' ? `Plusieurs catégories possibles pour « ${row.categoryLabel} » : choix manuel.` : `Nouvelle catégorie nécessaire pour « ${row.categoryLabel} » (à créer dans Catégories ; rien n'est créé automatiquement).`;
    }
    const issues = validateRow(row);
    const dup = findDup(row, [...existing, ...seen]);
    seen.push({ id: 'lot:' + row.key, name: row.name, city: row.city, address: row.address || null, lat: row.lat, lng: row.lng, import_ref: row.sourceRef });
    return { row, issues, dup, catNote, catAuto };
  });
}
export const canImport = (p: Prepared): boolean => p.row.verif !== 'rejected' && p.issues.errors.length === 0 && p.dup.level !== 'sure';
export const defaultSelected = (p: Prepared): boolean => canImport(p) && effectiveVerif(p.row) === 'verified' && p.dup.level === 'none';

/** Ligne à insérer dans « places » : toujours en brouillon, jamais publiée automatiquement. */
export function toInsert(r: ImportRow, userId: string) {
  return {
    name: r.name.trim(), description: r.description.trim() || null, category_id: r.categoryId, city: r.city.trim(), neighborhood: r.neighborhood.trim() || null,
    address: r.address.trim() || null, lat: r.lat, lng: r.lng, hours: r.hours.trim() || null, phone: r.phone.trim() || null, website: r.website.trim() || null,
    source_url: r.sources.join(' ; ') || null, import_ref: r.sourceRef, status: 'draft' as const,
    verification: effectiveVerif(r) === 'verified' ? ('declared' as const) : ('unverified' as const), is_demo: false, created_by: userId,
  };
}

// ---------- Bilan d'importation (une erreur n'arrête pas les autres) ----------
export interface Report { imported: { key: string; name: string; notes: string[] }[]; skipped: { key: string; name: string; reason: string }[]; errors: { key: string; name: string; message: string }[] }
export async function runImport(items: Prepared[], insert: (p: Prepared) => Promise<string[] | void>): Promise<Report> {
  const rep: Report = { imported: [], skipped: [], errors: [] };
  for (const p of items) {
    const { key, name } = p.row;
    if (!canImport(p)) { rep.skipped.push({ key, name, reason: p.row.verif === 'rejected' ? 'Rejeté' : p.dup.level === 'sure' ? `Doublon (${p.dup.reason})` : p.issues.errors.join(' ') }); continue; }
    try { const notes = (await insert(p)) ?? []; rep.imported.push({ key, name, notes }); } catch (e) { rep.errors.push({ key, name, message: e instanceof Error ? e.message : String(e) }); }
  }
  return rep;
}

/** États affichés dans la prévisualisation. */
export function stateBadges(p: Prepared): string[] {
  const r = p.row, b: string[] = [];
  if (r.verif === 'rejected') b.push('Rejeté');
  if (p.dup.level === 'sure') b.push('Doublon certain'); else if (p.dup.level === 'possible') b.push('Doublon potentiel');
  if (r.categoryId === null) b.push(p.catNote?.startsWith('Nouvelle') ? 'Nouvelle catégorie nécessaire' : 'Catégorie à choisir');
  if (r.lat === null || r.lng === null) b.push('Coordonnées manquantes');
  else if (p.issues.errors.some((e) => e.startsWith('Coordonnées')) || p.issues.warnings.some((w) => w.startsWith('Coordonnées à'))) b.push('Coordonnées à vérifier');
  if (effectiveVerif(r) === 'to_check') b.push('À vérifier');
  if (r.photo) b.push({ review: 'Photo à examiner', accepted: 'Photo acceptée', rejected: 'Photo refusée' }[photoState(r)]);
  if (canImport(p) && effectiveVerif(r) === 'verified' && p.dup.level === 'none') b.unshift('Prêt à importer');
  return b;
}

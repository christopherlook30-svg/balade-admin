import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseCsv } from './csv.ts';
import { parseXlsx } from './xlsx.ts';
import { canImport, checkCoords, defaultSelected, effectiveVerif, findDup, matchCategory, photoCheck, photoState, photoToUpload, photoUsable, photoLicense, prepareAll, stateBadges, rowsFromTable, runImport, toInsert, emptyRow, type Cat, type Existing } from './model.ts';
import { mapCommons, mapOverpass, overpassQuery } from './sources.ts';
import { can } from '../permissions.ts';

const cats: Cat[] = [{ id: 1, slug: 'musees', label_fr: 'Musées' }, { id: 2, slug: 'restaurants', label_fr: 'Restaurants' }, { id: 3, slug: 'nature', label_fr: 'Nature' }, { id: 4, slug: 'parcs', label_fr: 'Parcs' }, { id: 5, slug: 'jardins', label_fr: 'Jardins' }];
const base = () => ({ ...emptyRow('x'), name: 'Lieu test', city: 'Brazzaville', country: 'République du Congo', categoryId: 1, lat: -4.26, lng: 15.24, sources: ['https://exemple.org'], verif: 'verified' as const, verifiedBy: 'admin@balade.test' });

test('CSV : guillemets, virgules internes, séparateur point-virgule et BOM', () => {
  assert.deepEqual(parseCsv('\uFEFFnom;ville\n"A; B";Brazzaville\n'), [['nom', 'ville'], ['A; B', 'Brazzaville']]);
  assert.deepEqual(parseCsv('nom,description\r\n"Le ""Grand"" lieu","a, b"\r\n'), [['nom', 'description'], ['Le "Grand" lieu', 'a, b']]);
});

test('CSV → lignes : colonnes françaises, coordonnées à virgule, statut', () => {
  const rows = rowsFromTable(parseCsv('Nom;Ville;Pays;Latitude;Longitude;Statut;Source\nMusée X;Brazzaville;Congo;-4,26;15,24;vérifié;https://s.org\n'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.lat, -4.26);
  assert.equal(rows[0]!.verif, 'verified');
  assert.throws(() => rowsFromTable([['ville'], ['x']]), /nom/);
});

function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const nb = Buffer.from(name), data = deflateRawSync(Buffer.from(text));
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(text.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(text.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nb, data); central.push(ch, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}
test('XLSX : chaînes partagées, nombres et texte en ligne', async () => {
  const x = zip({
    'xl/sharedStrings.xml': '<sst><si><t>nom</t></si><si><t>ville</t></si><si><t>Café &amp; Co</t></si><si><t>Pointe-Noire</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>latitude</t></is></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c><c r="C2"><v>-4.77</v></c></row></sheetData></worksheet>',
  });
  assert.deepEqual(await parseXlsx(x), [['nom', 'ville', 'latitude'], ['Café & Co', 'Pointe-Noire', '-4.77']]);
  await assert.rejects(parseXlsx(new Uint8Array(40)), /XLSX/);
});

test('validation : champs obligatoires et fiches incomplètes', () => {
  const [p] = prepareAll([{ ...base(), name: '', city: '', categoryId: null, description: '' }], cats, []);
  assert.ok(p!.issues.errors.some((e) => e.includes('Nom')) && p!.issues.errors.some((e) => e.includes('Ville')) && p!.issues.errors.some((e) => e.includes('Catégorie')));
  assert.ok(!canImport(p!));
  const [ok] = prepareAll([base()], cats, []);
  assert.deepEqual(ok!.issues.errors, []);
  assert.ok(ok!.issues.warnings.includes('Photo à trouver.'));
  const [nosrc] = prepareAll([{ ...base(), sources: [] }], cats, []);
  assert.equal(defaultSelected(nosrc!), false); // « vérifié » sans source → à vérifier
  const [novalid] = prepareAll([{ ...base(), verifiedBy: null }], cats, []);
  assert.equal(effectiveVerif(novalid!.row), 'to_check'); // CSV « vérifié » sans validateur nommé
  const [http] = prepareAll([{ ...base(), sources: ['http://x.org'] }], cats, []);
  assert.equal(effectiveVerif(http!.row), 'to_check'); // source non HTTPS
});

test('coordonnées : bornes, 0/0, pays, ville, absence', () => {
  assert.equal(checkCoords(95, 10, '', '').errors.length, 1);
  assert.equal(checkCoords(0, 0, '', '').errors.length, 1);
  assert.equal(checkCoords(Number.NaN, 10, '', '').errors.length, 1);
  assert.equal(checkCoords(-4.26, 15.24, 'République du Congo', 'Brazzaville').errors.length, 0);
  assert.equal(checkCoords(48.85, 2.35, 'République du Congo', 'Brazzaville').errors.length, 1);
  assert.equal(checkCoords(-4.3, 16.5, 'Congo', 'Brazzaville').warnings.length, 1);
  assert.equal(checkCoords(null, null, 'Congo', 'Brazzaville').warnings.length, 1);
  assert.equal(checkCoords(10, 10, 'Atlantide', 'X').warnings.length, 1);
});

test('catégories : réutilisation, synonyme, ambiguïté, inconnue', () => {
  assert.equal(matchCategory('musée', cats).id, 1);
  assert.equal(matchCategory('Museum', cats).kind, 'synonym');
  assert.equal(matchCategory('Restaurant', cats).id, 2);
  assert.equal(matchCategory('Parc', cats).kind, 'exact');
  assert.equal(matchCategory('Park', cats).kind, 'ambiguous'); // Parcs et Jardins sont le même groupe → choix manuel
  assert.equal(matchCategory('Cascade', cats).id, 3);
  assert.equal(matchCategory('Aéroport', cats).kind, 'none');
  const [p] = prepareAll([{ ...base(), categoryId: null, categoryLabel: 'Park' }], cats, []);
  assert.equal(p!.row.categoryId, null);
  assert.ok(p!.catNote);
});

test('doublons : base, identifiant de source, position, lot', () => {
  const ex: Existing[] = [{ id: 'a', name: 'Musée du Poto-Poto', city: 'Brazzaville', address: null, lat: -4.2634, lng: 15.2429, import_ref: 'osm:node/1' }];
  assert.equal(findDup({ ...base(), name: 'musee du poto poto' }, ex).level, 'sure');
  assert.equal(findDup({ ...base(), name: 'Autre', city: 'X', sourceRef: 'osm:node/1' }, ex).level, 'sure');
  assert.equal(findDup({ ...base(), name: 'Autre', lat: -4.26341, lng: 15.24291 }, ex).level, 'possible');
  assert.equal(findDup({ ...base(), name: 'Loin', lat: -4.3, lng: 15.3 }, ex).level, 'none');
  const ps = prepareAll([base(), { ...base(), key: 'y' }], cats, []);
  assert.equal(ps[1]!.dup.level, 'sure'); // doublon dans le même fichier
  assert.ok(!canImport(ps[1]!));
});

const ph = (o: Partial<{ url: string; source: string; author: string | null; license: string | null; licenseUrl: string | null }> = {}) =>
  ({ url: 'https://upload.wikimedia.org/x.jpg', source: 'https://commons.wikimedia.org/wiki/File:x.jpg', author: 'Jean', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', ...o });

test('licences : chaque licence est classée explicitement', () => {
  const ok = ['CC0', 'CC0 1.0', 'Public domain', 'Domaine public', 'CC BY 4.0', 'CC BY 3.0', 'CC BY-SA 4.0', 'CC BY-SA 3.0', 'cc-by-sa-3.0-de', 'CC BY 3.0 IGO'];
  const refused = ['CC BY-NC 4.0', 'CC BY-ND 4.0', 'CC BY-NC-SA 4.0', 'CC BY-NC-ND 4.0', 'Tous droits réservés', 'All rights reserved', 'Copyright', '© Copyright 2020', 'Fair use'];
  const unknown = ['Licence maison', 'GFDL', 'CC', 'Free to use', 'CC BY quelquechose'];
  for (const l of ok) assert.equal(photoLicense(l), 'ok', l);
  for (const l of refused) assert.equal(photoLicense(l), 'refused', l);
  for (const l of unknown) assert.equal(photoLicense(l), 'unknown', l);
  assert.equal(photoLicense(null), 'unknown');
  assert.equal(photoLicense(''), 'unknown');
});

test('photo admissible : toutes les métadonnées exigées', () => {
  assert.equal(photoCheck(ph()).state, 'eligible');
  assert.equal(photoCheck(ph({ license: 'CC0', author: null })).state, 'eligible');
  assert.equal(photoCheck(ph({ license: 'CC BY-NC 4.0' })).state, 'refused');
  assert.equal(photoCheck(ph({ license: 'CC BY-ND 4.0' })).state, 'refused');
  // Une autorisation explicite permet d'accepter une photo dont la licence publique
  // est inconnue/restrictive et dont l'auteur ou l'URL de licence ne sont pas fournis.
  assert.equal(photoCheck(ph({ license: null, author: null, licenseUrl: null, permissionConfirmed: true, permissionNote: 'Accord écrit reçu le 06/12/2026' })).state, 'eligible');
  assert.equal(photoCheck(ph({ license: 'CC BY-NC 4.0', permissionConfirmed: true, permissionNote: 'Autorisation écrite signée' })).state, 'eligible');
  assert.equal(photoCheck(ph({ license: null, author: null, licenseUrl: null, permissionConfirmed: true, permissionNote: 'court' })).state, 'incomplete');
  for (const bad of [{ license: null }, { license: 'Licence maison' }, { author: null }, { author: '  ' }, { source: '' }, { licenseUrl: null }, { url: 'http://x.org/a.jpg' }, { source: 'http://commons.wikimedia.org/x' }, { url: '' }]) {
    const c = photoCheck(ph(bad));
    assert.equal(c.state, 'incomplete', JSON.stringify(bad));
    assert.ok(c.reasons.length > 0);
  }
  assert.equal(photoCheck(null).state, 'incomplete');
  const [p] = prepareAll([{ ...base(), photo: ph({ license: 'CC BY-NC 4.0' }) }], cats, []);
  assert.ok(p!.issues.warnings.some((w) => w.startsWith('Photo écartée')));
  assert.ok(stateBadges(p!).includes('Photo refusée'));
  assert.ok(canImport(p!)); // une photo refusée ne bloque jamais l'importation du lieu
});

test('photo : seule une photo admissible ET acceptée est téléversée', async () => {
  const mk = (d: 'review' | 'accepted' | 'rejected', o = {}) => ({ ...base(), photo: ph(o), photoDecision: d });
  assert.equal(photoUsable(mk('review')), false);
  assert.equal(photoToUpload(mk('review')), null);
  assert.equal(photoUsable(mk('rejected')), false);
  assert.equal(photoToUpload(mk('rejected')), null);
  assert.equal(photoUsable(mk('accepted')), true);
  assert.ok(photoToUpload(mk('accepted')));
  assert.equal(photoUsable(mk('accepted', { license: 'CC BY-NC 4.0' })), false); // acceptée mais non admissible
  assert.equal(photoUsable(mk('accepted', { author: null })), false);
  assert.equal(photoToUpload({ ...base(), photo: null }), null);
  assert.deepEqual(['review', 'accepted', 'rejected'].map((d) => photoState(mk(d as 'review'))), ['review', 'accepted', 'rejected']);
  assert.equal(photoState(mk('accepted', { license: null })), 'rejected');
  // Import : le lieu est créé en brouillon dans tous les cas ; la photo n'est envoyée que si acceptée.
  const rows = [{ ...mk('review'), key: 'a', name: 'Alpha' }, { ...mk('rejected'), key: 'b', name: 'Bravo', lat: -4.3, lng: 15.3 }, { ...mk('accepted'), key: 'c', name: 'Charlie', lat: -4.4, lng: 15.4 }, { ...base(), key: 'd', name: 'Delta', lat: -4.5, lng: 15.5 }];
  const inserted: { name: string; status: string }[] = [], uploaded: string[] = [];
  const rep = await runImport(prepareAll(rows, cats, []), async (p) => {
    const ins = toInsert(p.row, 'u1');
    inserted.push({ name: ins.name, status: ins.status });
    if (photoToUpload(p.row)) uploaded.push(ins.name);
  });
  assert.equal(rep.imported.length, 4);
  assert.deepEqual(uploaded, ['Charlie']);
  assert.ok(inserted.every((x) => x.status === 'draft'));
});

test('photo : décision manuelle et état affiché', () => {
  const [a] = prepareAll([{ ...base(), photo: ph() }], cats, []);
  assert.ok(stateBadges(a!).includes('Photo à examiner'));
  assert.ok(!stateBadges(a!).includes('Photo acceptée'));
  const [ok] = prepareAll([{ ...base(), photo: ph(), photoDecision: 'accepted' }], cats, []);
  assert.ok(stateBadges(ok!).includes('Photo acceptée'));
  const [r] = prepareAll([{ ...base(), photo: ph(), photoDecision: 'rejected' }], cats, []);
  assert.ok(stateBadges(r!).includes('Photo refusée'));
  assert.ok(canImport(r!));
});

test('sources : OSM sans invention, Commons, requête', () => {
  const rows = mapOverpass([
    { type: 'node', id: 1, lat: -4.26, lon: 15.24, tags: { name: 'Basilique Sainte-Anne', historic: 'building', wikidata: 'Q123', wikimedia_commons: 'File:B.jpg', website: 'http://x.org' } },
    { type: 'way', id: 2, center: { lat: -4.27, lon: 15.25 }, tags: { name: 'Café du coin', amenity: 'cafe' } },
    { type: 'node', id: 3, lat: 1, lon: 1, tags: { amenity: 'cafe' } },
  ], { country: 'Congo', city: 'Brazzaville' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.verif, 'to_check'); // Wikidata présent mais non recoupé
  assert.equal(rows[0]!.website, ''); // http refusé
  assert.equal(rows[0]!.description, ''); // jamais inventée
  assert.equal(rows[1]!.verif, 'to_check'); // OSM seul : à vérifier
  assert.equal(rows[1]!.sourceRef, 'osm:way/2');
  const c = mapCommons({ query: { pages: { 1: { title: 'File:B.jpg', imageinfo: [{ thumburl: 'https://u/t.jpg', descriptionurl: 'https://c/B', extmetadata: { Artist: { value: '<a>Jean</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] } } } });
  assert.equal(c.get('File:B.jpg')!.author, 'Jean');
  assert.equal(c.get('File:B.jpg')!.licenseUrl, null); // jamais fabriquée
  assert.equal(photoCheck(c.get('File:B.jpg')!).state, 'incomplete'); // sans URL de licence
  const inc = mapCommons({ query: { pages: { 1: { title: 'File:C.jpg', imageinfo: [{ extmetadata: { Artist: { value: 'Unknown author' } } }] } } } }).get('File:C.jpg')!;
  assert.equal(inc.author, null);
  assert.equal(inc.license, null);
  assert.equal(inc.source, '');
  assert.equal(photoCheck(inc).state, 'incomplete');
  const solo = mapOverpass([{ type: 'node', id: 9, lat: -4.2, lon: 15.2, tags: { name: 'Lieu OSM seul' } }], { country: 'Congo', city: 'Brazzaville' })[0]!;
  assert.equal(solo.verif, 'to_check');
  const full = mapOverpass([{ type: 'node', id: 8, lat: -4.2, lon: 15.2, tags: { name: 'Tout lié', wikidata: 'Q1', website: 'https://a.org', wikipedia: 'fr:X' } }], { country: 'Congo', city: 'Brazzaville' })[0]!;
  assert.equal(full.verif, 'to_check'); // liens présents ≠ recoupés
  assert.equal(defaultSelected(prepareAll([full], cats, [])[0]!), false);
  assert.equal(full.description, ''); assert.equal(full.hours, ''); assert.equal(full.phone, '');
  assert.match(overpassQuery({ relation: 5 }, 'all'), /area\(3600000005\)/);
});

test('permissions : seuls admin et super_admin importent', () => {
  assert.ok(can('admin', 'places.import') && can('super_admin', 'places.import'));
  for (const r of ['moderator', 'creator', 'user'] as const) assert.equal(can(r, 'places.import'), false);
});

test('insertion : toujours brouillon, jamais publiée ; importation partielle en cas d’erreur', async () => {
  const ins = toInsert(base(), 'u1');
  assert.equal(ins.status, 'draft');
  assert.equal(ins.verification, 'declared'); // jamais « verified » automatiquement
  assert.equal(toInsert({ ...base(), verifiedBy: null }, 'u1').verification, 'unverified');
  assert.equal(ins.is_demo, false);
  assert.equal(ins.import_ref, null);
  const ps = prepareAll([{ ...base(), key: 'a', name: 'Alpha' }, { ...base(), key: 'b', name: 'Bravo', lat: -4.3, lng: 15.3 }, { ...base(), key: 'c', name: 'Charlie', lat: -4.4, lng: 15.4 }, { ...base(), key: 'd', name: 'Delta', lat: 48, lng: 2, verif: 'rejected' }], cats, []);
  const rep = await runImport(ps, async (p) => { if (p.row.name === 'Bravo') throw new Error('échec réseau'); return p.row.name === 'Alpha' ? ['photo non ajoutée'] : []; });
  assert.deepEqual(rep.imported.map((x) => x.name), ['Alpha', 'Charlie']);
  assert.equal(rep.errors.length, 1);
  assert.equal(rep.errors[0]!.message, 'échec réseau');
  assert.equal(rep.skipped.length, 1);
  assert.deepEqual(rep.imported[0]!.notes, ['photo non ajoutée']);
});

test('catégorie inconnue : nouvelle catégorie nécessaire, jamais affectée', () => {
  const [p] = prepareAll([{ ...base(), categoryId: null, categoryLabel: 'Aéroport' }], cats, []);
  assert.equal(p!.row.categoryId, null);
  assert.match(p!.catNote ?? '', /Nouvelle catégorie nécessaire/);
  assert.ok(stateBadges(p!).includes('Nouvelle catégorie nécessaire'));
  assert.ok(!canImport(p!));
  const [q] = prepareAll([{ ...base(), categoryId: null, categoryLabel: 'Musée' }], cats, []);
  assert.equal(q!.catAuto, true);
});

test('coordonnées manquantes ou invalides : états affichés, aucune invention', () => {
  const [m] = prepareAll([{ ...base(), lat: null, lng: null }], cats, []);
  assert.ok(stateBadges(m!).includes('Coordonnées manquantes'));
  assert.equal(m!.row.lat, null);
  const [i] = prepareAll([{ ...base(), lat: 120, lng: 0.5 }], cats, []);
  assert.ok(stateBadges(i!).includes('Coordonnées à vérifier'));
  assert.ok(!canImport(i!));
});

test('doublon : nom très proche dans la même ville = potentiel, rien n’est fusionné', () => {
  const ex: Existing[] = [{ id: 'a', name: 'Marché Total de Bacongo Centre', city: 'Brazzaville', address: null, lat: null, lng: null, import_ref: null }];
  const d = findDup({ ...base(), name: 'Marché Total Bacongo', lat: null, lng: null }, ex);
  assert.equal(d.level, 'possible');
  assert.ok(canImport(prepareAll([{ ...base(), name: 'Marché Total Bacongo', lat: null, lng: null }], cats, ex)[0]!));
});

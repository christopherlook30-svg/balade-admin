import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseCsv } from './csv.ts';
import { parseXlsx } from './xlsx.ts';
import { canImport, checkCoords, defaultSelected, findDup, matchCategory, photoLicense, prepareAll, rowsFromTable, runImport, toInsert, emptyRow, type Cat, type Existing } from './model.ts';
import { mapCommons, mapOverpass, overpassQuery } from './sources.ts';
import { can } from '../permissions.ts';

const cats: Cat[] = [{ id: 1, slug: 'musees', label_fr: 'Musées' }, { id: 2, slug: 'restaurants', label_fr: 'Restaurants' }, { id: 3, slug: 'nature', label_fr: 'Nature' }, { id: 4, slug: 'parcs', label_fr: 'Parcs' }, { id: 5, slug: 'jardins', label_fr: 'Jardins' }];
const base = () => ({ ...emptyRow('x'), name: 'Lieu test', city: 'Brazzaville', country: 'République du Congo', categoryId: 1, lat: -4.26, lng: 15.24, sources: ['https://exemple.org'], verif: 'verified' as const });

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

test('licences des photos : libres acceptées, NC/ND et inconnues refusées', () => {
  for (const l of ['CC BY-SA 4.0', 'CC BY 3.0', 'CC0', 'Public domain']) assert.equal(photoLicense(l), 'ok', l);
  for (const l of ['CC BY-NC 4.0', 'CC BY-ND 2.0', 'Tous droits réservés']) assert.equal(photoLicense(l), 'refused', l);
  assert.equal(photoLicense(null), 'unknown');
  const ph = { url: 'https://upload.wikimedia.org/x.jpg', source: 'https://commons.wikimedia.org/wiki/File:x.jpg', author: 'A', license: 'CC BY-NC 4.0', licenseUrl: null };
  const [p] = prepareAll([{ ...base(), photo: ph }], cats, []);
  assert.ok(p!.issues.warnings.some((w) => w.includes('licence')));
});

test('sources : OSM sans invention, Commons, requête', () => {
  const rows = mapOverpass([
    { type: 'node', id: 1, lat: -4.26, lon: 15.24, tags: { name: 'Basilique Sainte-Anne', historic: 'building', wikidata: 'Q123', wikimedia_commons: 'File:B.jpg', website: 'http://x.org' } },
    { type: 'way', id: 2, center: { lat: -4.27, lon: 15.25 }, tags: { name: 'Café du coin', amenity: 'cafe' } },
    { type: 'node', id: 3, lat: 1, lon: 1, tags: { amenity: 'cafe' } },
  ], { country: 'Congo', city: 'Brazzaville' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.verif, 'verified');
  assert.equal(rows[0]!.website, ''); // http refusé
  assert.equal(rows[0]!.description, ''); // jamais inventée
  assert.equal(rows[1]!.verif, 'to_check'); // OSM seul : à vérifier
  assert.equal(rows[1]!.sourceRef, 'osm:way/2');
  const c = mapCommons({ query: { pages: { 1: { title: 'File:B.jpg', imageinfo: [{ thumburl: 'https://u/t.jpg', descriptionurl: 'https://c/B', extmetadata: { Artist: { value: '<a>Jean</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] } } } });
  assert.equal(c.get('File:B.jpg')!.author, 'Jean');
  assert.match(overpassQuery({ relation: 5 }, 'all'), /area\(3600000005\)/);
});

test('permissions : seuls admin et super_admin importent', () => {
  assert.ok(can('admin', 'places.import') && can('super_admin', 'places.import'));
  for (const r of ['moderator', 'creator', 'user'] as const) assert.equal(can(r, 'places.import'), false);
});

test('insertion : toujours brouillon, jamais publiée ; importation partielle en cas d’erreur', async () => {
  const ins = toInsert(base(), 'u1');
  assert.equal(ins.status, 'draft');
  assert.equal(ins.verification, 'declared');
  const ps = prepareAll([{ ...base(), key: 'a', name: 'Alpha' }, { ...base(), key: 'b', name: 'Bravo', lat: -4.3, lng: 15.3 }, { ...base(), key: 'c', name: 'Charlie', lat: -4.4, lng: 15.4 }, { ...base(), key: 'd', name: 'Delta', lat: 48, lng: 2, verif: 'rejected' }], cats, []);
  const rep = await runImport(ps, async (p) => { if (p.row.name === 'Bravo') throw new Error('échec réseau'); return p.row.name === 'Alpha' ? ['photo non ajoutée'] : []; });
  assert.deepEqual(rep.imported.map((x) => x.name), ['Alpha', 'Charlie']);
  assert.equal(rep.errors.length, 1);
  assert.equal(rep.errors[0]!.message, 'échec réseau');
  assert.equal(rep.skipped.length, 1);
  assert.deepEqual(rep.imported[0]!.notes, ['photo non ajoutée']);
});

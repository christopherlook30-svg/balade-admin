import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { navDecision, UNSAVED_MSG } from './navigation.ts';

test('page déjà ouverte : jamais de confirmation, le dirty est préservé', () => {
  let asked = 0;
  const d = navDecision('places', 'places', true, () => { asked++; return true; });
  assert.equal(d, 'same-page');
  assert.equal(asked, 0);
});

test('dirty sans confirmation acceptée : on reste (blocked)', () => {
  const msgs: string[] = [];
  const d = navDecision('places', 'reports', true, (m) => { msgs.push(m); return false; });
  assert.equal(d, 'blocked');
  assert.deepEqual(msgs, [UNSAVED_MSG]);
});

test('dirty avec confirmation acceptée : on part', () => {
  const d = navDecision('places', 'reports', true, () => true);
  assert.equal(d, 'leave');
});

test('sans dirty : aucune confirmation, on part', () => {
  let asked = 0;
  const d = navDecision('places', 'reports', false, () => { asked++; return true; });
  assert.equal(d, 'leave');
  assert.equal(asked, 0);
});

// Régressions sur le câblage réel (les hooks React ne tournent pas dans node:test) :
// on vérifie la source des pages, comme moderation.test.ts le fait déjà.
const src = (p: string) => readFileSync(new URL(`../pages/${p}`, import.meta.url), 'utf8');

test('Places : l’éditeur marque dirty à chaque édition et l’efface à l’enregistrement', () => {
  const places = src('Places.tsx');
  assert.match(places, /const set = <K extends keyof F>\(k: K, v: F\[K\]\) => \{[\s\S]*?fRef\.current[\s\S]*?markDirty\(true\);[\s\S]*?\}/);
  assert.match(places, /verification: 'verified' \}\); markDirty\(true\); \}\}/);
});

test('Places : le save préserve les saisies faites pendant la sauvegarde et garde dirty si nécessaire', () => {
  const places = src('Places.tsx');
  // fRef = dernier état rendu, pas le f figé au clic
  assert.match(places, /const saved = \{ \.\.\.fRef\.current, id \};[\s\S]*?setF\(saved\);/);
  assert.equal(/setF\(\{ \.\.\.f, id \}\)/.test(places), false, 'ne jamais réécrire avec le f capturé au début du save');
  // dirty n'est effacé que si aucune édition n'est survenue pendant le save
  assert.match(places, /if \(edits\.current === editsAtSave\) markDirty\(false\);/);
  assert.match(places, /const editsAtSave = edits\.current;/);
});

test('Places : le bouton Retour de l’éditeur demande confirmation (comme la navigation)', () => {
  const places = src('Places.tsx');
  assert.match(places, /onClose=\{\(\) => \{ if \(dirty && !window\.confirm\(UNSAVED_MSG\)\) return; setEditing\(null\); markDirty\(false\); list\.reload\(\); \}\}/);
});

test('Places : suppression photo base d’abord, stockage ensuite, orphelin toujours signalé', () => {
  const places = src('Places.tsx');
  const fn = places.slice(places.indexOf('const removePhoto'), places.indexOf('const togglePhoto'));
  const db = fn.indexOf("sb.from('place_photos').delete()");
  const storage = fn.indexOf('sb.storage.from(bucket).remove(');
  assert.ok(db > 0 && storage > 0 && db < storage, 'la ligne doit être supprimée avant les fichiers');
  // L'avertissement ne doit pas être un toast écrasé par le toast de réussite de run() :
  // on lève une erreur après le reload, run() l'affiche alors en erreur.
  assert.equal(/if \(orphan\) toast\(/.test(fn), false, 'pas de toast interne écrasable');
  assert.match(fn, /if \(orphan\) throw new Error\('Photo retirée de la fiche/);
});

test('App : les deux boutons de déconnexion passent par le garde et réinitialisent dirty', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.equal(/sb\.auth\.signOut\(\)/.test(app.replace(/await sb\.auth\.signOut\(\);/, '')), false,
    'aucun appel direct à signOut hors du handler protégé');
  assert.match(app, /const signOut = async \(\) => \{\n\s*if \(dirty && !window\.confirm\(UNSAVED_MSG\)\) return;\n\s*const \{ error \} = await sb\.auth\.signOut\(\);\n\s*if \(error\) \{ setProblem\('Déconnexion impossible/);
  assert.equal((app.match(/onClick=\{\(\) => void signOut\(\)\}/g) ?? []).length, 4);
});

test('Login : Entrée ne contourne pas le disabled du bouton (champs vides ou busy)', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /const go = async \(\) => \{\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(busy \|\| !email\.trim\(\) \|\| !pw\) return;/);
});

test('App : la navigation utilise navDecision et ne reset pas sur la page courante', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /navDecision\(page, id, dirty, window\.confirm\)/);
  assert.match(app, /if \(decision === 'same-page'\) \{ setMore\(false\); return; \}/);
  assert.equal(/Quitter sans enregistrer \?/.test(app), false, 'le message vit dans UNSAVED_MSG');
});

test('Login : les erreurs de réinitialisation sont affichées en erreur', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /\/\^\(Connexion impossible\|Envoi impossible\|Indiquez votre e-mail\)/);
});

test('Places : les champs sont mis à jour depuis la dernière ref, pas un rendu périmé', () => {
  const places = src('Places.tsx');
  assert.match(places, /const next = \{ \.\.\.fRef\.current, \[k\]: v \};\s*fRef\.current = next;\s*setF\(next\);/);
});

test('Places : une sauvegarde terminée après fermeture ne réinjecte pas le formulaire', () => {
  const places = src('Places.tsx');
  assert.match(places, /const active = useRef\(true\);\s*useEffect\(\(\) => \(\) => \{ active\.current = false; \}, \[\]\);/);
  assert.match(places, /if \(!active\.current\) return;[\s\S]*?const saved =/);
});

test('App : une adresse e-mail composée d’espaces ne permet pas de lancer la connexion', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /if \(busy \|\| !email\.trim\(\) \|\| !pw\) return;/);
  assert.match(app, /disabled=\{busy \|\| !email\.trim\(\) \|\| !pw\}/);
});

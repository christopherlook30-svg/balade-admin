# Importation de lieux — mode d'emploi

**Qui peut importer ?** `admin` et `super_admin` (menu « Importation »). Les droits réels sont imposés par Supabase (RLS), pas seulement par l'interface.

## 1. Préparer
- **Fichier** : CSV ou XLSX, 1re ligne = titres (`nom` obligatoire ; `ville`, `categorie`, `pays`, `latitude`, `longitude`, `source`, `statut`, `photo_url`, `photo_source`, `photo_auteur`, `photo_licence`…). Un modèle vide est téléchargeable dans la page.
- **Collecte** : saisir pays + ville + type. Source : OpenStreetMap (Nominatim/Overpass), Wikidata et Wikimedia Commons. La collecte est limitée à 300 résultats et **jamais exhaustive**. Les champs inconnus restent vides.

## 2. Vérifier
- Tableau : catégorie, ville, adresse, GPS (lien carte), photo, sources, vérification, doublon, erreurs ; clic sur « Fiche » pour corriger.
- **Vérifié** = source présente (CSV : colonne `source` ; OSM : recoupement Wikidata / site officiel / Wikipédia). OSM seul = **À vérifier**.
- Coordonnées : bornes, 0/0, pays, éloignement de la ville. Doublons : identifiant de source, nom+ville, position < 50 m, adresse (base et fichier).
- Catégories : réutilisation des catégories existantes (nom, pluriel, synonymes) ; ambigu ou inconnue = choix manuel. Aucune catégorie n'est créée ni modifiée automatiquement (créez-la dans « Catégories »).
- Photos : importées seulement si source + licence libre (CC0, domaine public, CC BY, CC BY-SA). NC/ND/inconnue = ignorée → « Photo à trouver ».

## 3. Importer
Tout est inséré en **brouillon** (`draft`), vérification `declared` ou `unverified` ; la publication reste manuelle dans « Lieux ». Une erreur sur une fiche n'arrête pas les autres ; bilan final (importés / ignorés / erreurs).

## Déploiement
1. Appliquer `supabase/migrations/0010_import_lieux.sql` (SQL Editor ou `supabase db push`).
2. Aucune Edge Function ni variable d'environnement nouvelle : l'import utilise la clé « anon » et la session de l'administrateur. La clé `service_role` n'est jamais utilisée dans le navigateur.
3. Reconstruire et déployer l'admin comme d'habitude (`npm run build`).

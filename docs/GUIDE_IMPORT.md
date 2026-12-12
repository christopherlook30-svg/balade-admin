# Importation de lieux — mode d'emploi

**Qui peut importer ?** `admin` et `super_admin` (menu « Importation »). Les droits réels sont imposés par Supabase (RLS), pas seulement par l'interface.

## 1. Préparer
- **Fichier** : CSV ou XLSX, 1re ligne = titres (`nom` obligatoire ; `ville`, `categorie`, `pays`, `latitude`, `longitude`, `source`, `statut`, `photo_url`, `photo_source`, `photo_auteur`, `photo_licence`…). Un modèle vide est téléchargeable dans la page.
- **Collecte** : saisir pays + ville + type. Source : OpenStreetMap (Nominatim/Overpass), Wikidata et Wikimedia Commons. La collecte est limitée à 300 résultats et **jamais exhaustive**. Les champs inconnus restent vides.

## 2. Vérifier
- Tableau : catégorie, ville, adresse, GPS (lien carte), photo, sources, vérification, doublon, erreurs ; clic sur « Fiche » pour corriger.
- **Vérifié** n'est jamais automatique. Les lieux OSM (même avec Wikidata, site ou Wikipédia) sont **À vérifier** ; vous les passez à « Vérifié » dans la fiche après contrôle. CSV : « vérifié » exige une colonne `source` (https) ET une colonne `verifie_par` (nom du validateur), sinon « à vérifier ». L'import n'écrit jamais `verified` en base (`declared` au mieux).
- Coordonnées : bornes, 0/0, pays, éloignement de la ville. Doublons : identifiant de source, nom+ville, position < 50 m, adresse (base et fichier).
- Catégories : réutilisation des catégories existantes (nom, pluriel, synonymes) ; ambigu ou inconnue = choix manuel. Aucune catégorie n'est créée ni modifiée automatiquement (créez-la dans « Catégories »).
- Photos : admissibles seulement avec image https, page source https, licence reconnue (CC0, domaine public, CC BY, CC BY-SA), URL de licence et auteur (sauf CC0/domaine public). NC, ND, tous droits réservés, inconnue ou incomplète = écartée (le lieu s'importe quand même). Vous voyez miniature, auteur, licence et liens. Une photo admissible reste « À examiner » et **n'est pas téléversée** tant que vous ne cliquez pas « Accepter la photo » ; « Écarter » la refuse. Seules les photos « Acceptées » sont envoyées ; le lieu s'importe dans tous les cas. Une photo importée a **toujours `rights_confirmed = false`** (invisible du public) : confirmez les droits dans « Lieux » après vérification que la photo montre bien le lieu.

## 3. Importer
Seules les fiches « Prêt à importer » sont cochées par défaut. Tout est inséré en **brouillon** (`draft`), vérification `declared` ou `unverified` ; la publication reste manuelle dans « Lieux ». Une erreur sur une fiche n'arrête pas les autres ; bilan final (importés / ignorés / erreurs).

## Transfert fiable des photos (fonction serveur)

Le téléchargement des images externes ne doit plus être fait depuis le navigateur : de nombreux hébergeurs bloquent les requêtes cross-origin (CORS). La page d'import appelle désormais la fonction Supabase Edge `import-place-photo`, qui :
- vérifie le JWT de la session et le rôle `admin` / `super_admin` dans `profiles` ;
- télécharge l'image côté serveur (sans dépendre du CORS du navigateur) ;
- refuse les redirections, les formats autres que JPEG/PNG/WebP et les fichiers de plus de 12 Mo ;
- limite les hôtes d'image à `upload.wikimedia.org`, `images.unsplash.com`, `images.pexels.com` et `images.pexels-cdn.com` pour éviter qu'une URL arbitraire ne serve à accéder à des ressources internes ;
- stocke d'abord l'image dans le bucket privé `proposal-photos`, sous `moderation/{placeId}/...`, puis enregistre ses métadonnées dans `place_photos` avec `rights_confirmed = false` ;
- supprime le fichier privé si l'insertion des métadonnées échoue ;
- ne rend jamais une photo publique au moment de l'import.

### Déploiement requis

Depuis le projet Supabase lié à Balade :

```bash
supabase functions deploy import-place-photo
```

La fonction utilise les variables Supabase disponibles dans l'environnement Edge (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`). La clé service_role reste exclusivement côté serveur et ne doit jamais être ajoutée aux variables Vite ni au navigateur. La migration `0002_admin.sql` doit déjà avoir créé le bucket public `place-photos`.

Après déploiement, une photo transférée est toujours créée avec `rights_confirmed = false` et reste dans le bucket privé `proposal-photos`. Dans « Lieux », un administrateur peut examiner l'aperçu privé puis confirmer les droits : le fichier et sa vignette sont copiés vers `place-photos`, et le chemin en base est mis à jour. Si les droits sont retirés, le fichier est replacé dans le bucket privé avant de repasser à `rights_confirmed = false`. Les suppressions nettoient le fichier et sa vignette dans le bon bucket.

En cas d'échec de transfert, le bilan d'import affiche l'erreur en rouge ; le lieu reste importé en brouillon, sans photo publique. Le service utilise la clé `service_role` exclusivement côté Edge Function pour les opérations Storage protégées ; elle ne doit jamais être ajoutée aux variables Vite ni au navigateur.

**Important :** les images d'autres hébergeurs doivent d'abord être ajoutées explicitement à la liste blanche de la fonction après examen de leur sécurité. Une prévisualisation visible dans le navigateur ne garantit pas que le serveur puisse télécharger l'image.

## État du déploiement (12 décembre 2026)

- Bucket `place-photos` : public, réservé aux photos dont les droits ont été confirmés.
- Bucket `proposal-photos` : privé, utilisé pour les photos en attente et les photos de propositions.
- Edge Function `import-place-photo` : active en version 6, `verify_jwt = true`.
- La PR Admin #9 a été fusionnée ; la CI (tests/build/lint) et le déploiement GitHub Pages ont réussi.
- Les politiques Storage et la fonction SQL de promotion des photos doivent rester en place. Ne pas rétablir l'ancien flux qui envoyait directement les photos importées dans `place-photos`.

La fonction Edge utilise `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` côté serveur. La clé `service_role` n'est jamais exposée dans le bundle Vite.

## Test de recette à réaliser dans l'interface

1. Importer un lieu de test avec une photo admissible (source HTTPS, licence et auteur vérifiables).
2. Contrôler que le lieu est en brouillon, que la ligne photo a `rights_confirmed = false` et que le fichier se trouve dans `proposal-photos`, pas dans `place-photos`.
3. Ouvrir la fiche dans « Lieux » : l'aperçu doit fonctionner via une URL signée, sans rendre le fichier public.
4. Confirmer les droits : vérifier que le fichier et la vignette sont copiés dans `place-photos`, que le chemin de la ligne est mis à jour et que `rights_confirmed = true`.
5. Retirer les droits : vérifier que le fichier public est supprimé, qu'une copie privée existe et que `rights_confirmed = false`.
6. Supprimer la photo : vérifier le nettoyage du fichier et de la vignette dans le bucket approprié.

## Migrations et historique

La table `place_photos` et le champ `rights_confirmed` existaient déjà. Le bucket privé `proposal-photos`, ses politiques Storage et la RPC transactionnelle de promotion des photos sont gérés par les migrations du dépôt mobile `christopherlook30-svg/bonplan` (`supabase/migrations/`) et figurent dans l'historique du projet Supabase de production. La migration `0010_import_lieux.sql` est également déjà appliquée. La PR Admin #9 apporte le code d'interface et le flux de modération ; elle ne demande pas de réappliquer ces migrations.

Ne pas appliquer une migration ancienne une seconde fois et ne pas supprimer le bucket privé ou les politiques associées. Pour une nouvelle base de test, utiliser les migrations versionnées du dépôt mobile dans l'ordre, puis vérifier les buckets et politiques avec `docs/ETAT_PROJET.md`.

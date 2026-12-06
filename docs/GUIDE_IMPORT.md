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
- stocke l'image dans le bucket `place-photos`, puis enregistre ses métadonnées dans `place_photos` ;
- supprime le fichier si l'insertion des métadonnées échoue.

### Déploiement requis

Depuis le projet Supabase lié à Balade :

```bash
supabase functions deploy import-place-photo
```

La fonction utilise les variables Supabase disponibles dans l'environnement Edge (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`). La clé service_role reste exclusivement côté serveur et ne doit jamais être ajoutée aux variables Vite ni au navigateur. La migration `0002_admin.sql` doit déjà avoir créé le bucket public `place-photos`.

Après déploiement, une photo transférée est toujours créée avec `rights_confirmed = false` : elle reste invisible du public jusqu'à validation manuelle dans « Lieux ». En cas d'échec, le bilan d'import affiche désormais l'erreur de transfert en rouge ; le lieu reste importé en brouillon, sans photo.

**Important :** les images d'autres hébergeurs doivent d'abord être ajoutées explicitement à la liste blanche de la fonction après examen de leur sécurité. Une prévisualisation visible dans le navigateur ne garantit pas que le serveur puisse télécharger l'image.

## Déploiement
1. Appliquer `supabase/migrations/0010_import_lieux.sql` (SQL Editor ou `supabase db push`).
2. Aucune Edge Function ni variable d'environnement nouvelle : l'import utilise la clé « anon » et la session de l'administrateur. La clé `service_role` n'est jamais utilisée dans le navigateur.
3. Reconstruire et déployer l'admin comme d'habitude (`npm run build`).

## Cette correction
Aucune nouvelle migration : `rights_confirmed` existe déjà (défaut `false`). Rien n'a été appliqué sur Supabase.
Tester : `npm test` (aucune connexion nécessaire), puis importer 2-3 lieux sur un projet Supabase de test et contrôler dans « Lieux » que le statut est « Brouillon » et les droits photo « NON confirmés ».

# Propositions de lieux par les membres

1. **Base de données** : SQL Editor Supabase → lancez `supabase/migrations/0011_propositions.sql` (après 0010).
2. **Site admin** : publiez cette version. Page **Propositions** : liste (en attente / publiées / refusées), détail complet de chaque lieu (position, photos, prix, doublons possibles, compte proposant et son historique), puis « Approuver et publier » ou « Refuser » (motif obligatoire, visible par le membre dans « Mes propositions »).
3. **Application** : Profil → « Proposer un lieu » et « Mes propositions ». Les catégories du formulaire sont celles de l'application : si vous en ajoutez une dans l'admin, elle apparaît automatiquement dans le formulaire.
4. **Règles appliquées par le serveur** : compte connecté obligatoire, 5 propositions par jour et par compte, 4 photos au plus, catégorie existante, position valide, droits sur les photos confirmés. Une proposition n'est jamais publiée sans validation.
5. **Page de confidentialité** : `public/confidentialite.html` est générée depuis le texte de l'app : `node scripts/build-privacy-page.mjs > ../balade-admin/public/confidentialite.html` (dans le projet de l'app).

## Badges (migration 0012)
Lancez `supabase/migrations/0012_badges.sql` après la 0011. Règles : « Équipe Balade » pour les rôles modérateur, administrateur et super administrateur (toujours affiché) ; « Premium » pour un abonnement actif (le membre peut le masquer dans Mon compte). Un compte qui est à la fois équipe et Premium n'affiche que « Équipe Balade ». Les badges apparaissent sur les avis, sur la mention « Proposé par » et sur le profil.

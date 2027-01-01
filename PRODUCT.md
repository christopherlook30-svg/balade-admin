# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Un seul opérateur : le propriétaire de Balade, sur téléphone Android, en sessions courtes. Il publie et corrige le contenu de l'app (lieux, photos, prix, annonces), puis traite ce qui bloque. Des rôles staff existent (super administrateur, administrateur, modérateur, créateur partenaire) mais l'usage quotidien est solo ; les partenaires peuvent proposer des lieux, toujours soumis à validation.

## Product Purpose

Back-office privé de l'app Balade (découverte de lieux à Brazzaville). Il rend le contenu de l'app exact, complet et publiable : créer et enrichir les lieux, valider les propositions, modérer avis et signalements, gérer annonces, villes, premium et réglages. Succès = un lieu réel, vérifié et publiable est saisi depuis le téléphone sans erreur de données.

## Positioning

C'est l'outil interne d'une seule app, pas un SaaS générique : chaque écran est branché aux tables et règles Supabase de Balade, en français, avec les catégories, quartiers, prix en FCFA et partenaires réels de Brazzaville. Sa contrainte distinctive est de rester utilisable sur un téléphone, sans bureau, pour un opérateur solo.

## Operating Context

Téléphone Android d'abord ; un ordinateur peut servir occasionnellement. Sessions courtes et fractionnées : ouvrir, voir ce qui attend, publier ou corriger, fermer. Connexion au serveur Supabase saisie une fois par appareil (URL + clé publique anon), puis connexion e-mail/mot de passe. Publication statique via GitHub Pages. Données de l'app : lieux, photos, avis, signalements, messages, statistiques anonymes.

## Capabilities and Constraints

- 22 pages filtrées par rôle : file « À traiter », propositions, lieux, importation, annonces, rapports, statut en direct, soumissions, signalements, messages, avis, catégories, villes, promotion, erreurs de l'app, premium, utilisateurs, réglages, candidatures, campagnes, packs, demandes.
- Rôles appliqués côté serveur par RLS ; masquer un bouton ne suffit pas.
- Seule la clé publique « anon » est utilisée ; la clé service_role ne doit jamais entrer dans l'admin.
- Contraintes techniques confirmées : React 19 + Vite, Supabase (auth, base, stockage), hébergement statique GitHub Pages, niveau gratuit Supabase (quotas et mise en pause).
- Thème clair par défaut, sombre et automatique.
- Langue de l'interface : français ; montants en FCFA ; quartiers et villes de Brazzaville.
- Faits non décidés : aucune cible d'audience publique, aucune promesse de disponibilité, aucun chiffre d'usage à afficher.

## Brand Commitments

Nom : Balade. Voix française, directe, sans jargon technique pour les actions courantes. L'admin reste un outil privé : pas de marketing, pas de promesse commerciale inventée.

## Evidence on Hand

- Code et écrans réels : `src/App.tsx`, `src/pages/*`, `src/styles.css`, `src/theme.ts`.
- Rôles et procédures réels : `docs/GUIDE_ADMIN.md`, `supabase/migrations/*`.
- L'app mobile et ses captures existent hors de ce dépôt.
- Aucune métrique, aucun témoignage, aucun client payant à citer : ne rien inventer.

## Product Principles

1. Le téléphone est la surface de travail : une action principale doit rester atteignable au pouce, sans zoom.
2. Publier vite et juste : le chemin « créer un lieu → vérifier → publier » prime sur toute autre fonction.
3. Ne montrer que ce qui est actionnable maintenant ; le reste attend derrière « Plus ».
4. La vérité des données avant l'esthétique : prix, coordonnées et sources restent explicites et vérifiables.
5. Aucune action destructrice sans conséquence visible (ce qui sera supprimé, ce qui peut être restauré).

## Accessibility & Inclusion

Non établi explicitement. Contraintes observées : usage au pouce sur téléphone, connexions possiblement lentes, interface en français.

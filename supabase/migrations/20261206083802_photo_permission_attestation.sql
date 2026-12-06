-- Balade — attestation d'autorisation des photos importées.
-- Cette migration correspond à la migration déjà appliquée sur le projet Supabase
-- (version 20261206083802). IF NOT EXISTS permet de garder le dépôt aligné sans
-- modifier les données existantes.

alter table public.place_photos
  add column if not exists permission_confirmed_by uuid references auth.users(id) on delete set null,
  add column if not exists permission_confirmed_at timestamptz,
  add column if not exists permission_note text;

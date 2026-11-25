-- Balade — migration 0011 : propositions de lieux par les membres (validation obligatoire par l'administration).
-- Elle ne fait qu'AJOUTER. À lancer dans le SQL Editor de Supabase, après 0010.

alter table places add column if not exists proposed_by uuid references profiles(id) on delete set null;
alter table places add column if not exists proposer_name text;      -- pseudo affiché publiquement : « Proposé par … »
alter table places add column if not exists proposer_avatar text;
alter table places add column if not exists rejected_reason text;    -- motif de refus, visible par le proposant
alter table places add column if not exists moderated_by uuid references profiles(id) on delete set null;
alter table places add column if not exists moderated_at timestamptz;
create index if not exists places_proposed_by_idx on places (proposed_by) where proposed_by is not null;

-- Un membre ne peut plus modifier sa proposition après l'envoi (sinon il pourrait changer l'auteur affiché).
drop policy if exists places_creator_update_own on places;
create policy places_creator_update_own on places for update
  using (created_by = auth.uid() and status in ('pending','draft') and proposed_by is null)
  with check (created_by = auth.uid() and status = 'pending');

-- Envoi des photos : seulement dans son propre dossier proposals/<identifiant>/
drop policy if exists proposal_photos_insert on storage.objects;
create policy proposal_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'place-photos' and (storage.foldername(name))[1] = 'proposals' and (storage.foldername(name))[2] = auth.uid()::text);

-- Proposer un lieu (compte connecté) : toujours « en attente », jamais publié directement.
create or replace function public.propose_place(
  p_name text, p_category text, p_city text, p_neighborhood text, p_address text, p_description text,
  p_lat double precision, p_lng double precision, p_price_basis text, p_price_amount numeric, p_photos text[], p_rights boolean
) returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); prof profiles; cat int; pid uuid; ph text; i int := 0; nb int;
begin
  if uid is null then raise exception 'Connectez-vous pour proposer un lieu.'; end if;
  select * into prof from profiles where id = uid;
  if not found then raise exception 'Profil introuvable.'; end if;
  select count(*) into nb from places where proposed_by = uid and created_at > now() - interval '24 hours';
  if nb >= 5 then raise exception 'Limite atteinte : 5 propositions par jour. Réessayez demain.'; end if;
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 120 then raise exception 'Nom du lieu invalide.'; end if;
  select id into cat from categories where slug = p_category;
  if cat is null then raise exception 'Catégorie inconnue.'; end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then raise exception 'Position invalide.'; end if;
  p_city := btrim(coalesce(p_city, ''));
  if char_length(p_city) < 2 or char_length(p_city) > 80 then raise exception 'Ville invalide.'; end if;
  if p_price_basis not in ('free', 'per_person', 'per_group') then raise exception 'Type de prix invalide.'; end if;
  if p_price_basis <> 'free' and (p_price_amount is null or p_price_amount < 0 or p_price_amount > 10000000) then raise exception 'Montant invalide.'; end if;
  p_photos := coalesce(p_photos, '{}');
  if coalesce(array_length(p_photos, 1), 0) > 4 then raise exception 'Maximum 4 photos.'; end if;
  if coalesce(array_length(p_photos, 1), 0) > 0 and not coalesce(p_rights, false) then raise exception 'Confirmez que vous avez le droit de publier ces photos.'; end if;
  foreach ph in array p_photos loop
    if ph !~ ('^proposals/' || uid::text || '/[A-Za-z0-9_-]+\.jpg$') then raise exception 'Photo invalide.'; end if;
  end loop;
  insert into places (name, description, category_id, city, neighborhood, address, lat, lng, status, verification, is_demo, created_by, proposed_by, proposer_name, proposer_avatar)
  values (p_name, nullif(left(btrim(coalesce(p_description, '')), 1000), ''), cat, p_city,
          nullif(left(btrim(coalesce(p_neighborhood, '')), 80), ''), nullif(left(btrim(coalesce(p_address, '')), 160), ''),
          p_lat, p_lng, 'pending', 'unverified', false, uid, uid,
          left(coalesce(nullif(btrim(prof.display_name), ''), 'Membre'), 40), prof.avatar_url)
  returning id into pid;
  if p_price_basis = 'free' then
    insert into price_ranges (place_id, basis) values (pid, 'free');
  else
    insert into price_ranges (place_id, basis, kind, min_amount, currency) values (pid, p_price_basis::price_basis, 'estimated', p_price_amount, 'XAF');
  end if;
  foreach ph in array p_photos loop
    i := i + 1;
    insert into place_photos (place_id, storage_path, credit, rights_confirmed, sort)
    values (pid, ph, 'Proposé par ' || left(coalesce(nullif(btrim(prof.display_name), ''), 'un membre'), 40), false, i);
  end loop;
  return pid;
end $$;
revoke all on function public.propose_place(text, text, text, text, text, text, double precision, double precision, text, numeric, text[], boolean) from public, anon;
grant execute on function public.propose_place(text, text, text, text, text, text, double precision, double precision, text, numeric, text[], boolean) to authenticated;

-- Modération : approuver (publie le lieu et valide ses photos) ou refuser (motif obligatoire, visible par le membre).
create or replace function public.moderate_proposal(p_id uuid, p_action text, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare pl places; prof profiles;
begin
  if not current_role_is('moderator', 'admin', 'super_admin') then raise exception 'Accès refusé.'; end if;
  select * into pl from places where id = p_id and proposed_by is not null for update;
  if not found then raise exception 'Proposition introuvable.'; end if;
  if p_action = 'approve' then
    select * into prof from profiles where id = pl.proposed_by;
    update places set status = 'published', rejected_reason = null, moderated_by = auth.uid(), moderated_at = now(),
      proposer_name = coalesce(left(nullif(btrim(prof.display_name), ''), 40), proposer_name),
      proposer_avatar = coalesce(prof.avatar_url, proposer_avatar)
    where id = p_id;
    update place_photos set rights_confirmed = true where place_id = p_id;
  elsif p_action = 'reject' then
    if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'Indiquez un motif de refus.'; end if;
    update places set status = 'archived', rejected_reason = left(btrim(p_reason), 300), moderated_by = auth.uid(), moderated_at = now() where id = p_id;
  else
    raise exception 'Action invalide.';
  end if;
end $$;
revoke all on function public.moderate_proposal(uuid, text, text) from public, anon;
grant execute on function public.moderate_proposal(uuid, text, text) to authenticated;

-- Doublons possibles : même nom ou à moins de 150 m (personnel seulement).
create or replace function public.place_duplicates(p_id uuid) returns table (id uuid, name text, status place_status, meters int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not current_role_is('moderator', 'admin', 'super_admin') then raise exception 'Accès refusé.'; end if;
  return query
  select d.id, d.name, d.status, d.meters from (
    select o.id, o.name, o.status,
           (6371000 * 2 * asin(least(1, sqrt(power(sin(radians(o.lat - p.lat) / 2), 2) + cos(radians(p.lat)) * cos(radians(o.lat)) * power(sin(radians(o.lng - p.lng) / 2), 2)))))::int as meters
    from places p join places o on o.id <> p.id
    where p.id = p_id and p.lat is not null and p.lng is not null and o.lat is not null and o.lng is not null
  ) d
  where d.meters <= 150 or lower(btrim(d.name)) = (select lower(btrim(x.name)) from places x where x.id = p_id)
  order by d.meters limit 8;
end $$;
revoke all on function public.place_duplicates(uuid) from public, anon;
grant execute on function public.place_duplicates(uuid) to authenticated;

-- Suppression d'un compte : la mention « Proposé par » (pseudo, photo, crédit des photos) disparaît ; les lieux et leurs photos restent.
create or replace function public.clear_proposer_on_profile_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update place_photos set credit = null where place_id in (select p.id from places p where p.proposed_by = old.id);
  update places set proposer_name = null, proposer_avatar = null where proposed_by = old.id;
  return old;
end $$;
drop trigger if exists profiles_clear_proposer on profiles;
create trigger profiles_clear_proposer before delete on profiles for each row execute function public.clear_proposer_on_profile_delete();

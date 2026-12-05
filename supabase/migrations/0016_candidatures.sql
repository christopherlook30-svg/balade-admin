-- Balade — migration 0016 : candidatures partenaire / commerçant et comptes commerçants.
-- N'ajoute que des tables et des fonctions. Le rôle « creator » (créateur partenaire) reste inchangé : il s'affiche « Partenaire ».
-- Aucune écriture directe : tout passe par des fonctions qui vérifient qui demande quoi.

create table if not exists role_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('partner', 'merchant')),
  status text not null default 'pending' check (status in ('pending', 'needs_info', 'accepted', 'rejected')),
  phone text not null check (char_length(phone) between 6 and 25),
  city text not null check (char_length(city) between 2 and 80),
  business_name text check (business_name is null or char_length(business_name) between 2 and 120),
  message text not null check (char_length(message) between 20 and 2000),
  reviewer_note text check (reviewer_note is null or char_length(reviewer_note) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
-- Une seule candidature ouverte par personne et par type.
create unique index if not exists role_applications_one_open on role_applications (user_id, kind) where status in ('pending', 'needs_info');
create index if not exists role_applications_status_idx on role_applications (status, created_at desc);
alter table role_applications enable row level security;
drop policy if exists role_applications_own_read on role_applications;
create policy role_applications_own_read on role_applications for select using (user_id = auth.uid());
drop policy if exists role_applications_staff_read on role_applications;
create policy role_applications_staff_read on role_applications for select using (current_role_is('admin', 'super_admin'));

create table if not exists merchant_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  business_name text,
  approved_at timestamptz not null default now(),
  approved_by uuid references auth.users(id) on delete set null
);
alter table merchant_accounts enable row level security;
drop policy if exists merchant_own_read on merchant_accounts;
create policy merchant_own_read on merchant_accounts for select using (user_id = auth.uid());
drop policy if exists merchant_staff_read on merchant_accounts;
create policy merchant_staff_read on merchant_accounts for select using (current_role_is('admin', 'super_admin'));

-- Envoyer une candidature.
create or replace function public.submit_application(p_kind text, p_phone text, p_city text, p_business text, p_message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r user_role; n int; new_id uuid;
begin
  if uid is null then raise exception 'Connectez-vous pour envoyer une candidature.'; end if;
  if p_kind not in ('partner', 'merchant') then raise exception 'Type de candidature inconnu.'; end if;
  if not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then
    raise exception 'Confirmez d''abord votre adresse e-mail (lien reçu à l''inscription).';
  end if;
  select role into r from profiles where id = uid;
  if p_kind = 'partner' and r in ('creator', 'moderator', 'admin', 'super_admin') then raise exception 'Vous avez déjà accès à l''espace partenaire.'; end if;
  if p_kind = 'merchant' and exists (select 1 from merchant_accounts where user_id = uid) then raise exception 'Votre compte commerçant est déjà validé.'; end if;
  if p_kind = 'merchant' and coalesce(btrim(p_business), '') = '' then raise exception 'Indiquez le nom de votre commerce.'; end if;
  select count(*) into n from role_applications where user_id = uid and created_at > now() - interval '1 day';
  if n >= 3 then raise exception 'Trop de candidatures aujourd''hui. Réessayez demain.'; end if;
  insert into role_applications (user_id, kind, phone, city, business_name, message)
  values (uid, p_kind, btrim(p_phone), btrim(p_city), nullif(btrim(coalesce(p_business, '')), ''), btrim(p_message))
  returning id into new_id;
  return new_id;
exception
  when unique_violation then raise exception 'Une candidature de ce type est déjà en cours d''examen.';
  when check_violation then raise exception 'Vérifiez les champs : téléphone, ville et message (20 caractères au moins).';
end $$;

-- Répondre à une demande de précisions.
create or replace function public.respond_application(p_id uuid, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare a role_applications%rowtype;
begin
  select * into a from role_applications where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'Candidature introuvable.'; end if;
  if a.status <> 'needs_info' then raise exception 'Aucune précision n''est demandée pour cette candidature.'; end if;
  if char_length(btrim(coalesce(p_message, ''))) < 3 then raise exception 'Écrivez votre réponse.'; end if;
  update role_applications set status = 'pending', message = left(a.message || E'\n\n— Précisions du candidat : ' || btrim(p_message), 2000) where id = p_id;
exception when check_violation then raise exception 'Réponse trop longue.';
end $$;

-- Décision d'un administrateur. Accepter = ouvrir l'espace ; un compte du personnel n'est jamais rétrogradé.
create or replace function public.review_application(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare a role_applications%rowtype;
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  if p_status not in ('accepted', 'rejected', 'needs_info') then raise exception 'Décision inconnue.'; end if;
  select * into a from role_applications where id = p_id for update;
  if not found then raise exception 'Candidature introuvable.'; end if;
  if a.status in ('accepted', 'rejected') then raise exception 'Cette candidature est déjà traitée.'; end if;
  if p_status in ('rejected', 'needs_info') and coalesce(btrim(p_note), '') = '' then raise exception 'Écrivez un message pour le candidat.'; end if;
  update role_applications set status = p_status, reviewer_note = nullif(btrim(coalesce(p_note, '')), ''), reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  if p_status = 'accepted' then
    if a.kind = 'partner' then
      update profiles set role = 'creator' where id = a.user_id and role = 'user';
    else
      insert into merchant_accounts (user_id, business_name, approved_by) values (a.user_id, a.business_name, auth.uid()) on conflict (user_id) do nothing;
    end if;
  end if;
end $$;

-- Retirer l'accès commerçant (administrateur).
create or replace function public.revoke_merchant(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  delete from merchant_accounts where user_id = p_user;
end $$;

-- Liste pour l'administration, avec l'identité du candidat. p_scope : 'open' (à traiter) ou 'done' (traitées).
create or replace function public.admin_applications(p_scope text) returns table (
  id uuid, user_id uuid, kind text, status text, phone text, city text, business_name text, message text,
  reviewer_note text, created_at timestamptz, reviewed_at timestamptz, email text, display_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  return query
    select a.id, a.user_id, a.kind, a.status, a.phone, a.city, a.business_name, a.message, a.reviewer_note, a.created_at, a.reviewed_at, p.email, p.display_name
    from role_applications a left join profiles p on p.id = a.user_id
    where (p_scope = 'open' and a.status in ('pending', 'needs_info')) or (p_scope = 'done' and a.status in ('accepted', 'rejected'))
    order by a.created_at desc limit 200;
end $$;

-- Tout ce dont l'application a besoin pour le profil, en un appel : rôle, compte commerçant, dernière candidature de chaque type.
create or replace function public.my_collab() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'role', (select role::text from profiles where id = auth.uid()),
    'merchant', exists (select 1 from merchant_accounts where user_id = auth.uid()),
    'business_name', (select business_name from merchant_accounts where user_id = auth.uid()),
    'applications', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'status', x.status, 'note', x.reviewer_note, 'created_at', x.created_at) order by x.created_at desc)
      from (select distinct on (kind) * from role_applications where user_id = auth.uid() order by kind, created_at desc) x
    ), '[]'::jsonb))
$$;

revoke execute on function public.submit_application(text, text, text, text, text), public.respond_application(uuid, text), public.review_application(uuid, text, text),
  public.revoke_merchant(uuid), public.admin_applications(text), public.my_collab() from public, anon;
grant execute on function public.submit_application(text, text, text, text, text), public.respond_application(uuid, text), public.review_application(uuid, text, text),
  public.revoke_merchant(uuid), public.admin_applications(text), public.my_collab() to authenticated;

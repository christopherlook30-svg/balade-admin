-- Balade — migration 0017 : badges Partenaire / Commerçant, packs d'annonces, campagnes, demandes de correction, publication directe des partenaires de confiance.
-- N'ajoute que des tables, colonnes et fonctions ; seule badge_of() est remplacée (même signature) pour ajouter deux badges.

-- 1) Badges : équipe > partenaire > commerçant > Premium (Premium reste masquable par le membre).
create or replace function public.badge_of(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.role in ('moderator', 'admin', 'super_admin') then 'team'
    when p.role = 'creator' then 'partner'
    when exists (select 1 from merchant_accounts m where m.user_id = p.id) then 'merchant'
    when not p.hide_badge and (p.premium_lifetime or (p.premium_until is not null and p.premium_until > now())) then 'premium'
    else null
  end
  from profiles p where p.id = p_user
$$;

-- 2) Packs d'annonces : définis par l'administrateur (prix, durée, contenu), achetés par les commerçants.
create table if not exists ad_packs (
  id text primary key check (id ~ '^[a-z0-9_]{2,40}$'),
  label text not null check (char_length(label) between 2 and 60),
  description text check (description is null or char_length(description) <= 300),
  days int not null check (days between 1 and 365),
  price int not null check (price >= 0),
  currency text not null default 'XAF',
  banner boolean not null default false,
  popups_per_day int not null default 0 check (popups_per_day between 0 and 5),
  sponsored_list boolean not null default false,
  map_pin boolean not null default false,
  highlight text check (highlight is null or char_length(highlight) <= 30),
  active boolean not null default true,
  sort int not null default 0,
  check (banner or popups_per_day > 0 or sponsored_list or map_pin)
);
alter table ad_packs enable row level security;
drop policy if exists ad_packs_read on ad_packs;
create policy ad_packs_read on ad_packs for select using (active or current_role_is('admin', 'super_admin'));
drop policy if exists ad_packs_write on ad_packs;
create policy ad_packs_write on ad_packs for all using (current_role_is('admin', 'super_admin')) with check (current_role_is('admin', 'super_admin'));
-- Exemples à adapter (masqués tant que vous ne les activez pas), calculés d'après vos prix à l'unité.
insert into ad_packs (id, label, description, days, price, banner, popups_per_day, sponsored_list, map_pin, highlight, active, sort) values
  ('flash', 'Pack Flash', 'Exemple à adapter : une journée de visibilité maximale.', 1, 3000, true, 2, true, false, null, false, 1),
  ('semaine', 'Pack Visibilité', 'Exemple à adapter : une semaine, le meilleur équilibre.', 7, 15000, true, 2, true, true, 'Populaire', false, 2),
  ('mois', 'Pack Pro', 'Exemple à adapter : un mois complet, prix dégressif.', 30, 45000, true, 2, true, true, null, false, 3)
on conflict (id) do nothing;

-- 3) Campagnes : demandées par un commerçant, validées puis activées par l'administrateur après paiement.
create table if not exists campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_id text not null references ad_packs(id),
  pack_label text not null, days int not null, price int not null, currency text not null,
  banner boolean not null, popups_per_day int not null, sponsored_list boolean not null, map_pin boolean not null,
  place_id uuid references places(id) on delete set null,
  title text not null check (char_length(title) between 3 and 60),
  body text check (body is null or char_length(body) <= 160),
  cta_label text check (cta_label is null or char_length(cta_label) <= 24),
  link_url text check (link_url is null or link_url ~* '^https://\S+$' or link_url ~ '^tel:\+?[0-9 ]{6,20}$'),
  starts_on date not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'live', 'ended', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  payment_ref text,
  reviewer_note text check (reviewer_note is null or char_length(reviewer_note) <= 500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists campaigns_status_idx on campaigns (status, created_at desc);
create index if not exists campaigns_user_idx on campaigns (user_id, created_at desc);
alter table campaigns enable row level security;
drop policy if exists campaigns_own_read on campaigns;
create policy campaigns_own_read on campaigns for select using (user_id = auth.uid());
drop policy if exists campaigns_staff_read on campaigns;
create policy campaigns_staff_read on campaigns for select using (current_role_is('admin', 'super_admin'));
alter table ads add column if not exists campaign_id uuid references campaigns(id) on delete set null;

-- 4) Demandes de correction de fiche (commerçants, partenaires) et suggestions de catégorie (partenaires).
create table if not exists place_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('correction', 'category')),
  place_id uuid references places(id) on delete set null,
  place_name text check (place_name is null or char_length(place_name) <= 120),
  message text not null check (char_length(message) between 10 and 800),
  status text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  admin_note text check (admin_note is null or char_length(admin_note) <= 500),
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists place_requests_status_idx on place_requests (status, created_at desc);
alter table place_requests enable row level security;
drop policy if exists place_requests_own_read on place_requests;
create policy place_requests_own_read on place_requests for select using (user_id = auth.uid());
drop policy if exists place_requests_staff_read on place_requests;
create policy place_requests_staff_read on place_requests for select using (current_role_is('admin', 'super_admin'));

-- 5) Publication directe : un partenaire dont assez de lieux ont été acceptés par l'équipe voit ses nouveaux lieux publiés tout de suite, marqués « à revoir ».
alter table places add column if not exists needs_review boolean not null default false;
insert into app_settings (key, value) values ('partner_auto_publish_after', to_jsonb(10)) on conflict (key) do nothing;
create or replace function public.auto_publish_partner_place() returns trigger
language plpgsql security definer set search_path = public as $$
declare need int; ok int;
begin
  if NEW.status <> 'pending' or NEW.proposed_by is null then return NEW; end if;
  if not exists (select 1 from profiles where id = NEW.proposed_by and role = 'creator') then return NEW; end if;
  select coalesce((select (value #>> '{}')::int from app_settings where key = 'partner_auto_publish_after'), 10) into need;
  if need <= 0 then return NEW; end if;
  select count(*) into ok from places where proposed_by = NEW.proposed_by and status = 'published' and not needs_review and deleted_at is null;
  if ok >= need then update places set status = 'published', needs_review = true where id = NEW.id; end if;
  return NEW;
end $$;
drop trigger if exists places_auto_publish on places;
create trigger places_auto_publish after insert on places for each row execute function public.auto_publish_partner_place();

-- 6) Fonctions : commerçant.
create or replace function public.create_campaign(p_pack text, p_place uuid, p_title text, p_body text, p_cta text, p_link text, p_start date) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); k ad_packs%rowtype; n int; new_id uuid; link text := nullif(btrim(coalesce(p_link, '')), '');
begin
  if uid is null then raise exception 'Connectez-vous pour continuer.'; end if;
  if not exists (select 1 from merchant_accounts where user_id = uid) then raise exception 'Réservé aux comptes commerçants validés.'; end if;
  select * into k from ad_packs where id = p_pack and active;
  if not found then raise exception 'Ce pack n''est plus disponible.'; end if;
  if (k.sponsored_list or k.map_pin) and p_place is null then raise exception 'Choisissez le lieu à mettre en avant.'; end if;
  if p_place is not null and not exists (select 1 from places where id = p_place and status = 'published') then raise exception 'Lieu introuvable.'; end if;
  if link is not null and link !~* '^https://\S+$' and link !~ '^tel:\+?[0-9 ]{6,20}$' then raise exception 'Le lien doit commencer par https:// (ou être un numéro tel:+242…).'; end if;
  if p_start is null or p_start < current_date or p_start > current_date + 90 then raise exception 'Choisissez une date de début dans les 90 prochains jours.'; end if;
  select count(*) into n from campaigns where user_id = uid and status in ('pending', 'approved') and payment_status = 'unpaid';
  if n >= 3 then raise exception 'Vous avez déjà 3 campagnes en attente. Terminez-en une d''abord.'; end if;
  insert into campaigns (user_id, pack_id, pack_label, days, price, currency, banner, popups_per_day, sponsored_list, map_pin, place_id, title, body, cta_label, link_url, starts_on)
  values (uid, k.id, k.label, k.days, k.price, k.currency, k.banner, k.popups_per_day, k.sponsored_list, k.map_pin, p_place, btrim(p_title),
          nullif(btrim(coalesce(p_body, '')), ''), nullif(btrim(coalesce(p_cta, '')), ''), link, p_start)
  returning id into new_id;
  return new_id;
exception when check_violation then raise exception 'Vérifiez le titre (3 à 60 caractères), le texte (160 au plus) et le bouton (24 au plus).';
end $$;

create or replace function public.my_campaigns() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'pack', c.pack_label, 'title', c.title, 'status', c.status, 'payment', c.payment_status, 'ref', upper(left(replace(c.id::text, '-', ''), 8)),
    'payment_ref', c.payment_ref, 'starts_on', c.starts_on, 'ends_on', c.starts_on + c.days, 'days', c.days, 'price', c.price, 'currency', c.currency,
    'note', c.reviewer_note, 'created_at', c.created_at) order by c.created_at desc), '[]'::jsonb)
  from campaigns c where c.user_id = auth.uid()
$$;

create or replace function public.cancel_campaign(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update campaigns set status = 'cancelled' where id = p_id and user_id = auth.uid() and status in ('pending', 'approved') and payment_status = 'unpaid';
  if not found then raise exception 'Cette campagne ne peut plus être annulée.'; end if;
end $$;

-- 7) Fonctions : demandes de correction et suggestions de catégorie.
create or replace function public.submit_place_request(p_kind text, p_place uuid, p_place_name text, p_message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); r user_role; is_partner boolean; is_merchant boolean; n int; new_id uuid;
begin
  if uid is null then raise exception 'Connectez-vous pour continuer.'; end if;
  if p_kind not in ('correction', 'category') then raise exception 'Type de demande inconnu.'; end if;
  select role into r from profiles where id = uid;
  is_partner := r in ('creator', 'moderator', 'admin', 'super_admin');
  is_merchant := exists (select 1 from merchant_accounts where user_id = uid);
  if not (is_partner or is_merchant) then raise exception 'Réservé aux partenaires et aux commerçants.'; end if;
  if p_kind = 'category' and not is_partner then raise exception 'Les suggestions de catégorie sont réservées aux partenaires.'; end if;
  if p_kind = 'correction' and p_place is null and coalesce(btrim(p_place_name), '') = '' then raise exception 'Indiquez le lieu concerné.'; end if;
  select count(*) into n from place_requests where user_id = uid and created_at > now() - interval '1 day';
  if n >= 10 then raise exception 'Trop de demandes aujourd''hui. Réessayez demain.'; end if;
  insert into place_requests (user_id, kind, place_id, place_name, message)
  values (uid, p_kind, p_place, nullif(btrim(coalesce(p_place_name, '')), ''), btrim(p_message)) returning id into new_id;
  return new_id;
exception when check_violation then raise exception 'Votre message doit faire entre 10 et 800 caractères.';
end $$;

create or replace function public.my_place_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'place', coalesce(q.place_name, (select name from places where id = q.place_id)),
    'message', q.message, 'status', q.status, 'note', q.admin_note, 'created_at', q.created_at) order by q.created_at desc), '[]'::jsonb)
  from (select * from place_requests where user_id = auth.uid() order by created_at desc limit 30) q
$$;

-- 8) Fonctions : administration.
create or replace function public.review_campaign(p_id uuid, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare c campaigns%rowtype;
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  if p_decision not in ('approved', 'rejected') then raise exception 'Décision inconnue.'; end if;
  select * into c from campaigns where id = p_id for update;
  if not found then raise exception 'Campagne introuvable.'; end if;
  if c.status <> 'pending' then raise exception 'Cette campagne est déjà traitée.'; end if;
  if p_decision = 'rejected' and coalesce(btrim(p_note), '') = '' then raise exception 'Écrivez le motif du refus pour le commerçant.'; end if;
  update campaigns set status = p_decision, reviewer_note = nullif(btrim(coalesce(p_note, '')), ''), reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
end $$;

-- Paiement reçu : la campagne passe en ligne (une annonce par emplacement du pack, avec ses dates).
create or replace function public.mark_campaign_paid(p_id uuid, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
declare c campaigns%rowtype; s timestamptz; e timestamptz;
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  select * into c from campaigns where id = p_id for update;
  if not found then raise exception 'Campagne introuvable.'; end if;
  if c.status <> 'approved' then raise exception 'Validez d''abord la campagne avant d''enregistrer le paiement.'; end if;
  if char_length(btrim(coalesce(p_ref, ''))) < 2 then raise exception 'Indiquez la référence du paiement.'; end if;
  s := c.starts_on::timestamptz; e := (c.starts_on + c.days)::timestamptz;
  if c.banner then insert into ads (title, body, cta_label, link_url, placement, place_id, weight, status, starts_at, ends_at, campaign_id) values (c.title, c.body, c.cta_label, c.link_url, 'banner', c.place_id, 10, 'active', s, e, c.id); end if;
  if c.popups_per_day > 0 then insert into ads (title, body, cta_label, link_url, placement, place_id, weight, status, starts_at, ends_at, campaign_id) values (c.title, c.body, c.cta_label, c.link_url, 'popup', c.place_id, 10, 'active', s, e, c.id); end if;
  if c.sponsored_list then insert into ads (title, body, cta_label, link_url, placement, place_id, weight, status, starts_at, ends_at, campaign_id) values (c.title, c.body, c.cta_label, c.link_url, 'list', c.place_id, 10, 'active', s, e, c.id); end if;
  if c.map_pin then insert into ads (title, body, cta_label, link_url, placement, place_id, weight, status, starts_at, ends_at, campaign_id) values (c.title, c.body, c.cta_label, c.link_url, 'map_pin', c.place_id, 10, 'active', s, e, c.id); end if;
  update campaigns set status = 'live', payment_status = 'paid', payment_ref = btrim(p_ref) where id = p_id;
end $$;

create or replace function public.end_campaign(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  update ads set status = 'ended' where campaign_id = p_id;
  update campaigns set status = 'ended' where id = p_id and status = 'live';
end $$;

create or replace function public.admin_campaigns(p_scope text) returns table (
  id uuid, pack_label text, title text, body text, cta_label text, link_url text, status text, payment_status text, payment_ref text, ref_code text,
  starts_on date, days int, price int, currency text, banner boolean, popups_per_day int, sponsored_list boolean, map_pin boolean,
  place_name text, reviewer_note text, created_at timestamptz, email text, business_name text, phone text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  return query
    select c.id, c.pack_label, c.title, c.body, c.cta_label, c.link_url, c.status, c.payment_status, c.payment_ref, upper(left(replace(c.id::text, '-', ''), 8)),
           c.starts_on, c.days, c.price, c.currency, c.banner, c.popups_per_day, c.sponsored_list, c.map_pin,
           (select pl.name from places pl where pl.id = c.place_id), c.reviewer_note, c.created_at, p.email, m.business_name,
           (select a.phone from role_applications a where a.user_id = c.user_id and a.kind = 'merchant' order by a.created_at desc limit 1)
    from campaigns c left join profiles p on p.id = c.user_id left join merchant_accounts m on m.user_id = c.user_id
    where (p_scope = 'open' and c.status in ('pending', 'approved')) or (p_scope = 'live' and c.status = 'live') or (p_scope = 'done' and c.status in ('rejected', 'ended', 'cancelled'))
    order by c.created_at desc limit 200;
end $$;

create or replace function public.admin_place_requests(p_scope text) returns table (
  id uuid, kind text, place_name text, message text, status text, admin_note text, created_at timestamptz, email text, display_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  return query
    select q.id, q.kind, coalesce(q.place_name, (select pl.name from places pl where pl.id = q.place_id)), q.message, q.status, q.admin_note, q.created_at, p.email, p.display_name
    from place_requests q left join profiles p on p.id = q.user_id
    where (p_scope = 'open' and q.status = 'open') or (p_scope = 'done' and q.status in ('done', 'dismissed'))
    order by q.created_at desc limit 200;
end $$;

create or replace function public.handle_place_request(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  if p_status not in ('done', 'dismissed') then raise exception 'Décision inconnue.'; end if;
  update place_requests set status = p_status, admin_note = nullif(btrim(coalesce(p_note, '')), ''), handled_by = auth.uid(), handled_at = now() where id = p_id and status = 'open';
  if not found then raise exception 'Demande introuvable ou déjà traitée.'; end if;
end $$;

create or replace function public.admin_places_to_review() returns table (id uuid, name text, city text, proposer_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  return query select p.id, p.name, p.city, p.proposer_name, p.created_at from places p where p.needs_review and p.deleted_at is null order by p.created_at desc limit 200;
end $$;

-- Lieu publié directement par un partenaire de confiance : « revu » = on le garde ; sinon il repart dans la file de modération.
create or replace function public.review_partner_place(p_id uuid, p_keep boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not current_role_is('admin', 'super_admin') then raise exception 'Accès refusé'; end if;
  if p_keep then update places set needs_review = false where id = p_id and needs_review;
  else update places set needs_review = false, status = 'pending' where id = p_id and needs_review;
  end if;
  if not found then raise exception 'Lieu introuvable ou déjà revu.'; end if;
end $$;

-- 9) Droits : réservé aux personnes connectées (les packs actifs restent lisibles par tous, via la règle de lecture ci-dessus).
revoke execute on function public.create_campaign(text, uuid, text, text, text, text, date), public.my_campaigns(), public.cancel_campaign(uuid),
  public.submit_place_request(text, uuid, text, text), public.my_place_requests(), public.review_campaign(uuid, text, text), public.mark_campaign_paid(uuid, text),
  public.end_campaign(uuid), public.admin_campaigns(text), public.admin_place_requests(text), public.handle_place_request(uuid, text, text),
  public.admin_places_to_review(), public.review_partner_place(uuid, boolean) from public, anon;
grant execute on function public.create_campaign(text, uuid, text, text, text, text, date), public.my_campaigns(), public.cancel_campaign(uuid),
  public.submit_place_request(text, uuid, text, text), public.my_place_requests(), public.review_campaign(uuid, text, text), public.mark_campaign_paid(uuid, text),
  public.end_campaign(uuid), public.admin_campaigns(text), public.admin_place_requests(text), public.handle_place_request(uuid, text, text),
  public.admin_places_to_review(), public.review_partner_place(uuid, boolean) to authenticated;

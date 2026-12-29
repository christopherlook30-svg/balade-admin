-- Place activities: activities belong to an existing place and never become map places.
create table if not exists public.place_activities (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text,
  price_amount numeric(12,2) check (price_amount is null or price_amount >= 0),
  price_currency text not null default 'XAF' check (price_currency ~ '^[A-Z]{3}$'),
  image_url text,
  source_url text,
  status text not null default 'pending' check (status in ('pending','published','rejected')),
  created_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  reviewer_note text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists place_activities_place_status_sort_idx
  on public.place_activities (place_id, status, sort_order, created_at);

create index if not exists place_activities_owner_idx
  on public.place_activities (created_by, created_at desc);

create unique index if not exists place_activities_place_name_unique
  on public.place_activities (place_id, lower(name));

alter table public.place_activities enable row level security;

drop policy if exists place_activities_public_read on public.place_activities;
create policy place_activities_public_read
  on public.place_activities for select to public
  using (
    status = 'published'
    and exists (
      select 1 from public.places p
      where p.id = place_activities.place_id
        and p.status = 'published'
        and p.deleted_at is null
    )
  );

drop policy if exists place_activities_owner_read on public.place_activities;
create policy place_activities_owner_read
  on public.place_activities for select to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists place_activities_partner_insert on public.place_activities;
create policy place_activities_partner_insert
  on public.place_activities for insert to authenticated
  with check (
    public.current_role_is('creator'::public.user_role)
    and created_by = (select auth.uid())
    and status = 'pending'
    and exists (
      select 1 from public.places p
      where p.id = place_activities.place_id
        and p.deleted_at is null
        and (
          p.status = 'published'
          or (p.status in ('pending','draft') and (p.proposed_by = (select auth.uid()) or p.created_by = (select auth.uid())))
        )
    )
  );

drop policy if exists place_activities_partner_update_own_pending on public.place_activities;
create policy place_activities_partner_update_own_pending
  on public.place_activities for update to authenticated
  using (
    created_by = (select auth.uid())
    and status = 'pending'
    and public.current_role_is('creator'::public.user_role)
  )
  with check (
    created_by = (select auth.uid())
    and status = 'pending'
    and public.current_role_is('creator'::public.user_role)
    and exists (
      select 1 from public.places p
      where p.id = place_activities.place_id
        and p.deleted_at is null
        and (
          p.status = 'published'
          or (p.status in ('pending','draft') and (p.proposed_by = (select auth.uid()) or p.created_by = (select auth.uid())))
        )
    )
  );

drop policy if exists place_activities_staff_manage on public.place_activities;
create policy place_activities_staff_manage
  on public.place_activities for all to authenticated
  using (public.current_role_is('admin'::public.user_role, 'super_admin'::public.user_role))
  with check (public.current_role_is('admin'::public.user_role, 'super_admin'::public.user_role));


create or replace function public.my_place_activities()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id,
    'place_id', a.place_id,
    'place', p.name,
    'name', a.name,
    'status', a.status,
    'reviewer_note', a.reviewer_note,
    'created_at', a.created_at,
    'price_amount', a.price_amount,
    'price_currency', a.price_currency
  ) order by a.created_at desc), '[]'::jsonb)
  from public.place_activities a
  join public.places p on p.id = a.place_id
  where a.created_by = auth.uid()
$function$;

revoke all on function public.my_place_activities() from public;
grant execute on function public.my_place_activities() to authenticated;

-- Curated activities listed by the venue's official website.
-- Match the already-existing canonical venue by name and city; do not create a place.
insert into public.place_activities
  (place_id, name, description, status, source_url, sort_order)
select p.id, v.name, v.description, 'published', 'https://bantubeach.com/activites/', v.sort_order
from public.places p
cross join (values
  ('Baignade', 'Profiter de la plage et de la piscine.', 10),
  ('Pirogue vers les îles voisines', 'Sortie en pirogue vers les îles voisines.', 20),
  ('Visite guidée des cataractes et des îles', 'Visite guidée proposée par le site.', 30),
  ('Quad sur la plage', 'Balade en quad sur la plage.', 40),
  ('Massage', 'Séance de massage proposée sur place.', 50),
  ('Beach-volley', 'Activité sportive de plage.', 60),
  ('Beach-soccer', 'Activité sportive de plage.', 70),
  ('Basket', 'Espace de basket supervisé.', 80),
  ('Marches sportives', 'Activités de marche organisées.', 90),
  ('Crossfit en groupe', 'Séances collectives mentionnées par le site.', 100),
  ('Pétanque', 'Jeu de pétanque.', 110),
  ('Ping-pong', 'Jeu de tennis de table.', 120),
  ('Trampoline', 'Activité trampoline.', 130),
  ('Jeux pour enfants', 'Jeux et activités destinés aux enfants.', 140),
  ('Danses et musique folkloriques', 'Animations folkloriques proposées lors de certains événements.', 150),
  ('Village traditionnel éphémère', 'Village traditionnel et artisanat proposés à certaines périodes.', 160),
  ('Team building', 'Activité de groupe sur demande et selon disponibilité.', 170)
) as v(name, description, sort_order)
where lower(btrim(p.name)) = 'bantu beach — la plage'
  and lower(btrim(p.city)) = 'brazzaville'
  and p.status = 'published'
  and p.deleted_at is null
on conflict (place_id, (lower(name))) do nothing;

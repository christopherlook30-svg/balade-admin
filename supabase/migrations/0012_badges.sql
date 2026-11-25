-- Balade — migration 0012 : badges « Premium » et « Équipe Balade » (à côté des pseudos).
-- Elle ne fait qu'AJOUTER. À lancer dans le SQL Editor de Supabase, après 0011.

-- Le membre peut masquer son badge Premium (jamais celui de l'équipe).
alter table profiles add column if not exists hide_badge boolean not null default false;
revoke update on profiles from authenticated, anon;
grant update (display_name, avatar_url, hide_badge) on profiles to authenticated;

-- Règle unique des badges. Fonction interne : non appelable directement depuis l'application.
create or replace function public.badge_of(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.role in ('moderator', 'admin', 'super_admin') then 'team'
    when not p.hide_badge and (p.premium_lifetime or (p.premium_until is not null and p.premium_until > now())) then 'premium'
    else null
  end
  from profiles p where p.id = p_user
$$;
revoke all on function public.badge_of(uuid) from public, anon, authenticated;

-- Avis : ajoute le badge de l'auteur.
drop function if exists public.place_reviews(uuid, int, int);
create function public.place_reviews(p_place uuid, p_limit int default 20, p_offset int default 0)
returns table (id uuid, rating smallint, comment text, created_at timestamptz, author text, author_avatar text, author_badge text, mine boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.rating, r.comment, r.created_at,
         coalesce(nullif(trim(p.display_name), ''), 'Utilisateur') as author, p.avatar_url as author_avatar,
         public.badge_of(r.user_id) as author_badge,
         (r.user_id = auth.uid()) as mine
  from reviews r join profiles p on p.id = r.user_id
  where r.place_id = p_place and r.hidden = false
  order by r.created_at desc
  limit least(greatest(p_limit, 1), 50) offset greatest(p_offset, 0)
$$;
grant execute on function public.place_reviews(uuid, int, int) to anon, authenticated;

-- Lieux : badge du proposant, calculé à chaque lecture (un Premium expiré n'affiche plus de badge).
create or replace function public.proposer_badge(p public.places) returns text
language sql stable security definer set search_path = public as $$
  select public.badge_of(p.proposed_by)
$$;
grant execute on function public.proposer_badge(public.places) to anon, authenticated;

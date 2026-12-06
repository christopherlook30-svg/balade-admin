-- Balade Admin: historique de modération et demande de correction avant refus.
create table if not exists public.place_moderation_history (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in ('approved', 'rejected', 'changes_requested')),
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists place_moderation_history_place_created_idx
  on public.place_moderation_history(place_id, created_at desc);

alter table public.place_moderation_history enable row level security;
revoke all on public.place_moderation_history from anon, authenticated;
grant select on public.place_moderation_history to authenticated;

drop policy if exists place_moderation_history_staff_read on public.place_moderation_history;
create policy place_moderation_history_staff_read
  on public.place_moderation_history for select to authenticated
  using (public.current_role_is('moderator', 'admin', 'super_admin'));

create or replace function public.moderate_proposal(p_id uuid, p_action text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare pl public.places; prof public.profiles; history_action text;
begin
  if not public.current_role_is('moderator', 'admin', 'super_admin') then
    raise exception 'Accès refusé.';
  end if;

  select * into pl
  from public.places
  where id = p_id and proposed_by is not null
  for update;

  if not found then raise exception 'Proposition introuvable.'; end if;

  if p_action = 'approve' then
    select * into prof from public.profiles where id = pl.proposed_by;
    update public.places
      set status = 'published', rejected_reason = null, needs_review = false,
          moderated_by = auth.uid(), moderated_at = now(),
          proposer_name = coalesce(left(nullif(btrim(prof.display_name), ''), 40), proposer_name),
          proposer_avatar = coalesce(prof.avatar_url, proposer_avatar)
      where id = p_id;
    update public.place_photos set rights_confirmed = true where place_id = p_id;
    history_action := 'approved';
  elsif p_action = 'reject' then
    if p_reason is null or char_length(btrim(p_reason)) < 3 then
      raise exception 'Indiquez un motif de refus.';
    end if;
    update public.places
      set status = 'archived', rejected_reason = left(btrim(p_reason), 500),
          needs_review = false, moderated_by = auth.uid(), moderated_at = now()
      where id = p_id;
    history_action := 'rejected';
  elsif p_action = 'request_changes' then
    if p_reason is null or char_length(btrim(p_reason)) < 3 then
      raise exception 'Précisez les corrections attendues.';
    end if;
    update public.places
      set status = 'pending', rejected_reason = left(btrim(p_reason), 500),
          needs_review = true, moderated_by = auth.uid(), moderated_at = now()
      where id = p_id;
    history_action := 'changes_requested';
  else
    raise exception 'Action invalide.';
  end if;

  insert into public.place_moderation_history(place_id, actor_id, action, reason)
  values (p_id, auth.uid(), history_action, nullif(left(btrim(coalesce(p_reason, '')), 500), ''));
end;
$$;

revoke all on function public.moderate_proposal(uuid, text, text) from public, anon;
grant execute on function public.moderate_proposal(uuid, text, text) to authenticated;

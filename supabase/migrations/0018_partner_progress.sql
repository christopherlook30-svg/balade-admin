-- Balade — migration 0018 : progression d'un partenaire vers la publication directe.
create or replace function public.partner_progress() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'accepted', (select count(*) from places where proposed_by = auth.uid() and status = 'published' and not needs_review and deleted_at is null),
    'pending', (select count(*) from places where proposed_by = auth.uid() and status = 'pending' and deleted_at is null),
    'needed', coalesce((select (value #>> '{}')::int from app_settings where key = 'partner_auto_publish_after'), 10))
$$;
revoke execute on function public.partner_progress() from public, anon;
grant execute on function public.partner_progress() to authenticated;

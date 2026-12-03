-- Balade — migration 0015 : Premium en plusieurs formules (1 mois, 3 mois, 1 an) vendues via Chariow.
-- Elle ne fait qu'AJOUTER : rien n'est supprimé, l'ancienne fonction premium_offer() reste en place pour les applications déjà installées.
-- À lancer dans le SQL Editor de Supabase, après 0014.

-- 1) Chaque formule peut avoir son propre produit Chariow (vide = pas vendue via Chariow, sauf la formule historique ci-dessous).
alter table premium_plans add column if not exists chariow_product_id text
  check (chariow_product_id is null or char_length(chariow_product_id) between 3 and 80);

-- 2) Une vente garde le produit réellement acheté (le serveur vérifie qu'il correspond à la formule choisie).
alter table chariow_sales add column if not exists product_id text;

-- 3) Offres affichées dans l'application : toutes les formules actives qui peuvent réellement être payées.
--    Avec Chariow : une formule a un produit Chariow OU est la formule historique (réglage chariow_plan_id, produit en secret serveur).
--    Fermé ('off') : aucune ligne.
create or replace function public.premium_offers() returns table (provider text, plan_id text, label text, days int, price int, currency text, sort int)
language sql stable security definer set search_path = public as $$
  with s as (
    select coalesce((select value #>> '{}' from app_settings where key = 'premium_provider'), 'off') as provider,
           coalesce((select value #>> '{}' from app_settings where key = 'chariow_plan_id'), 'month') as legacy
  )
  select s.provider, p.id, p.label, p.days, p.price, p.currency, p.sort
  from s join premium_plans p on p.active
  where s.provider <> 'off' and (s.provider <> 'chariow' or p.chariow_product_id is not null or p.id = s.legacy)
  order by p.sort, p.days
$$;
grant execute on function public.premium_offers() to anon, authenticated;

-- Vérification (à lancer après) : doit lister vos formules payables, par exemple month / quarter / year.
-- select * from premium_offers();
-- Renseignez ensuite l'identifiant du produit Chariow de chaque formule dans l'admin (Premium → Formules).

-- Balade — migration 0010 : importation en masse de lieux (traçabilité des sources et des licences photo)
-- Aucun changement de droits : seuls admin / super_admin peuvent écrire (règles RLS places_write et photos_write de 0001/0002).

-- Identifiant stable de la source (ex. osm:node/123, wd:Q456) : sert à éviter les doublons à la réimportation.
alter table places add column if not exists import_ref text;
create unique index if not exists places_import_ref_uq on places (import_ref) where import_ref is not null;

-- Photos : provenance, auteur et licence (la colonne « credit » existante est conservée).
alter table place_photos add column if not exists source_url text;
alter table place_photos add column if not exists author text;
alter table place_photos add column if not exists license text;
alter table place_photos add column if not exists license_url text;

/** Collecte depuis des sources publiques (OpenStreetMap, Wikimedia Commons). Les fonctions « map* » sont pures et testées. */
import { emptyRow, type ImportRow, type PhotoCand } from './model.ts';

export type Kind = 'all' | 'culture' | 'gastro' | 'hebergement' | 'nature' | 'loisirs';
export const KINDS: Record<Kind, string> = { all: 'Tous les lieux intéressants', culture: 'Culture, musées, monuments', gastro: 'Restaurants et marchés', hebergement: 'Hôtels', nature: 'Parcs, plages, nature', loisirs: 'Loisirs' };
export const OVERPASS_LIMIT = 300;

const FILTERS: Record<Exclude<Kind, 'all'>, string[]> = {
  culture: ['["tourism"~"^(museum|gallery|attraction|artwork)$"]', '["historic"]', '["amenity"~"^(theatre|cinema|arts_centre)$"]'],
  gastro: ['["amenity"~"^(restaurant|cafe|marketplace)$"]'],
  hebergement: ['["tourism"~"^(hotel|guest_house|hostel|resort)$"]'],
  nature: ['["leisure"~"^(park|garden|nature_reserve)$"]', '["natural"~"^(beach|waterfall|peak|spring)$"]', '["tourism"="viewpoint"]'],
  loisirs: ['["leisure"~"^(sports_centre|water_park|miniature_golf)$"]', '["tourism"~"^(zoo|theme_park)$"]'],
};
export function overpassQuery(area: { relation?: number; bbox?: [number, number, number, number] }, kind: Kind): string {
  const kinds = kind === 'all' ? (Object.keys(FILTERS) as Exclude<Kind, 'all'>[]) : [kind];
  const where = area.relation ? '(area.a)' : `(${area.bbox!.join(',')})`;
  const parts = kinds.flatMap((k) => FILTERS[k]).map((f) => `nwr${f}["name"]${where};`).join('');
  return `[out:json][timeout:60];${area.relation ? `area(${3600000000 + area.relation})->.a;` : ''}(${parts});out center tags ${OVERPASS_LIMIT};`;
}

export interface OsmEl { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }
export function osmCategory(t: Record<string, string>): string {
  if (t.tourism === 'museum' || t.tourism === 'gallery') return 'Musée';
  if (t.historic) return t.historic === 'monument' || t.historic === 'memorial' ? 'Monument' : 'Lieu historique';
  if (t.amenity === 'restaurant' || t.amenity === 'cafe') return 'Restaurant';
  if (t.amenity === 'marketplace') return 'Marché';
  if (t.amenity === 'theatre' || t.amenity === 'cinema' || t.amenity === 'arts_centre') return 'Culture';
  if (['hotel', 'guest_house', 'hostel', 'resort'].includes(t.tourism ?? '')) return 'Hôtel';
  if (t.leisure === 'park' || t.leisure === 'garden') return 'Parc';
  if (t.natural === 'beach') return 'Plage';
  if (t.leisure === 'nature_reserve' || ['waterfall', 'peak', 'spring'].includes(t.natural ?? '') || t.tourism === 'viewpoint') return 'Nature';
  if (t.leisure || t.tourism === 'zoo' || t.tourism === 'theme_park') return 'Loisirs';
  return ''; // ambigu : choix manuel
}
const https = (u: string | undefined) => (u && /^https:\/\//i.test(u) ? u : '');
export function mapOverpass(els: OsmEl[], ctx: { country: string; city: string }): ImportRow[] {
  const out: ImportRow[] = [];
  for (const el of els) {
    const t = el.tags ?? {};
    const name = (t['name:fr'] ?? t.name ?? '').trim();
    if (!name) continue;
    const lat = el.lat ?? el.center?.lat ?? null, lng = el.lon ?? el.center?.lon ?? null;
    const r = emptyRow(`osm${out.length + 1}`);
    const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
    const wiki = t.wikidata && /^Q\d+$/.test(t.wikidata) ? t.wikidata : null;
    Object.assign(r, {
      name, description: (t['description:fr'] ?? t.description ?? '').trim(), categoryLabel: osmCategory(t), country: ctx.country, city: ctx.city,
      neighborhood: t['addr:suburb'] ?? t['addr:neighbourhood'] ?? t['addr:quarter'] ?? '', address: street, lat, lng, hours: t.opening_hours ?? '',
      phone: t.phone ?? t['contact:phone'] ?? '', website: https(t.website ?? t['contact:website']), sourceRef: `osm:${el.type}/${el.id}`,
      sources: [`https://www.openstreetmap.org/${el.type}/${el.id}`, ...(wiki ? [`https://www.wikidata.org/wiki/${wiki}`] : [])],
      // Jamais « vérifié » automatiquement : une source ou un lien (OSM, Wikidata, site, Wikipédia) ne prouve pas l'exactitude. Seul un administrateur peut vérifier.
      verif: 'to_check',
      commonsFile: t.wikimedia_commons?.startsWith('File:') ? t.wikimedia_commons : null,
    });
    out.push(r);
  }
  return out;
}

const strip = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
export function mapCommons(json: unknown): Map<string, PhotoCand> {
  const res = new Map<string, PhotoCand>();
  const pages = (json as { query?: { pages?: Record<string, { title?: string; imageinfo?: { url?: string; thumburl?: string; descriptionurl?: string; extmetadata?: Record<string, { value?: string }> }[] }> } }).query?.pages ?? {};
  for (const p of Object.values(pages)) {
    const ii = p.imageinfo?.[0];
    if (!p.title || !ii) continue;
    const m = ii.extmetadata ?? {};
    res.set(p.title, { url: ii.thumburl ?? ii.url ?? '', source: ii.descriptionurl ?? '', author: m.Artist?.value && !/^(unknown|inconnu|anonym|not specified)/i.test(strip(m.Artist.value)) ? strip(m.Artist.value) : null, license: m.LicenseShortName?.value ? strip(m.LicenseShortName.value) : null, licenseUrl: m.LicenseUrl?.value ?? null });
  }
  return res;
}

async function getJson(url: string, init?: RequestInit): Promise<unknown> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(70000) });
  if (!r.ok) throw new Error(`Source indisponible (${r.status}). Réessayez dans un instant.`);
  return r.json();
}
export async function locate(city: string, country: string): Promise<{ relation?: number; bbox?: [number, number, number, number] }> {
  const res = (await getJson(`https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(`${city}, ${country}`)}`)) as { osm_type: string; osm_id: number; boundingbox: string[]; class: string }[];
  const rel = res.find((x) => x.osm_type === 'relation' && x.class === 'boundary');
  if (rel) return { relation: rel.osm_id };
  const any = res[0];
  if (!any) throw new Error(`Zone « ${city}, ${country} » introuvable dans OpenStreetMap.`);
  const [s, n, w, e] = any.boundingbox.map(Number) as [number, number, number, number];
  return { bbox: [s, w, n, e] };
}
export async function collect(city: string, country: string, kind: Kind): Promise<{ rows: ImportRow[]; truncated: boolean }> {
  const area = await locate(city, country);
  const data = (await getJson('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(overpassQuery(area, kind)) })) as { elements: OsmEl[] };
  return { rows: mapOverpass(data.elements, { country, city }), truncated: data.elements.length >= OVERPASS_LIMIT };
}
export async function searchCommons(name: string): Promise<PhotoCand | null> {
  const q = name.trim();
  if (q.length < 3) return null;
  const url = `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrnamespace=6&gsrlimit=1&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1600`;
  const result = mapCommons(await getJson(url));
  return result.values().next().value ?? null;
}

export async function fetchCommons(files: string[]): Promise<Map<string, PhotoCand>> {
  const all = new Map<string, PhotoCand>();
  for (let i = 0; i < files.length; i += 40) {
    const titles = files.slice(i, i + 40).join('|');
    const j = await getJson(`https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1600&titles=${encodeURIComponent(titles)}`);
    for (const [k, v] of mapCommons(j)) all.set(k, v);
  }
  return all;
}

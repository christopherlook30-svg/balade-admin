/** Lecture minimale d'un classeur .xlsx (première feuille), sans dépendance : ZIP + XML, via DecompressionStream. */
interface Entry { name: string; method: number; csize: number; off: number }

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
function listEntries(buf: Uint8Array): Entry[] {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let e = buf.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Fichier XLSX illisible (archive invalide).');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const out: Entry[] = [];
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Fichier XLSX illisible (répertoire corrompu).');
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    out.push({ name: new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl)), method: dv.getUint16(p + 10, true), csize: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) });
    p += 46 + nl + xl + cl;
  }
  return out;
}
async function readEntry(buf: Uint8Array, en: Entry): Promise<string> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const start = en.off + 30 + dv.getUint16(en.off + 26, true) + dv.getUint16(en.off + 28, true);
  const raw = buf.subarray(start, start + en.csize);
  if (en.method !== 0 && en.method !== 8) throw new Error('Compression XLSX non prise en charge.');
  return new TextDecoder().decode(en.method === 0 ? raw : await inflateRaw(raw));
}
const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const texts = (s: string) => [...s.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1]!)).join('');
const colIndex = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? 'A')].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;

export async function parseXlsx(data: ArrayBuffer | Uint8Array): Promise<string[][]> {
  const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
  const es = listEntries(buf);
  const sheet = es.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))[0];
  if (!sheet) throw new Error('Aucune feuille trouvée dans ce classeur.');
  const ss = es.find((e) => e.name === 'xl/sharedStrings.xml');
  const shared = ss ? [...(await readEntry(buf, ss)).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]!)) : [];
  const xml = await readEntry(buf, sheet);
  const grid = new Map<number, string[]>();
  for (const m of xml.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1]!, body = m[2] ?? '';
    const ref = /\br="([A-Z]+)(\d+)"/.exec(attrs);
    if (!ref) continue;
    const type = /\bt="(\w+)"/.exec(attrs)?.[1];
    const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    const val = type === 's' ? (shared[Number(v)] ?? '') : type === 'inlineStr' ? texts(body) : v !== undefined ? unxml(v) : '';
    const r = Number(ref[2]);
    const row = grid.get(r) ?? [];
    row[colIndex(ref[1]!)] = val.trim();
    grid.set(r, row);
  }
  return [...grid.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => Array.from(r, (c) => c ?? '')).filter((r) => r.some((c) => c !== ''));
}

import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const allowedHosts = new Set([
  "upload.wikimedia.org",
  "images.unsplash.com",
  "images.pexels.com",
  "images.pexels-cdn.com",
  "osiris-balonga.github.io",
]);

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { ok: false, error: "Méthode non autorisée." });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json(500, { ok: false, error: "Configuration serveur incomplète." });

  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return json(401, { ok: false, error: "Session administrateur absente." });

  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json(401, { ok: false, error: "Session invalide ou expirée." });

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", userData.user.id).maybeSingle();
  if (profileError || !profile || !["admin", "super_admin"].includes(profile.role)) {
    return json(403, { ok: false, error: "Seuls les administrateurs peuvent importer des photos." });
  }

  let body: { placeId?: string; imageUrl?: string; sourceUrl?: string; author?: string | null; license?: string | null; licenseUrl?: string | null; permissionConfirmed?: boolean; permissionNote?: string | null };
  try { body = await req.json(); } catch { return json(400, { ok: false, error: "Corps JSON invalide." }); }
  if (!body.placeId || !/^[0-9a-f-]{36}$/i.test(body.placeId)) return json(400, { ok: false, error: "Identifiant de lieu invalide." });

  let image: URL;
  try { image = new URL(body.imageUrl ?? ""); } catch { return json(400, { ok: false, error: "URL de photo invalide." }); }
  if (image.protocol !== "https:" || !allowedHosts.has(image.hostname.toLowerCase())) {
    return json(400, { ok: false, error: "Hébergeur photo non autorisé. Utilisez Wikimedia Commons, Unsplash ou Pexels." });
  }
  const permissionConfirmed = body.permissionConfirmed === true && (body.permissionNote?.trim().length ?? 0) >= 10;
  if (body.permissionConfirmed && !permissionConfirmed) return json(400, { ok: false, error: "La référence de l’autorisation doit contenir au moins 10 caractères." });
  if (image.hostname.toLowerCase() === "osiris-balonga.github.io" && !permissionConfirmed) return json(403, { ok: false, error: "Pour les photos officielles Culture Parc, attestez avoir obtenu l’autorisation du titulaire des droits et indiquez sa référence." });
  for (const field of [body.sourceUrl, body.licenseUrl]) {
    if (field) {
      try { if (new URL(field).protocol !== "https:") return json(400, { ok: false, error: "Les sources et licences doivent être en HTTPS." }); }
      catch { return json(400, { ok: false, error: "URL de source ou de licence invalide." }); }
    }
  }

  const { data: place, error: placeError } = await admin.from("places").select("id").eq("id", body.placeId).maybeSingle();
  if (placeError || !place) return json(404, { ok: false, error: "Lieu introuvable." });

  let response: Response;
  try { response = await fetch(image, { redirect: "error", signal: AbortSignal.timeout(20000) }); }
  catch { return json(502, { ok: false, error: "Téléchargement distant impossible (CORS contourné côté serveur, mais hébergeur indisponible ou redirection refusée)." }); }
  if (!response.ok) return json(502, { ok: false, error: `L’hébergeur a répondu HTTP ${response.status}.` });

  const mime = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  const extByMime: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  const ext = extByMime[mime];
  if (!ext) return json(415, { ok: false, error: "Format refusé : seuls JPEG, PNG et WebP sont acceptés." });
  const maxBytes = 12 * 1024 * 1024;
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > maxBytes) return json(413, { ok: false, error: "Photo trop lourde (12 Mo maximum)." });
  if (!response.body) return json(502, { ok: false, error: "L’hébergeur n’a renvoyé aucun fichier." });
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return json(413, { ok: false, error: "Photo supérieure à 12 Mo." });
    }
    chunks.push(value);
  }
  if (total === 0) return json(502, { ok: false, error: "Photo vide." });
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }

  const path = `${body.placeId}/${crypto.randomUUID()}.${ext}`;
  const { error: uploadError } = await admin.storage.from("place-photos").upload(path, bytes, { contentType: mime, upsert: false });
  if (uploadError) return json(500, { ok: false, error: `Échec Storage : ${uploadError.message}` });

  const credit = [body.author?.trim(), body.license?.trim()].filter(Boolean).join(" — ") || null;
  const { error: insertError } = await admin.from("place_photos").insert({
    place_id: body.placeId,
    storage_path: path,
    credit,
    rights_confirmed: false,
    sort: 0,
    source_url: body.sourceUrl || null,
    author: body.author || null,
    license: body.license || null,
    license_url: body.licenseUrl || null,
    permission_confirmed_by: permissionConfirmed ? userData.user.id : null,
    permission_confirmed_at: permissionConfirmed ? new Date().toISOString() : null,
    permission_note: permissionConfirmed ? body.permissionNote!.trim() : null,
  });
  if (insertError) {
    await admin.storage.from("place-photos").remove([path]);
    return json(500, { ok: false, error: `Photo stockée mais métadonnées refusées : ${insertError.message}` });
  }

  return json(200, { ok: true, storagePath: path, bytes: bytes.byteLength, contentType: mime });
});

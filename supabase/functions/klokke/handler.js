// Edge-funksjonen klokke: henter turer for eieren av nøkkelen, rett fra Garmin når Garmin er koblet
// (docs/specs/garmin-kobling.md) og ellers fra intervals.icu (docs/specs/turer-fra-klokka.md).
// Vanlig JavaScript uten Deno og uten supabase-js, slik at Node-testene dekker hele logikken. index.ts er innpakningen.

// Adresser som får kalle funksjonen fra nettleseren, i tillegg til localhost.
// Får appen et eget domene (en CNAME-fil i repoet), må det legges til her.
const ORIGINS = ['https://nordmo.github.io'];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const API = 'https://intervals.icu/api/v1';
const GARMIN = 'https://personal.connectapi.garmin.com';

const cors = origin => ({
  ...(origin && (ORIGINS.includes(origin) || LOCAL.test(origin)) ? { 'access-control-allow-origin': origin } : {}),
  'access-control-allow-headers': 'authorization, apikey, x-client-info, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  vary: 'Origin',
});
const json = (status, body, headers) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json' } });
const gunzip = async bytes => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());

// Garmin leverer FIT-fila i en zip. Størrelsene leses fra innholdslisten bakerst, fordi de kan mangle foran i fila.
async function fitFraZip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u16 = p => v.getUint16(p, true), u32 = p => v.getUint32(p, true);
  if (u32(0) !== 0x04034b50) return b;
  let slutt = b.length - 22;
  while (u32(slutt) !== 0x06054b50) slutt--; // kaster når zip-fila er skadet
  let p = u32(slutt + 16);
  for (let i = u16(slutt + 10); i > 0; i--) {
    const navn = new TextDecoder().decode(b.subarray(p + 46, p + 46 + u16(p + 28))), lokal = u32(p + 42);
    if (/\.fit$/i.test(navn)) {
      const fra = lokal + 30 + u16(lokal + 26) + u16(lokal + 28), data = b.subarray(fra, fra + u32(p + 20));
      return u16(p + 10) === 0 ? data : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    }
    p += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32);
  }
  throw new Error('Ingen FIT-fil i zip-fila');
}

// Turer rett fra Garmins Personal-API. Nøkkelen gir tilgang til mer enn turer, så bare disse tre adressene brukes,
// og videresending avvises slik at nøkkelen aldri følger med til en annen adresse.
async function garmin(userId, params, fetch, env, h) {
  if (!env.GARMIN_API_KEY || !env.GARMIN_OWNER_ID) return json(500, { error: 'Garmin-oppsettet er ufullstendig' }, h);
  if (!userId || userId !== env.GARMIN_OWNER_ID.trim()) return json(403, { error: 'Ikke koblet' }, h);
  const id = params.get('id'), oldest = params.get('oldest');
  if (id ? !/^\d+$/.test(id) : !/^\d{4}-\d{2}-\d{2}$/.test(oldest || '')) return json(400, { error: id ? 'Ugyldig id' : 'oldest mangler' }, h);
  try {
    const t = await fetch(`${GARMIN}/personalapitoken-service/personal-api/personal-api-key/token`, { method: 'POST', headers: { authorization: `ApiKey ${env.GARMIN_API_KEY.trim()}` }, redirect: 'error' });
    if (t.status === 401 || t.status === 403) return json(502, { error: 'Garmin avviste nøkkelen', kode: 'garmin_nokkel' }, h);
    if (!t.ok) throw new Error('token');
    const svar = (await t.text()).trim(), j = svar[0] === '{' ? JSON.parse(svar) : null;
    const token = j ? j.access_token || j.accessToken || j.token : svar.replace(/^"|"$/g, '');
    if (!token) throw new Error('mangler token');
    const hent = async sti => {
      const r = await fetch(GARMIN + sti, { method: 'GET', headers: { authorization: `Bearer ${token}` }, redirect: 'error' });
      if (!r.ok) throw new Error('svar');
      return r;
    };
    if (id) {
      const fit = await fitFraZip(new Uint8Array(await (await hent(`/download-service/files/activity/${id}`)).arrayBuffer()));
      if (new TextDecoder().decode(fit.subarray(8, 12)) !== '.FIT') throw new Error('ikke FIT');
      return new Response(fit, { status: 200, headers: { ...h, 'content-type': 'application/octet-stream' } });
    }
    // Listen kommer nyeste først. startTimeLocal er norsk tid og brukes bare til datoen, beginTimestamp er UTC.
    const turer = [];
    for (let side = 0; side < 20; side++) {
      const liste = await (await hent(`/activitylist-service/activities/search/activities?start=${side * 100}&limit=100`)).json();
      const medTid = liste.filter(a => a.startTimeLocal && a.beginTimestamp); // én ødelagt aktivitet skal ikke stoppe listen
      const iSesong = medTid.filter(a => a.startTimeLocal.slice(0, 10) >= oldest);
      turer.push(...iSesong.filter(a => (a.activityType?.typeKey ?? a.activityType) === 'hiking'));
      if (liste.length < 100 || iSesong.length < medTid.length)
        return json(200, turer.map(a => ({ id: String(a.activityId), start_date: new Date(a.beginTimestamp).toISOString(), distance: a.distance ?? 0 })), h);
    }
    throw new Error('for mange sider');
  } catch {
    return json(502, { error: 'Fikk ikke hentet turer fra Garmin' }, h);
  }
}

// request: forespørselen. fetch: brukes mot Garmin eller intervals.icu. getUser(token): som sb.auth.getUser i supabase-js.
// env: GARMIN_API_KEY og GARMIN_OWNER_ID (bruker-ID i Supabase), eller INTERVALS_API_KEY og INTERVALS_OWNER_EMAIL.
export async function handle(request, fetch, getUser, env) {
  const h = cors(request.headers.get('origin'));
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });

  // Brukeren avgjøres bare av tokenet, aldri av ID, e-post eller andre verdier i forespørselen.
  const token = (request.headers.get('authorization') || '').match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return json(401, { error: 'Ikke innlogget' }, h);
  let user = null;
  try { const { data, error } = await getUser(token); if (!error) user = data?.user || null; } catch { user = null; }
  const email = user?.email;
  if (!email) return json(401, { error: 'Ikke innlogget' }, h);
  const url = new URL(request.url);
  if (env.GARMIN_API_KEY || env.GARMIN_OWNER_ID) return garmin(user.id, url.searchParams, fetch, env, h);
  const owner = String(env.INTERVALS_OWNER_EMAIL || '').toLowerCase();
  if (!owner || !env.INTERVALS_API_KEY || email.toLowerCase() !== owner) return json(403, { error: 'Ikke koblet' }, h);

  const id = url.searchParams.get('id'), oldest = url.searchParams.get('oldest');
  const auth = { authorization: 'Basic ' + btoa(`API_KEY:${env.INTERVALS_API_KEY}`) };
  try {
    if (id) {
      if (!/^[\w-]+$/.test(id)) return json(400, { error: 'Ugyldig id' }, h);
      const r = await fetch(`${API}/activity/${id}/file`, { method: 'GET', headers: auth });
      if (!r.ok) return json(502, { error: 'intervals.icu svarte ikke som ventet' }, h);
      let bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
      return new Response(bytes, { status: 200, headers: { ...h, 'content-type': 'application/octet-stream' } });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(oldest || '')) return json(400, { error: 'oldest mangler' }, h);
    const r = await fetch(`${API}/athlete/0/activities?oldest=${oldest}`, { method: 'GET', headers: auth });
    if (!r.ok) return json(502, { error: 'intervals.icu svarte ikke som ventet' }, h);
    const list = await r.json();
    return json(200, list.filter(a => a.type === 'Hike').map(a => ({ id: String(a.id), start_date: a.start_date, distance: a.distance })), h);
  } catch {
    return json(502, { error: 'Fikk ikke kontakt med intervals.icu' }, h);
  }
}

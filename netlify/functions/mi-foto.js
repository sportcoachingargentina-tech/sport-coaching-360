// ════════════════════════════════════════════════════════════════
// SC360 · Mi SC360 — el jugador sube SU foto para su carta (16/12/2026)
// Sin usuario del panel: entra con su link + su clave de 4 números.
// 1) Se verifica link + clave en la base (mismo límite de 5 intentos).
// 2) La foto (ya achicada en el celular) se guarda con la clave de servicio,
//    que vive solo en Netlify (SUPABASE_SERVICE_KEY), nunca en el navegador.
// 3) Queda SOLO en su Mi SC360: no pisa la foto que cargó el club en el panel.
// ════════════════════════════════════════════════════════════════
const SB_URL = 'https://gltqhcnusblfovhxljcs.supabase.co';
const BUCKET = 'fotos-jugadores';
const MAX_BYTES = 700 * 1024;

const cors = {
  'Access-Control-Allow-Origin': 'https://app.sportcoachingpro.com',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};
const responder = (code, body) => ({ statusCode: code, headers: cors, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return responder(405, { error: 'Método no permitido' });
  const SR = process.env.SUPABASE_SERVICE_KEY;
  if (!SR) return responder(500, { error: 'Falta configurar la clave del servidor' });

  let d = {};
  try { d = JSON.parse(event.body || '{}'); } catch (e) { return responder(400, { error: 'Datos inválidos' }); }
  const t = String(d.t || '').trim(), pin = String(d.pin || '').trim();
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(d.img || ''));
  if (!t || !/^\d{4}$/.test(pin) || !m) return responder(400, { error: 'Datos inválidos' });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 2000 || buf.length > MAX_BYTES || buf[0] !== 0xFF || buf[1] !== 0xD8) return responder(400, { error: 'La foto no es válida' });

  const H = { apikey: SR, Authorization: 'Bearer ' + SR, 'Content-Type': 'application/json' };
  // 1) Link + clave
  let uid = null;
  try {
    const r = await fetch(SB_URL + '/rest/v1/rpc/sc_mi_validar', { method: 'POST', headers: H, body: JSON.stringify({ p_token: t, p_pin: pin }) });
    uid = r.ok ? await r.json() : null;
  } catch (e) { return responder(502, { error: 'Sin conexión con la base' }); }
  if (!uid) return responder(403, { error: 'Clave incorrecta' });

  // 2) Subir la foto
  const ruta = 'mi/' + uid + '/' + Date.now() + '.jpg';
  try {
    const r = await fetch(SB_URL + '/storage/v1/object/' + BUCKET + '/' + ruta, {
      method: 'POST', headers: { apikey: SR, Authorization: 'Bearer ' + SR, 'Content-Type': 'image/jpeg', 'Cache-Control': '31536000' }, body: buf });
    if (!r.ok) return responder(502, { error: 'No se pudo guardar la foto' });
  } catch (e) { return responder(502, { error: 'No se pudo guardar la foto' }); }
  const url = SB_URL + '/storage/v1/object/public/' + BUCKET + '/' + ruta;

  // 3) Guardarla como foto de su Mi SC360
  try {
    const r = await fetch(SB_URL + '/rest/v1/rpc/sc_mi_foto_set', { method: 'POST', headers: H, body: JSON.stringify({ p_uid: uid, p_url: url }) });
    if (!r.ok) return responder(502, { error: 'No se pudo guardar la foto' });
  } catch (e) { return responder(502, { error: 'No se pudo guardar la foto' }); }
  return responder(200, { ok: true, url });
};

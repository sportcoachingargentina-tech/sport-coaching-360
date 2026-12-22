// ════════════════════════════════════════════════════════════════
// SC360 · Mi SC360 — crear la suscripción del plan Básico en Mercado Pago (22/12/2026)
// 1) Se verifica link + clave del deportista (mismo límite de intentos).
// 2) Se crea una suscripción mensual en Mercado Pago con su id como referencia,
//    así el pago se reconoce solo (mp-webhook) y el plan se activa sin carga manual.
// El token de Mercado Pago (MP_ACCESS_TOKEN) vive solo en Netlify, nunca en el navegador.
// ════════════════════════════════════════════════════════════════
const SB_URL = 'https://gltqhcnusblfovhxljcs.supabase.co';
const APP = 'https://app.sportcoachingpro.com';
const cors = {
  'Access-Control-Allow-Origin': APP,
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};
const responder = (code, body) => ({ statusCode: code, headers: cors, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return responder(405, { error: 'Método no permitido' });
  const SR = process.env.SUPABASE_SERVICE_KEY, MP = process.env.MP_ACCESS_TOKEN;
  const precio = Number(process.env.MI_PRECIO_ARS || 7500);
  if (!SR || !MP) return responder(503, { error: 'cobro_no_configurado' });

  let d = {};
  try { d = JSON.parse(event.body || '{}'); } catch (e) { return responder(400, { error: 'Datos inválidos' }); }
  const t = String(d.t || '').trim().slice(0, 80), pin = String(d.pin || '').trim();
  const email = String(d.email || '').trim().toLowerCase().slice(0, 120);
  if (!t || !/^\d{4}$/.test(pin) || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return responder(400, { error: 'Datos inválidos' });

  const H = { apikey: SR, Authorization: 'Bearer ' + SR, 'Content-Type': 'application/json' };
  let uid = null;
  try {
    const r = await fetch(SB_URL + '/rest/v1/rpc/sc_mi_validar', { method: 'POST', headers: H, body: JSON.stringify({ p_token: t, p_pin: pin }) });
    uid = r.ok ? await r.json() : null;
  } catch (e) { return responder(502, { error: 'Sin conexión con la base' }); }
  if (!uid) return responder(403, { error: 'Clave incorrecta' });
  try {
    const r = await fetch(SB_URL + '/rest/v1/rpc/sc_mi_es_publico', { method: 'POST', headers: H, body: JSON.stringify({ p_uid: uid }) });
    if (!r.ok || (await r.json()) !== true) return responder(403, { error: 'Este perfil no usa el plan individual' });
  } catch (e) { return responder(502, { error: 'Sin conexión con la base' }); }

  try {
    const r = await fetch('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + MP, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason: 'Mi SC360 · Plan Básico',
        external_reference: uid,
        payer_email: email,
        auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: precio, currency_id: 'ARS' },
        back_url: APP + '/mi.html?t=' + encodeURIComponent(t) + '&pago=ok',
        status: 'pending'
      })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.init_point) { console.error('MP preapproval', r.status, JSON.stringify(j).slice(0, 300)); return responder(502, { error: 'mp_error', detalle: j.message || '' }); }
    return responder(200, { ok: true, url: j.init_point });
  } catch (e) { return responder(502, { error: 'Sin conexión con Mercado Pago' }); }
};

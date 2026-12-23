// ════════════════════════════════════════════════════════════════
// SC360 · Débito automático mensual de un club (23/12/2026)
// El coordinador, con su sesión del panel, pide el link de suscripción.
// 1) Se verifica con SU sesión que puede ver ese club (las mismas reglas de acceso del panel).
// 2) Se crea en Mercado Pago una suscripción mensual por la cuota del club,
//    con el club como referencia: el aviso (mp-webhook) registra cada cobro solo.
// Por ahora, solo clubes de Argentina (la cuenta de Mercado Pago es argentina).
// ════════════════════════════════════════════════════════════════
const SB_URL = 'https://gltqhcnusblfovhxljcs.supabase.co';
const APP = 'https://app.sportcoachingpro.com';
const cors = {
  'Access-Control-Allow-Origin': APP,
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};
const responder = (code, body) => ({ statusCode: code, headers: cors, body: JSON.stringify(body) });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return responder(405, { error: 'Método no permitido' });
  const SR = process.env.SUPABASE_SERVICE_KEY, MP = process.env.MP_ACCESS_TOKEN;
  if (!SR || !MP) return responder(503, { error: 'cobro_no_configurado' });
  const auth = String((event.headers || {}).authorization || (event.headers || {}).Authorization || '');
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  if (!jwt || jwt.length > 4000) return responder(401, { error: 'Sesión vencida' });

  let d = {};
  try { d = JSON.parse(event.body || '{}'); } catch (e) { return responder(400, { error: 'Datos inválidos' }); }
  const club = String(d.club || '').trim(), email = String(d.email || '').trim().toLowerCase().slice(0, 120);
  if (!UUID.test(club) || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return responder(400, { error: 'Datos inválidos' });

  // El club se lee CON la sesión del usuario: si no tiene acceso, no vuelve nada
  let c = null;
  try {
    const r = await fetch(SB_URL + '/rest/v1/clubes?id=eq.' + club + '&select=id,nombre,pais,cuota_mensual,activo', { headers: { apikey: SR, Authorization: 'Bearer ' + jwt } });
    const rows = r.ok ? await r.json() : [];
    c = Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch (e) { return responder(502, { error: 'Sin conexión con la base' }); }
  if (!c) return responder(403, { error: 'No tenés acceso a ese club' });
  const cuota = Number(c.cuota_mensual);
  if (!(cuota > 0)) return responder(400, { error: 'sin_cuota' });
  if (c.pais && !/^argentina$/i.test(String(c.pais).trim())) return responder(400, { error: 'fuera_de_argentina' });

  try {
    const r = await fetch('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + MP, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason: ('Sport Coaching 360 · ' + String(c.nombre || 'Club')).slice(0, 120),
        external_reference: 'club:' + c.id,
        payer_email: email,
        auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: cuota, currency_id: 'ARS' },
        back_url: APP + '/panel.html?pago=ok',
        status: 'pending'
      })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.init_point) { console.error('MP preapproval club', r.status, JSON.stringify(j).slice(0, 300)); return responder(502, { error: 'mp_error' }); }
    return responder(200, { ok: true, url: j.init_point });
  } catch (e) { return responder(502, { error: 'Sin conexión con Mercado Pago' }); }
};

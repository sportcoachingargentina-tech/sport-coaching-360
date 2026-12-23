// ════════════════════════════════════════════════════════════════
// SC360 · Aviso de Mercado Pago (webhook) — activa el plan solo al cobrarse (22/12/2026)
// No se confía en lo que llega en el aviso: con su id se consulta a Mercado Pago
// y solo un cobro aprobado de una suscripción nuestra registra el pago y extiende el plan.
// Cada cobro se registra una sola vez (referencia "MPauto:<id>").
// ════════════════════════════════════════════════════════════════
const SB_URL = 'https://gltqhcnusblfovhxljcs.supabase.co';
const ok = (msg) => ({ statusCode: 200, headers: { 'Content-Type': 'text/plain' }, body: msg || 'ok' });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST' && event.httpMethod !== 'GET') return { statusCode: 405, body: '' };
  const SR = process.env.SUPABASE_SERVICE_KEY, MP = process.env.MP_ACCESS_TOKEN;
  if (!SR || !MP) return { statusCode: 503, body: 'no configurado' };
  let b = {}; try { b = JSON.parse(event.body || '{}'); } catch (e) {}
  const qs = event.queryStringParameters || {};
  const tipo = String(b.type || b.topic || qs.type || qs.topic || '');
  const id = String((b.data && b.data.id) || qs['data.id'] || qs.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
  if (!id) return ok('sin id');
  // Solo interesan los cobros de suscripciones; el resto se confirma y se ignora
  if (!/authorized_payment/.test(tipo)) return ok('ignorado');

  const MPH = { Authorization: 'Bearer ' + MP };
  let ap, pre;
  try {
    const r = await fetch('https://api.mercadopago.com/authorized_payments/' + id, { headers: MPH });
    if (!r.ok) return { statusCode: 502, body: 'mp ' + r.status };
    ap = await r.json();
  } catch (e) { return { statusCode: 502, body: 'mp' }; }
  const aprobado = ap && ap.payment && ap.payment.status === 'approved';
  if (!aprobado || !ap.preapproval_id) return ok('no aprobado');
  try {
    const r = await fetch('https://api.mercadopago.com/preapproval/' + encodeURIComponent(ap.preapproval_id), { headers: MPH });
    if (!r.ok) return { statusCode: 502, body: 'mp ' + r.status };
    pre = await r.json();
  } catch (e) { return { statusCode: 502, body: 'mp' }; }
  const ref = String(pre && pre.external_reference || '');
  const fecha = String(ap.date_created || ap.debit_date || '').slice(0, 10) || null;
  // Débito mensual de un club (referencia "club:<id>")
  if (/^club:/.test(ref)) {
    const clubId = ref.slice(5);
    if (!UUID.test(clubId)) return ok('suscripción ajena');
    try {
      const r = await fetch(SB_URL + '/rest/v1/rpc/sc_club_pago_auto', {
        method: 'POST', headers: { apikey: SR, Authorization: 'Bearer ' + SR, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_club: clubId, p_monto: Number(ap.transaction_amount) || 0, p_moneda: String(ap.currency_id || 'ARS'), p_fecha: fecha, p_ref: 'MPauto:' + id })
      });
      if (!r.ok) return { statusCode: 502, body: 'base ' + r.status };
    } catch (e) { return { statusCode: 502, body: 'base' }; }
    return ok('registrado club');
  }
  const uid = ref;
  if (!UUID.test(uid)) return ok('suscripción ajena');

  try {
    const r = await fetch(SB_URL + '/rest/v1/rpc/sc_mi_pago_auto', {
      method: 'POST', headers: { apikey: SR, Authorization: 'Bearer ' + SR, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_uid: uid, p_monto: Number(ap.transaction_amount) || 0, p_moneda: String(ap.currency_id || 'ARS'), p_fecha: fecha, p_ref: 'MPauto:' + id })
    });
    if (!r.ok) return { statusCode: 502, body: 'base ' + r.status };
  } catch (e) { return { statusCode: 502, body: 'base' }; }
  return ok('registrado');
};

/* ============================================================
   Función serverless (Vercel): mantiene encendida la base de datos.
   Supabase pausa los proyectos gratuitos con poco uso durante 7 días;
   le basta con unas pocas consultas al día. Vercel llama a esta función
   una vez al día (vercel.json) y ella lee algunas tablas públicas del sitio.
   Solo lee. Si la base no responde, avisa por correo a la iglesia.
   Variables en Vercel: CRON_SECRET (sin ella no se manda correo) y RESEND_API_KEY.
   ============================================================ */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TABLAS = ['content', 'events', 'sermons', 'services', 'team'];

/** La dirección y la clave pública viven en un solo lugar: supabase-config.js. */
function conexion() {
  const t = readFileSync(join(process.cwd(), 'supabase-config.js'), 'utf8');
  const de = (n) => (t.match(new RegExp(n + "\\s*=\\s*'([^']+)'")) || [])[1];
  return { url: de('SUPABASE_URL'), clave: de('SUPABASE_PUBLISHABLE_KEY') };
}

async function leer({ url, clave }, tabla) {
  try {
    const r = await fetch(`${url}/rest/v1/${tabla}?select=*&limit=1`, { headers: { apikey: clave }, signal: AbortSignal.timeout(8000) });
    return { tabla, ok: r.ok, estado: r.status };
  } catch {
    return { tabla, ok: false, estado: 'sin respuesta' };
  }
}

async function avisar(lecturas) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const lista = lecturas.map((l) => `<li>${l.tabla}: ${l.estado}</li>`).join('');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Sitio Sion <onboarding@resend.dev>',
      to: ['sion@manantialdevida.mx'],
      subject: 'La base de datos del sitio no responde',
      html: `<p>La revisión diaria no pudo leer la base de datos de manantialdevida.mx.</p><ul>${lista}</ul><p>Entra a <a href="https://supabase.com/dashboard">Supabase</a> con la cuenta de GitHub SionManantial. Si el proyecto está en pausa, toca <strong>Resume project</strong>.</p>`,
    }),
  });
  return r.ok;
}

export default async function handler(req, res) {
  const secreto = process.env.CRON_SECRET;
  if (secreto && req.headers.authorization !== 'Bearer ' + secreto) { res.status(401).json({ ok: false }); return; }

  const con = conexion();
  const lecturas = await Promise.all(TABLAS.map((t) => leer(con, t)));
  const ok = lecturas.every((l) => l.ok);
  // Sin CRON_SECRET cualquiera podría llamar a esta dirección: entonces no se mandan correos.
  const avisado = !ok && secreto ? await avisar(lecturas).catch(() => false) : false;
  if (!ok) console.error('[latido] la base no respondió', JSON.stringify(lecturas));
  res.status(ok ? 200 : 503).json({ ok, avisado });
}

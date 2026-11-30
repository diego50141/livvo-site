// Checkout de /planes — /api/checkout/?seats=<n>&portals=<0|1>&billing=<monthly|annual>
//
// Función de Vercel (no parte del sitio estático). El botón "Comenzar ahora" de /planes
// apunta aquí con la selección de la calculadora. La función recalcula el pago inicial en el
// servidor (nunca confía en un monto que venga del navegador), firma la transacción con el
// secreto de integridad de Wompi y redirige al Web Checkout con el valor prellenado.
//
// Pago inicial = implementación + primer mes. En anual: implementación + 10 meses (paga 10,
// recibe 12).
//
// Variables de entorno (Vercel → Settings → Environment Variables):
//   WOMPI_PUBLIC_KEY        llave pública del comercio (pub_prod_… o pub_test_…)
//   WOMPI_INTEGRITY_SECRET  secreto de integridad del MISMO ambiente que la llave pública
// Si falta alguna, el botón no se rompe: redirige a WhatsApp con la selección en el mensaje.
//
// Los precios deben coincidir con las constantes de src/pages/planes.astro.

import { createHash, randomBytes } from 'node:crypto';

const PER_SEAT = 300000;
const PORTALS_MONTHLY = 200000;
const IMPL_BASE = 700000;
const IMPL_EXTRA_SEAT = 200000;
const IMPL_PORTALS = 300000;
const ANNUAL_MONTHS_PAID = 10;
const MAX_SEATS = 60;

const WHATSAPP_NUMBER = '573144267806';
const REDIRECT_URL = 'https://livvo.tech/gracias/';
const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

const env = (k: string) => process.env[k]?.trim() || '';
const fmtCop = (n: number) => '$' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { ...HEADERS, Location: location } });
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;

  const seats = Number(params.get('seats') ?? '1');
  if (!Number.isInteger(seats) || seats < 1 || seats > MAX_SEATS) {
    return new Response('Número de asesores no válido.', { status: 400, headers: HEADERS });
  }
  const portals = params.get('portals') === '1';
  const annual = params.get('billing') === 'annual';

  const monthly = PER_SEAT * seats + (portals ? PORTALS_MONTHLY : 0);
  const setup = IMPL_BASE + IMPL_EXTRA_SEAT * (seats - 1) + (portals ? IMPL_PORTALS : 0);
  const amount = setup + (annual ? monthly * ANNUAL_MONTHS_PAID : monthly);

  const publicKey = env('WOMPI_PUBLIC_KEY');
  const integritySecret = env('WOMPI_INTEGRITY_SECRET');

  if (!publicKey || !integritySecret) {
    const message =
      `Hola equipo livvo, quiero comenzar con el plan de ${seats} ${seats === 1 ? 'asesor' : 'asesores'}` +
      `${portals ? ' con integración de portales' : ''}, pago ${annual ? 'anual' : 'mensual'}` +
      ` (pago inicial ${fmtCop(amount)} COP)`;
    return redirect(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`);
  }

  const amountInCents = amount * 100;
  const reference =
    `livvo-plan-${seats}a${portals ? '-portales' : ''}-${annual ? 'anual' : 'mensual'}` +
    `-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
  const signature = createHash('sha256')
    .update(`${reference}${amountInCents}COP${integritySecret}`)
    .digest('hex');

  const checkout = new URL('https://checkout.wompi.co/p/');
  checkout.searchParams.set('public-key', publicKey);
  checkout.searchParams.set('currency', 'COP');
  checkout.searchParams.set('amount-in-cents', String(amountInCents));
  checkout.searchParams.set('reference', reference);
  checkout.searchParams.set('signature:integrity', signature);
  checkout.searchParams.set('redirect-url', REDIRECT_URL);

  return redirect(checkout.toString());
}

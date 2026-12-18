import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';

// Meta Conversions API (server side). Sends Purchase when administration approves a SINPE payment,
// so the sale is counted even if the buyer never reopens the page. Disabled until META_CAPI_ACCESS_TOKEN exists.
// event_id matches the browser pixel (purchase-<orderNumber>) so Meta deduplicates both events.
const GRAPH_VERSION = 'v21.0';
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const metaConfigured = () => Boolean(process.env.META_CAPI_ACCESS_TOKEN && metaPixelId());
const metaPixelId = () => process.env.META_PIXEL_ID || '1616494973611926';

export function normalizePhone(phone: string) {
  const digits = phone.replace(/\D/g, '').replace(/^00/, '');
  return digits.length === 8 ? '506' + digits : digits; // Costa Rican local numbers have 8 digits.
}

export function purchasePayload(reservation: { orderNumber: number; totalCrc: number; confirmedAt: Date | null; buyerName: string; buyerEmail: string; buyerPhone: string; campaign: { title: string; slug: string } }, siteUrl: string) {
  const email = reservation.buyerEmail.trim().toLowerCase();
  const [first = '', ...rest] = reservation.buyerName.trim().toLowerCase().split(/\s+/);
  const phone = normalizePhone(reservation.buyerPhone);
  const userData: Record<string, string[]> = { em: [sha256(email)], external_id: [sha256(email)], country: [sha256('cr')] };
  if (phone) userData.ph = [sha256(phone)];
  if (first) userData.fn = [sha256(first)];
  if (rest.length) userData.ln = [sha256(rest.join(' '))];
  return {
    event_name: 'Purchase',
    event_time: Math.floor((reservation.confirmedAt ?? new Date()).getTime() / 1000),
    event_id: `purchase-${reservation.orderNumber}`,
    action_source: 'website',
    event_source_url: `${siteUrl.replace(/\/$/, '')}/rifa/${encodeURIComponent(reservation.campaign.slug)}`,
    user_data: userData,
    custom_data: { currency: 'CRC', value: reservation.totalCrc, content_type: 'product', content_ids: [reservation.campaign.slug], content_name: reservation.campaign.title, order_id: 'CY-' + String(reservation.orderNumber).padStart(6, '0') },
  };
}

export async function sendMetaPurchase(db: PrismaClient, reservationId: string, log: (message: string) => void) {
  if (!metaConfigured()) return;
  const reservation = await db.reservation.findUnique({
    where: { id: reservationId },
    select: { status: true, paymentMethod: true, orderNumber: true, totalCrc: true, confirmedAt: true, buyerName: true, buyerEmail: true, buyerPhone: true, campaign: { select: { title: true, slug: true, isTest: true } } },
  });
  // Only an approved online payment counts. Reservations, cash sales and technical test raffles are excluded.
  if (!reservation || reservation.status !== 'CONFIRMED' || reservation.paymentMethod === 'CASH' || reservation.campaign.isTest) return;
  const body: Record<string, unknown> = { data: [purchasePayload(reservation, process.env.PUBLIC_APP_URL || 'https://vnovatcg.com')] };
  if (process.env.META_TEST_EVENT_CODE) body.test_event_code = process.env.META_TEST_EVENT_CODE;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${metaPixelId()}/events?access_token=${encodeURIComponent(process.env.META_CAPI_ACCESS_TOKEN!)}`, {
        method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (response.ok) return;
      if (response.status < 500) { log(`Meta CAPI rejected Purchase CY-${reservation.orderNumber}: HTTP ${response.status}`); return; }
    } catch { /* network error: retry */ }
    await new Promise(done => setTimeout(done, attempt * 2000));
  }
  log(`Meta CAPI Purchase CY-${reservation.orderNumber} failed after retries`);
}

export function pagePayload(eventId:string,path:string,fbp:string,agent:string){
  return {event_name:'PageView',event_id:eventId,event_time:Math.floor(Date.now()/1000),
    action_source:'website',event_source_url:new URL(path,process.env.PUBLIC_APP_URL || 'https://vnovatcg.com').href,
    user_data:{fbp,client_user_agent:agent.slice(0,512)}};
}

// Switch on only after checking that another PageView gateway is not active.
export async function sendPage(eventId:string,path:string,cookie:string,agent:string){
  const fbp=cookie.match(/(?:^|;\s*)_fbp=(fb\.\d+\.\d+\.\d+)(?:;|$)/)?.[1];
  if(!fbp || !agent || !metaConfigured() || process.env.META_PAGEVIEW_CAPI!=='true') return;
  const data=[pagePayload(eventId,path,fbp,agent)];
  const response=await fetch('https://graph.facebook.com/'+GRAPH_VERSION+'/'+metaPixelId()+'/events',{
    method:'POST',signal:AbortSignal.timeout(5000),
    headers:{Authorization:'Bearer '+process.env.META_CAPI_ACCESS_TOKEN,'Content-Type':'application/json'},
    body:JSON.stringify({data,test_event_code:process.env.META_TEST_EVENT_CODE})
  });
  if(!response.ok) throw Error('PageView rejected');
}

// Meta Pixel. Loaded from a module (not an inline script) because the CSP only allows script-src 'self' + connect.facebook.net.
// Admin routes are never tracked. Purchase uses the same event_id as the server Conversions API so Meta deduplicates both.
type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: unknown[]; push: Fbq; loaded: boolean; version: string };
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq } }

const PIXEL_ID = import.meta.env.VITE_META_PIXEL_ID || '1616494973611926';
const CURRENCY = 'CRC';
const PURCHASE_WINDOW_MS = 48 * 60 * 60 * 1000; // Meta only deduplicates browser/server events within 48 h.

const tracked = (path = window.location.pathname) => !/^\/pedido(?:\/|$)/.test(path) && !/^\/estudio-(?:vnova|cifraya)(?:\/|$)/.test(path);
let started = false;
let lastPage = '';

function fbq(...args: unknown[]) { try { if (started && tracked()) window.fbq?.(...args); } catch { /* Never block checkout */ } }

function pageView() {
  if (!tracked()) return;
  const page = window.location.pathname + window.location.search;
  if (page === lastPage) return;
  lastPage = page;
  const path=window.location.pathname;
  if(!/^\/(?:ganadores|buscar-boletos|rifa\/[a-zA-Z0-9_-]+)?$/.test(path)) return;
  const eventID=globalThis.crypto?.randomUUID?.();
  fbq('track','PageView',{}, {eventID});
  try { if(eventID && document.cookie.split(';').some(c=>c.trim().startsWith('_fbp='))){
    void fetch('/api/visits',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({eventId:eventID,path})}).catch(()=>{});
  } } catch { /* cookies unavailable */ }
}

export function startMetaPixel() {
  if (started || !PIXEL_ID || typeof window === 'undefined') return;
  if (!tracked()) {
    // Opened directly on admin: wait until the visitor reaches a public route.
    window.addEventListener('popstate', startMetaPixel, { once: true });
    return;
  }
  started = true;
  if (!window.fbq) {
    const stub = function (...args: unknown[]) { stub.callMethod ? stub.callMethod(...args) : stub.queue.push(args); } as Fbq;
    stub.push = stub; stub.loaded = true; stub.version = '2.0'; stub.queue = [];
    window.fbq = stub; if (!window._fbq) window._fbq = stub;
    const script = document.createElement('script');
    script.async = true; script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);
  }
  fbq('init', PIXEL_ID);
  pageView();
  // SPA navigation: App uses history.pushState and popstate.
  const push = history.pushState.bind(history);
  history.pushState = (...args: Parameters<History['pushState']>) => { push(...args); queueMicrotask(pageView); };
  window.addEventListener('popstate', () => queueMicrotask(pageView));
}

const viewed = new Set<string>();
export function trackViewContent(raffle: { slug: string; title: string; priceCrc: number; isTest?: boolean }) {
  if (!raffle.isTest) measure(raffle, 'ViewContent');
  if (!started || !tracked() || raffle.isTest || viewed.has(raffle.slug)) return;
  viewed.add(raffle.slug);
  fbq('track', 'ViewContent', { content_ids: [raffle.slug], content_name: raffle.title, content_type: 'product', value: raffle.priceCrc, currency: CURRENCY });
}

export function trackInitiateCheckout(raffle: { slug: string; title: string; isTest?: boolean }, valueCrc: number, numbers: number) {
  if (raffle.isTest) return;
  if (!trackRaffleStep('CheckoutOpened', raffle, numbers, 'random')) return;
  fbq('track', 'InitiateCheckout', { content_ids: [raffle.slug], content_name: raffle.title, content_type: 'product', value: valueCrc, currency: CURRENCY, num_items: numbers });
}

export const purchaseEventId = (orderNumber: number) => `purchase-${orderNumber}`;

const sentOrders = new Set<number>();
/** Only for an approved payment (status CONFIRMED). Fires once per order per browser. */
export function trackPurchase(order: { orderNumber?: number; status?: string; totalCrc: number; paymentMethod?: string; confirmedAt?: string | null; campaignTitle?: string; campaign?: {isTest?:boolean; title?:string} }) {
  if (!started || !tracked() || order.campaign?.isTest || order.status !== 'CONFIRMED' || !order.orderNumber || order.paymentMethod === 'CASH') return;
  const confirmed = Date.parse(order.confirmedAt || '');
  if (!Number.isFinite(confirmed) || Date.now()-confirmed >= PURCHASE_WINDOW_MS || sentOrders.has(order.orderNumber)) return;
  const key = 'vn-meta-purchase-' + order.orderNumber;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { /* storage blocked: event_id still deduplicates */ }
  sentOrders.add(order.orderNumber);
  fbq('track', 'Purchase', { value: order.totalCrc, currency: CURRENCY, content_type: 'product', content_name: order.campaignTitle, order_id: 'CY-' + String(order.orderNumber).padStart(6, '0') }, { eventID: purchaseEventId(order.orderNumber) });
}

// Funnel milestones: once per raffle and tab session; never include buyer data or ticket values.
type FunnelStep = 'PackageSelected' | 'NumberSelectionStarted' | 'NumbersSelected' | 'ReservationSubmitted' | 'ReservationCreated' | 'ReservationFailed' | 'ProofSelected' | 'ProofUploaded' | 'ProofUploadFailed' | 'HoldExpired' | 'NumberSelectionFailed' | 'CheckoutOpened' | 'CheckoutClosed' | 'FormStarted';
const funnelSeen = new Set<string>();
export function trackRaffleStep(step: FunnelStep, raffle: { slug: string; isTest?: boolean }, quantity: number, mode: 'random' | 'manual') {
  if (!tracked() || raffle.isTest) return;
  if (!['ReservationCreated','ProofUploaded'].includes(step)) measure(raffle,step);
  if (!started) return;
  const key = `vn-funnel-${raffle.slug}-${step}`;
  if (funnelSeen.has(key)) return;
  try { if (sessionStorage.getItem(key)) return; } catch { /* use in-memory fallback */ }
  try {
    fbq('trackCustom', step, { content_ids: [raffle.slug], num_items: quantity, selection_mode: mode });
    funnelSeen.add(key);
    try { sessionStorage.setItem(key, '1'); } catch { /* storage may be blocked */ }
    return true;
  } catch { /* analytics must never interrupt a purchase */ }
}

type VisitContext = { visitor:string; session:string; device:string; source:string };
let current:VisitContext|undefined;
export function journey(){
  try {
    if(current) return current;
    const params=new URLSearchParams(location.search);
    const tag=params.get('utm_campaign') || params.get('utm_source') || (params.has('fbclid')?'meta':'directo');
    let visitor=crypto.randomUUID();
    try {
      const saved=JSON.parse(localStorage.getItem('vn-browser')||'null');
      if(saved?.expires>Date.now()) visitor=saved.visitor;
      else localStorage.setItem('vn-browser',JSON.stringify({visitor,expires:Date.now()+30*86400000}));
    } catch { /* fall back to this tab */ }
    try {
      const saved=JSON.parse(sessionStorage.getItem('vn-visit') || 'null');
      if(saved?.session && saved.visitor && saved.device && saved.source) return current=saved;
    } catch { /* keep an in-memory session when storage is blocked */ }
    current={
      visitor,session:crypto.randomUUID(), device:innerWidth<768?'Móvil':innerWidth<1024?'Tableta':'Escritorio',
      source:/^[a-zA-Z0-9_-]{1,64}$/.test(tag)?tag:'otra'
    };
    sessionStorage.setItem('vn-visit',JSON.stringify(current));
  } catch { /* storage can be disabled */ }
  return current;
}

export function measurePublicVisit(comingSoon:boolean|null){
  if(comingSoon===null || !/^\/(?:ganadores|buscar-boletos|rifa\/[a-zA-Z0-9_-]+)?\/?$/.test(window.location.pathname)) return;
  measure(null,comingSoon?'ComingSoon':'Landing');
}

const recorded=new Set<string>();
export function measure(raffle:{slug:string;id?:string}|null,step:string){
  try {
    if(!tracked() || (raffle && !raffle.id)) return;
    const ctx=journey();
    const key=(raffle?.id || '')+':'+step;
    if(!ctx || recorded.has(key)) return;
    recorded.add(key);
    void fetch('/api/visits',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,
      body:JSON.stringify({...ctx,campaignId:raffle?.id || '',step})})
      .then(r=>{if(!r.ok) recorded.delete(key)}).catch(()=>recorded.delete(key));
  }catch { /* analytics unavailable */ }
}

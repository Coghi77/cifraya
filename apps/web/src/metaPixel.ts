// Meta Pixel. Loaded from a module (not an inline script) because the CSP only allows script-src 'self' + connect.facebook.net.
// Admin routes are never tracked. Purchase uses the same event_id as the server Conversions API so Meta deduplicates both.
type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: unknown[]; push: Fbq; loaded: boolean; version: string };
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq } }

const PIXEL_ID = import.meta.env.VITE_META_PIXEL_ID || '1616494973611926';
const CURRENCY = 'CRC';
const PURCHASE_WINDOW_MS = 48 * 60 * 60 * 1000; // Meta only deduplicates browser/server events within 48 h.

const tracked = (path = window.location.pathname) => !/^\/estudio-(?:vnova|cifraya)(?:\/|$)/.test(path);
let started = false;
let lastPage = '';

function fbq(...args: unknown[]) { if (started && tracked()) window.fbq?.(...args); }

function pageView() {
  if (!tracked()) return;
  const page = window.location.pathname + window.location.search;
  if (page === lastPage) return;
  lastPage = page;
  fbq('track', 'PageView');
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
  window.fbq!('init', PIXEL_ID);
  pageView();
  // SPA navigation: App uses history.pushState and popstate.
  const push = history.pushState.bind(history);
  history.pushState = (...args: Parameters<History['pushState']>) => { push(...args); queueMicrotask(pageView); };
  window.addEventListener('popstate', () => queueMicrotask(pageView));
}

const viewed = new Set<string>();
export function trackViewContent(raffle: { slug: string; title: string; priceCrc: number; isTest?: boolean }) {
  if (raffle.isTest || viewed.has(raffle.slug)) return;
  viewed.add(raffle.slug);
  fbq('track', 'ViewContent', { content_ids: [raffle.slug], content_name: raffle.title, content_type: 'product', value: raffle.priceCrc, currency: CURRENCY });
}

export function trackInitiateCheckout(raffle: { slug: string; title: string; isTest?: boolean }, valueCrc: number, numbers: number) {
  if (raffle.isTest) return;
  fbq('track', 'InitiateCheckout', { content_ids: [raffle.slug], content_name: raffle.title, content_type: 'product', value: valueCrc, currency: CURRENCY, num_items: numbers });
}

export const purchaseEventId = (orderNumber: number) => `purchase-${orderNumber}`;

/** Only for an approved payment (status CONFIRMED). Fires once per order per browser. */
export function trackPurchase(order: { orderNumber?: number; status?: string; totalCrc: number; paymentMethod?: string; confirmedAt?: string | null; campaignTitle?: string }) {
  if (order.status !== 'CONFIRMED' || !order.orderNumber || order.paymentMethod === 'CASH') return;
  if (order.confirmedAt && Date.now() - new Date(order.confirmedAt).getTime() > PURCHASE_WINDOW_MS) return;
  const key = 'vn-meta-purchase-' + order.orderNumber;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { /* storage blocked: event_id still deduplicates */ }
  fbq('track', 'Purchase', { value: order.totalCrc, currency: CURRENCY, content_type: 'product', content_name: order.campaignTitle, order_id: 'CY-' + String(order.orderNumber).padStart(6, '0') }, { eventID: purchaseEventId(order.orderNumber) });
}

// Funnel milestones: once per raffle and tab session; never include buyer data or ticket values.
type FunnelStep = 'PackageSelected' | 'NumberSelectionStarted' | 'NumbersSelected' | 'ReservationSubmitted' | 'ReservationCreated';
const funnelSeen = new Set<string>();
export function trackRaffleStep(step: FunnelStep, raffle: { slug: string; isTest?: boolean }, quantity: number, mode: 'random' | 'manual') {
  if (!started || !tracked() || raffle.isTest) return;
  const key = `vn-funnel-${raffle.slug}-${step}`;
  if (funnelSeen.has(key)) return;
  try { if (sessionStorage.getItem(key)) return; } catch { /* use in-memory fallback */ }
  try {
    fbq('trackCustom', step, { content_ids: [raffle.slug], num_items: quantity, selection_mode: mode });
    funnelSeen.add(key);
    try { sessionStorage.setItem(key, '1'); } catch { /* storage may be blocked */ }
  } catch { /* analytics must never interrupt a purchase */ }
}

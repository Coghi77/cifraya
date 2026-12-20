import {metaReport} from './metaStats.js';
import {context,visit,filters,record,report} from './analytics.js';
import { purchaseDates, purchaseDateWhere } from './purchaseDates.js';
import { validAdminCredential } from './adminCredential.js';
import {readMedia, storeMedia} from './mediaStorage.js';
import { registerSeo } from './seo.js';
import { photoVariant } from './photoVariants.js';
import {cardCollectionInput, cardCollectionUpdate} from './cardCatalog.js';
import { raffleSales, salesWorkbook } from './salesExport.js';
import {drawFields,resolveDrawSchedule} from './drawSchedule.js';
import { composeLotteryNumber } from './lotteryResults.js';
import { purchaseOffer, validStickerQuantity } from './stickers.js';
import { selectNumbers } from './selectionHolds.js';
import { createEmailWorker, enqueuePaymentEmail, emailConfigured, paymentEmail } from './paymentEmails.js';
import { sendMetaPurchase, sendPage } from './metaConversions.js';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, {type FastifyRequest,type FastifyReply} from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { issueAdminSession, verifyAdminSession } from './adminSession.js';
import { invertedValues, reverseNumber } from './invertedNumbers.js';
import { createReservationExpirer } from './reservationExpiry.js';
import { registerSecurityHeaders } from './security.js';
import { normalizePrizeInput, prizeList, validPrizeSources, inversePrizeNumber } from './prizes.js';
import { ticketSearchWhere } from './ticketSearch.js';
import { createPublicCache } from './publicCache.js';

const db = new PrismaClient();
const app = Fastify({ logger: { redact: ['req.headers.authorization', 'req.headers.cookie'], serializers: { req: request => ({ method: request.method, url: request.url?.split('?')[0].replace(/(\/api\/reservations\/)[a-f0-9]{48}/g, '$1[redacted]') }) } } });
// Never expose database diagnostics or internal paths in HTTP errors.
app.setErrorHandler((error, request, reply) => {
  const failure = error as { code?: string; statusCode?: number };
  if (failure.code === 'P2002') return reply.code(409).send({ error: 'Ese identificador ya existe.' });
  const status = failure.statusCode && failure.statusCode >= 400 && failure.statusCode < 500 ? failure.statusCode : 500;
  if (status === 500) request.log.error({ code: failure.code || 'INTERNAL' }, 'Request failed');
  return reply.code(status).send({ error: status === 500 ? 'No se pudo completar la operación. Intentá de nuevo.' : 'Solicitud inválida.' });
});
const publicCache = createPublicCache();
registerSeo(app, async () => {
  const settings = await db.siteSettings.findUnique({where:{id:'main'},select:{comingSoon:true}});
  const comingSoon = settings?.comingSoon ?? false;
  const campaigns = comingSoon ? [] : await db.campaign.findMany({where:{status:'LIVE',isTest:false},select:{slug:true,status:true,isTest:true}});
  return {campaigns,comingSoon};
});
app.get('/api/site-settings', async (_request, reply) => {
  reply.header('Cache-Control', 'no-store');
  const settings = await publicCache.get('site-settings', () => db.siteSettings.findUnique({where:{id:'main'}}));
  return {comingSoon:settings?.comingSoon ?? false};
});
app.put('/api/admin/site-settings', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({error:'Acceso no autorizado'});
  const parsed = z.object({comingSoon:z.boolean()}).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({error:'Configuración inválida'});
  const settings = await db.siteSettings.upsert({where:{id:'main'},create:{id:'main',...parsed.data},update:parsed.data});
  broadcast('campaigns');
  return {comingSoon:settings.comingSoon};
});
// Also stop new purchases from tabs opened before the public screen was enabled.
app.addHook('preHandler', async (request, reply) => {
  const path = request.url.split('?')[0];
  const catalog = /^\/api\/(?:campaigns|campaign-photos|card-collections|winners)(?:\/|$)/.test(path);
  if (catalog && (request.method === 'GET' || request.method === 'HEAD') && !adminAuthorized(request.headers.authorization)) {
    const settings = await publicCache.get('site-settings', () => db.siteSettings.findUnique({where:{id:'main'}}));
    if (settings?.comingSoon) return reply.code(503).header('Cache-Control','no-store').send({error:'Próximamente'});
  }
  if (request.method === 'POST' && (path.startsWith('/api/campaigns/') || path === '/api/reservations')) {
    const settings = await db.siteSettings.findUnique({where:{id:'main'}});
    if (settings?.comingSoon) return reply.code(503).send({error:'Próximamente. Las compras están pausadas.'});
  }
});
app.get('/api/card-collections', async () => db.cardCollection.findMany({where:{published:true},orderBy:{createdAt:'asc'},select:{id:true,name:true,edition:true,sourceUrl:true,cards:true}}));
app.get('/api/admin/card-collections', async (request,reply) => {
  if(!adminAuthorized(request.headers.authorization))return reply.code(401).send({error:'Acceso no autorizado'});
  return db.cardCollection.findMany({orderBy:{createdAt:'asc'}});
});
app.post('/api/admin/card-collections', async (request,reply) => {
  if(!adminAuthorized(request.headers.authorization))return reply.code(401).send({error:'Acceso no autorizado'});
  const parsed=cardCollectionInput.safeParse(request.body);
  if(!parsed.success)return reply.code(400).send({error:'Completá colección, edición, fuente y todas las cartas. Las imágenes y la fuente deben usar HTTPS. Máximo 100 cartas.'});
  return reply.code(201).send(await db.cardCollection.create({data:parsed.data}));
});
app.put<{Params:{id:string}}>('/api/admin/card-collections/:id', async (request,reply) => {
  if(!adminAuthorized(request.headers.authorization))return reply.code(401).send({error:'Acceso no autorizado'});
  const parsed=cardCollectionUpdate.safeParse(request.body);
  if(!parsed.success)return reply.code(400).send({error:'Revisá los campos de la colección y las direcciones HTTPS.'});
  const {version,...data}=parsed.data;
  const result=await db.cardCollection.updateMany({where:{id:request.params.id,version},data:{...data,version:{increment:1}}});
  if(!result.count)return reply.code(409).send({error:'La colección cambió en otra sesión. Conservá tus cambios y volvé a cargar la lista antes de editar.'});
  return {ok:true,version:version+1};
});
const emailWorker = createEmailWorker(db, () => broadcast('reservations'), () => app.log.error('Email worker failed; queued messages retained'));
registerSecurityHeaders(app, process.env.NODE_ENV === 'production');
const subscribers = new Set<(event: string) => void>();
const closeStreams = new Set<() => void>();
function broadcast(event: string) { publicCache.clear(); for (const subscriber of subscribers) subscriber(event); }
await app.register(cors, { origin: ['http://127.0.0.1:4173', 'http://localhost:4173'] });

if (process.env.NODE_ENV === 'production') {
  const apiDirectory = dirname(fileURLToPath(import.meta.url));
  await app.register(fastifyStatic, { root: resolve(apiDirectory, '../../web/dist') });
  app.setNotFoundHandler((request, reply) => {
    if ((request.method === 'GET' || request.method === 'HEAD') && !request.url.startsWith('/api/')) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ error: 'No encontrado' });
  });
}

const campaignInput = z.preprocess(normalizePrizeInput, z.object({
  isTest: z.boolean().default(false),
  title: z.string().min(3).max(120),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(80),
  description: z.string().max(3000).default(''),
  prizes: prizeList,
  prizeSources: z.array(z.number().int().min(-2).max(10_000)).max(10_000),
  imageUrl: z.string().url().refine(value => new URL(value).protocol === 'https:', 'La imagen debe usar HTTPS.').optional(),
  priceCrc: z.number().int().positive().max(100_000_000),
  numbersPerSticker: z.number().int().min(1).max(20).nullable().default(null),
  numberCount: z.union([z.literal(100), z.literal(1000), z.literal(10000), z.literal(100000)]),
  invertedEnabled: z.boolean().default(false),
  invertedPrizeEnabled: z.boolean().default(false),
  packages: z.array(z.object({ quantity: z.number().int().min(1).max(100), priceCrc: z.number().int().positive().max(100_000_000) })).max(10).default([]),
  ...drawFields,
}).refine(data => validPrizeSources(data.prizes, data.prizeSources), { message: 'Cada premio inverso debe apuntar a un premio directo anterior.', path: ['prizeSources'] }).refine(data => data.prizes.length <= data.numberCount, { message: 'No puede haber más premios que números.', path: ['prizes'] }).transform(data => ({ ...data, invertedPrizeEnabled: data.prizeSources.some(source => source > 0), prize: data.prizes[0], prizeCount: data.prizes.length, secondPrize: data.prizes[1], thirdPrize: data.prizes[2] })));


const traffic = new Map<string,number>();
const resetTraffic = setInterval(()=>traffic.clear(),60000);
resetTraffic.unref();
app.addHook('onClose',async()=>clearInterval(resetTraffic));
app.post('/api/visits',{bodyLimit:512},async(request,reply)=>{
  const count=traffic.get(request.ip) || 0;
  if(count>=600 || (!count && traffic.size>=10000)) return reply.code(429).send();
  traffic.set(request.ip,count+1);
  const page=z.object({eventId:z.string().uuid(),path:z.string().max(150).regex(/^\/(?:ganadores|buscar-boletos|rifa\/[a-zA-Z0-9_-]+)?$/)}).strict().safeParse(request.body);
  if(page.success){
    if(process.env.META_PAGEVIEW_CAPI==='true' && (!page.data.path.startsWith('/rifa/') ||
      await db.campaign.findFirst({where:{slug:page.data.path.slice(6),isTest:false,status:'LIVE'},select:{id:true}}))){
      void sendPage(page.data.eventId,page.data.path,request.headers.cookie||'',request.headers['user-agent']||'')
        .catch(()=>app.log.warn('PageView unavailable'));
    }
    return reply.code(204).send();
  }
  const data=visit.safeParse(request.body);
  if(!data.success) return reply.code(400).send();
  await record(db,data.data);
  return reply.code(204).send();
});
app.get('/api/admin/meta-stats',async(request,reply)=>{
  reply.header('Cache-Control','no-store');
  if(!adminAuthorized(request.headers.authorization)) return reply.code(401).send({error:'unauthorized'});
  const dates=purchaseDates.safeParse(request.query);
  const range=dates.success && purchaseDateWhere(dates.data).createdAt;
  if(!range || !range.gte || !range.lt || +range.lt - +range.gte > 28*86400000 || +range.gte>Date.now())
    return reply.code(400).send({error:'range'});
  return metaReport(range.gte,new Date(Math.min(+range.lt,Date.now())));
});
app.get('/api/admin/analytics',async(request,reply)=>{
  reply.header('Cache-Control','no-store');
  if(!adminAuthorized(request.headers.authorization)) return reply.code(401).send({error:'Acceso no autorizado'});
  const data=filters.safeParse(request.query);
  if(!data.success) return reply.code(400).send({error:'Revisá el período seleccionado.'});
  return report(db,data.data);
});

const reservationInput = z.object({
  analytics:context.optional().catch(undefined),
  paymentMethod:z.enum(['SINPE','CASH']).default('SINPE'),
  cashReceived:z.boolean().optional(),
  expectedTotalCrc: z.number().int().positive().optional(),
  campaignId: z.string(),
  values: z.array(z.number().int().nonnegative()).min(1).max(100),
  includeInverted: z.boolean().default(false),
  buyerName: z.string().min(2).max(120),
  buyerEmail: z.string().email().max(200),
  buyerPhone: z.string().min(8).max(25),
});

const proposalInput = z.object({ quantity: z.number().int().min(1).max(100), includeInverted: z.boolean().optional(), values: z.array(z.number().int().min(0).max(99999)).max(100).optional() }).refine(data => !data.values || (data.values.length <= data.quantity && new Set(data.values).size === data.values.length));
function sessionKey(cookie: string | undefined) {
  return cookie?.match(/(?:^|;\s*)cifraya_selection=([a-f0-9]{48})(?:;|$)/)?.[1];
}
const photoInput = z.object({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  base64: z.string().min(1).max(2_800_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

const photoSelect = { select: { id: true }, orderBy: { sortOrder: 'asc' as const } };
const packageSelect = { select: { quantity: true, priceCrc: true }, orderBy: { quantity: 'asc' as const } };
function imageList(photos: { id: string }[]) {
  return photos.map(photo => ({ id: photo.id, url: `/api/campaign-photos/${photo.id}` }));
}
function validPhoto(data: Buffer, mimeType: string) {
  if (data.length === 0 || data.length > 2_000_000) return false;
  if (mimeType === 'image/jpeg') return data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (mimeType === 'image/png') return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP';
}

const failedLogins = new Map<string, { count: number; resetAt: number }>();

function adminAuthorized(header: string | undefined) {
  return Boolean(header?.startsWith('Bearer ') && verifyAdminSession(header.slice(7), process.env.ADMIN_TOKEN));
}

app.post('/api/admin/login', async (request, reply) => {
  const key = request.ip;
  const now = Date.now();
  const attempts = failedLogins.get(key);
  if (!attempts && failedLogins.size >= 10_000) return reply.code(429).send({ error: 'Demasiados intentos. Intentá más tarde.' });
  if (attempts && attempts.resetAt > now && attempts.count >= 5) {
    return reply.code(429).send({ error: 'Demasiados intentos. Volvé a intentar en 15 minutos.' });
  }
  const parsed = z.object({ password: z.string().max(128).optional(), pin: z.string().max(128).optional() }).safeParse(request.body);
  const valid = parsed.success && validAdminCredential(parsed.data.password ?? parsed.data.pin, process.env);
  if (!valid) {
    const current = attempts?.resetAt && attempts.resetAt > now ? attempts : { count: 0, resetAt: now + 15 * 60_000 };
    failedLogins.set(key, { count: current.count + 1, resetAt: current.resetAt });
    return reply.code(401).send({ error: 'Contraseña incorrecta o no configurada.' });
  }
  failedLogins.delete(key);
  if (!process.env.ADMIN_TOKEN || process.env.ADMIN_TOKEN.length < 24) {
    return reply.code(503).send({ error: 'La configuración del panel está incompleta.' });
  }
  return { token: issueAdminSession(process.env.ADMIN_TOKEN, now) };
});

const expireReservations = createReservationExpirer(db, () => broadcast('reservations'));

app.get('/api/health', async () => ({ ok: true, revision: process.env.RENDER_GIT_COMMIT?.slice(0, 12) ?? null }));
app.get('/api/ready', async (_request, reply) => {
  try {
    await publicCache.get('readiness', async () => { await db.$queryRaw`SELECT 1`; return true; });
    return { ok: true };
  } catch { return reply.code(503).send({ ok: false }); }
});

app.get('/api/events', (_request, reply) => {
  if (subscribers.size >= 200) return reply.code(503).send({ error: 'Demasiadas conexiones activas. Intentá de nuevo.' });
  reply.hijack();
  reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  reply.raw.write('retry: 3000\n\n');
  const send = (event: string) => { if (!reply.raw.destroyed && !reply.raw.write(`event: update\ndata: ${event}\n\n`)) reply.raw.destroy(); };
  subscribers.add(send);
  const close = () => reply.raw.end();
  closeStreams.add(close);
  const heartbeat = setInterval(() => { if (!reply.raw.destroyed && !reply.raw.write(': heartbeat\n\n')) reply.raw.destroy(); }, 25_000);
  reply.raw.on('close', () => { clearInterval(heartbeat); subscribers.delete(send); closeStreams.delete(close); });
});

app.get('/api/campaigns', async () => {
  await expireReservations();
  return publicCache.get('campaigns', async () => {
  const campaigns = await db.campaign.findMany({
    where: { status: 'LIVE', isTest: false },
    orderBy: { createdAt: 'desc' },
    include: { photos: photoSelect, packages: packageSelect, _count: { select: { numbers: { where: { status: 'SOLD' } } } } },
  });
  return campaigns.map(({ _count, photos, ...campaign }) => ({ ...campaign, photos: imageList(photos), soldCount: _count.numbers }));
  });
});

app.get<{ Params: { slug: string } }>('/api/campaigns/:slug', async (request, reply) => {
  const campaign = await db.campaign.findUnique({ where: { slug: request.params.slug }, include: { photos: photoSelect, packages: packageSelect, _count: { select: { numbers: { where: { status: 'SOLD' } } } } } });
  if (!campaign || campaign.status !== 'LIVE' || (campaign.isTest && !adminAuthorized(request.headers.authorization))) return reply.code(404).send({ error: 'Rifa no disponible' });
  const { photos, _count, ...data } = campaign;
  return { ...data, photos: imageList(photos), soldCount: _count.numbers };
});

app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/api/campaign-photos/:id', async (request, reply) => {
  const photo = await db.campaignPhoto.findUnique({
    where: { id: request.params.id },
    select: { mimeType: true, data: true, storageKey: true, sha256: true, campaign: { select: { status: true, isTest: true } } },
  });
  if (!photo || photo.campaign.status !== 'LIVE' || photo.campaign.isTest) return reply.code(404).send({ error: 'Foto no disponible' });
  const imageBytes = await readMedia(photo);
  const width = Number(request.query.w);
  if ([640, 1200, 1600].includes(width)) {
    try {
      const optimized = await photoVariant(request.params.id, imageBytes, width);
      return reply.type('image/webp').header('Cache-Control', 'public, max-age=3600').send(optimized);
    } catch { /* Keep a valid original available if conversion fails. */ }
  }
  return reply.type(photo.mimeType).header('Cache-Control', 'public, max-age=3600').send(imageBytes);
});

app.get<{ Params: { slug: string }; Querystring: { page?: string; search?: string } }>('/api/campaigns/:slug/numbers', async (request, reply) => {
  await expireReservations();
  const campaign = await db.campaign.findUnique({ where: { slug: request.params.slug } });
  if (!campaign || campaign.status !== 'LIVE' || (campaign.isTest && !adminAuthorized(request.headers.authorization))) return reply.code(404).send({ error: 'Rifa no disponible' });
  const page = Math.max(1, Math.min(1000, Number(request.query.page) || 1));
  const search = request.query.search?.trim() || '';
  if (search && (!/^[0-9]+$/.test(search) || search.length > campaign.numberWidth)) return reply.code(400).send({ error: 'Buscá por número o por sus primeros dígitos.' });
  const scale = 10 ** (campaign.numberWidth - search.length);
  const where = { campaignId: campaign.id, ...(search ? { value: { gte: Number(search) * scale, lt: (Number(search) + 1) * scale } } : {}) };
  const total = await db.entryNumber.count({ where });
  const numbers = await db.entryNumber.findMany({ where, orderBy: { value: 'asc' }, skip: (page - 1) * 100, take: 100, select: { value: true, status: true, holdKey: true, holdExpiresAt: true } });
  const key = sessionKey(request.headers.cookie);
  return { page, pageCount: Math.ceil(total / 100), numbers: numbers.map(n => ({ value: n.value, status: n.status === 'AVAILABLE' && n.holdKey && n.holdExpiresAt && n.holdExpiresAt > new Date() && n.holdKey !== key ? 'HELD' : n.status })) };
});

app.post<{ Params: { slug: string } }>('/api/campaigns/:slug/proposal', async (request, reply) => {
  await expireReservations();
  const parsed = proposalInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Seleccioná un paquete válido.' });
  const campaign = await db.campaign.findUnique({ where: { slug: request.params.slug }, select: { id: true, status: true, isTest: true, numberWidth: true, invertedEnabled: true, numbersPerSticker: true, packages: { select: { quantity: true } } } });
  if (!campaign || campaign.status !== 'LIVE' || (campaign.isTest && !adminAuthorized(request.headers.authorization))) return reply.code(404).send({ error: 'Rifa no disponible.' });
  const offeredQuantities = campaign.packages.length ? campaign.packages.map(item => item.quantity) : [1];
  if (campaign.numbersPerSticker ? (!validStickerQuantity(parsed.data.quantity, campaign.numbersPerSticker) || (campaign.packages.length > 0 && !offeredQuantities.includes(parsed.data.quantity))) : !offeredQuantities.includes(parsed.data.quantity)) return reply.code(400).send({ error: 'Esa cantidad no está disponible para esta rifa.' });
  let key = sessionKey(request.headers.cookie);
  if (!key) {
    key = randomBytes(24).toString('hex');
    reply.header('Set-Cookie', `cifraya_selection=${key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  }
  try {
    const proposal = await selectNumbers(db, campaign, key, parsed.data);
    broadcast('numbers');
    return proposal;
  } catch (error) {
    if (error instanceof Error && error.message === 'PRICE_CHANGED') return reply.code(409).send({ error: 'Las tarjetas cambiaron. Revisá el precio actualizado antes de reservar.' });
    if (error instanceof Error && error.message === 'CAMPAIGN_CLOSED') return reply.code(409).send({ error: 'Esta rifa ya no está disponible.' });
    if (error instanceof Error && error.message === 'NUMBER_UNAVAILABLE') return reply.code(409).send({ error: 'La selección cambió. Volvé a generar números.' });
    if (error instanceof Error && error.message === 'NO_CHANGES_LEFT') return reply.code(409).send({ error: 'Ya usaste los cinco cambios disponibles.' });
    if (error instanceof Error && error.message === 'NOT_ENOUGH_NUMBERS') return reply.code(409).send({ error: 'No quedan suficientes números disponibles.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) return reply.code(409).send({ error: 'La selección cambió. Intentá de nuevo.' });
    throw error;
  }
});

async function createReservation(request:FastifyRequest,reply:FastifyReply,allowCash=false) {
  await expireReservations();
  const parsed = reservationInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Datos inválidos', details: parsed.error.flatten() });
  const input = parsed.data;
  const cash=input.paymentMethod==='CASH';
  if(cash && (!allowCash || !adminAuthorized(request.headers.authorization)))return reply.code(403).send({error:'El efectivo solo se registra desde administración.'});
  if(cash && input.cashReceived!==true)return reply.code(400).send({error:'Confirmá que recibiste el dinero en efectivo.'});
  const uniqueValues = [...new Set(input.values)];
  if (uniqueValues.length !== input.values.length) return reply.code(400).send({ error: 'Hay números repetidos en la selección' });
  const campaign = await db.campaign.findUnique({ where: { id: input.campaignId }, include: { packages: packageSelect } });
  if (!campaign || campaign.status !== 'LIVE' || (campaign.isTest && !adminAuthorized(request.headers.authorization))) return reply.code(404).send({ error: 'Rifa no disponible' });
  if (uniqueValues.some(value => value >= campaign.numberCount)) return reply.code(400).send({ error: 'Número fuera del rango' });
  const selectedPackage = purchaseOffer(campaign, uniqueValues.length);
  if (!selectedPackage) return reply.code(400).send({ error: 'Elegí una cantidad válida para esta rifa.' });
  if (input.includeInverted && !campaign.invertedEnabled) return reply.code(400).send({ error: 'Esta rifa no ofrece números invertidos.' });
  const extraValues = input.includeInverted ? invertedValues(uniqueValues, campaign.numberWidth, new Set(uniqueValues.map(value => reverseNumber(value, campaign.numberWidth)))) : [];
  if (input.includeInverted && !extraValues) return reply.code(400).send({ error: 'Estos números no admiten un conjunto invertido distinto.' });
  const allValues = [...uniqueValues, ...(extraValues || [])];

  try {
    const reservation = await db.$transaction(async tx => {
      const liveCampaign = await tx.campaign.findUnique({ where: { id: campaign.id }, include: { packages: packageSelect } });
      if (liveCampaign?.status !== 'LIVE') throw new Error('CAMPAIGN_CLOSED');
      const liveOffer = purchaseOffer(liveCampaign, uniqueValues.length);
      if (!liveOffer || liveCampaign.numbersPerSticker !== campaign.numbersPerSticker || liveOffer.priceCrc !== selectedPackage.priceCrc || (input.expectedTotalCrc !== undefined && input.expectedTotalCrc !== liveOffer.priceCrc * (input.includeInverted ? 2 : 1))) throw new Error('PRICE_CHANGED');
      const key = sessionKey(request.headers.cookie);
      if (!key) throw new Error('PROPOSAL_REQUIRED');
      const proposal = await tx.numberProposal.findUnique({ where: { campaignId_sessionKey: { campaignId: campaign.id, sessionKey: key } } });
      if (!proposal || proposal.consumedAt || proposal.expiresAt <= new Date() || proposal.values.length !== uniqueValues.length || proposal.values.some((value, index) => value !== uniqueValues[index])) throw new Error('PROPOSAL_REQUIRED');
      const consumed = await tx.numberProposal.updateMany({ where: { id: proposal.id, consumedAt: null, expiresAt: { gt: new Date() } }, data: { consumedAt: new Date() } });
      if (consumed.count !== 1) throw new Error('PROPOSAL_REQUIRED');
      const created = await tx.reservation.create({
        data: {
          journey: !campaign.isTest && !allowCash ? input.analytics?.session : undefined,
          paymentMethod:input.paymentMethod,
          ...(cash?{status:'CONFIRMED' as const,confirmedAt:new Date()}:{}),
          lookupToken: randomBytes(24).toString('hex'),
          campaignId: campaign.id,
          buyerName: input.buyerName,
          buyerEmail: input.buyerEmail,
          buyerPhone: input.buyerPhone,
          selectedValues: allValues,
          baseValues: uniqueValues,
          includesInverted: input.includeInverted,
          stickerCount: liveCampaign.numbersPerSticker ? uniqueValues.length / liveCampaign.numbersPerSticker : null,
          numbersPerSticker: liveCampaign.numbersPerSticker,
          totalCrc: selectedPackage.priceCrc * (input.includeInverted ? 2 : 1),
          expiresAt: new Date(Date.now() + 30 * 60_000),
        },
      });
      const claimed = await tx.entryNumber.updateMany({
        where: { campaignId: campaign.id, value: { in: allValues }, status: 'AVAILABLE', holdKey: key, holdExpiresAt: { gt: new Date() } },
        data: { status: cash?'SOLD':'RESERVED', reservationId: created.id, holdKey: null, holdExpiresAt: null },
      });
      if (claimed.count !== allValues.length) throw new Error('NUMBER_UNAVAILABLE');
      await tx.entryNumber.updateMany({ where: { campaignId: campaign.id, holdKey: key }, data: { holdKey: null, holdExpiresAt: null } });
      await enqueuePaymentEmail(tx, created.id, cash?'CONFIRMED':'RESERVED');
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if(reservation.journey && input.analytics) void record(db,{...input.analytics,campaignId:campaign.id,step:'ReservationSubmitted'}).catch(()=>app.log.warn('Visit unavailable'));
    broadcast('reservations');
    emailWorker.kick();
    return reply.code(201).send({
      ...(adminAuthorized(request.headers.authorization) ? {reservationId:reservation.id} : {}),
      token: reservation.lookupToken,
      orderNumber: reservation.orderNumber,
      expiresAt: reservation.expiresAt,
      values: allValues,
      baseValues: uniqueValues,
      includesInverted: input.includeInverted,
      stickerCount: reservation.stickerCount, numbersPerSticker: reservation.numbersPerSticker,
    totalCrc: reservation.totalCrc,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'PRICE_CHANGED') return reply.code(409).send({ error: 'Las tarjetas cambiaron. Revisá el precio actualizado antes de reservar.' });
    if (error instanceof Error && error.message === 'CAMPAIGN_CLOSED') return reply.code(409).send({ error: 'Esta rifa ya no está disponible.' });
    if (error instanceof Error && error.message === 'PROPOSAL_REQUIRED') return reply.code(409).send({ error: 'Generá tus números desde esta página antes de apartarlos.' });
    if (error instanceof Error && error.message === 'NUMBER_UNAVAILABLE') {
      return reply.code(409).send({ error: 'Uno de los números acaba de ser apartado. Actualizá la selección.' });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      return reply.code(409).send({ error: 'Hubo otra selección al mismo tiempo. Intentá de nuevo.' });
    }
    throw error;
  }
}
app.post('/api/reservations',(request,reply)=>createReservation(request,reply));
app.post('/api/admin/reservations',async(request,reply)=>{
 if(!adminAuthorized(request.headers.authorization))return reply.code(401).send({error:'Acceso no autorizado'});
 return createReservation(request,reply,true);
});

app.get<{ Params: { token: string } }>('/api/reservations/:token', async (request, reply) => {
  await expireReservations();
  const reservation = await db.reservation.findUnique({
    where: { lookupToken: request.params.token },
    include: { campaign: { select: { title: true, numberWidth: true, priceCrc: true, isTest: true } }, numbers: { select: { value: true } }, _count: { select: { proofs: true } } },
  });
  if (!reservation) return reply.code(404).send({ error: 'Reserva no encontrada' });
  return {
    status: reservation.status,
    expiresAt: reservation.expiresAt,
    paymentMethod:reservation.paymentMethod, orderNumber: reservation.orderNumber, createdAt: reservation.createdAt, confirmedAt: reservation.confirmedAt,
    buyerName: reservation.buyerName,
    stickerCount: reservation.stickerCount, numbersPerSticker: reservation.numbersPerSticker,
    totalCrc: reservation.totalCrc,
    proofCount: reservation._count.proofs,
    proofSubmittedAt: reservation.proofSubmittedAt,
    reviewNote: reservation.reviewNote,
    values: reservation.selectedValues.length ? reservation.selectedValues : reservation.numbers.map(number => number.value),
    baseValues: reservation.baseValues.length ? reservation.baseValues : reservation.selectedValues,
    includesInverted: reservation.includesInverted,
    campaign: reservation.campaign,
  };
});

app.post('/api/reservations/lookup', async (request, reply) => {
  const parsed = z.object({ token: z.string().regex(/^[a-f0-9]{48}$/i) }).safeParse(request.body);
  if (!parsed.success) return reply.code(404).send({ error: 'No encontramos una reserva con ese código.' });
  await expireReservations();
  const reservation = await db.reservation.findUnique({
    where: { lookupToken: parsed.data.token },
    select: {
      paymentMethod:true, orderNumber: true, createdAt: true, confirmedAt: true, stickerCount: true, numbersPerSticker: true,
      buyerName: true,
      status: true,
      expiresAt: true,
      selectedValues: true,
      baseValues: true,
      includesInverted: true,
      totalCrc: true,
      proofSubmittedAt: true,
      reviewNote: true,
      _count: { select: { proofs: true } },
      numbers: { select: { value: true } },
      campaign: { select: { title: true, numberWidth: true, priceCrc: true, isTest: true } },
    },
  });
  if (!reservation) return reply.code(404).send({ error: 'No encontramos una reserva con ese código.' });
  return {
    paymentMethod:reservation.paymentMethod, orderNumber: reservation.orderNumber, createdAt: reservation.createdAt, confirmedAt: reservation.confirmedAt,
    buyerName: reservation.buyerName,
    status: reservation.status,
    stickerCount: reservation.stickerCount, numbersPerSticker: reservation.numbersPerSticker,
    totalCrc: reservation.totalCrc,
    proofCount: reservation._count.proofs,
    proofSubmittedAt: reservation.proofSubmittedAt,
    reviewNote: reservation.reviewNote,
    expiresAt: reservation.expiresAt,
    values: reservation.selectedValues.length ? reservation.selectedValues : reservation.numbers.map(number => number.value),
    baseValues: reservation.baseValues.length ? reservation.baseValues : reservation.selectedValues,
    includesInverted: reservation.includesInverted,
    campaign: reservation.campaign,
  };
});

app.post<{ Params: { token: string } }>('/api/reservations/:token/proofs', { bodyLimit: 3_000_000 }, async (request, reply) => {
  await expireReservations();
  if (!/^[a-f0-9]{48}$/i.test(request.params.token)) return reply.code(404).send({ error: 'Reserva no encontrada.' });
  const parsed = photoInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'El comprobante debe ser JPG, PNG o WebP y pesar menos de 2 MB.' });
  const bytes = Buffer.from(parsed.data.base64, 'base64');
  if (!validPhoto(bytes, parsed.data.mimeType)) return reply.code(400).send({ error: 'Archivo inválido o demasiado grande.' });
  const eligible = await db.reservation.findUnique({where:{lookupToken:request.params.token},select:{status:true,expiresAt:true,_count:{select:{proofs:true}}}});
  if (!eligible || !['ACTIVE','PENDING_REVIEW'].includes(eligible.status) || (eligible.status==='ACTIVE' && eligible.expiresAt<=new Date())) return reply.code(409).send({error:'La reserva ya venció o fue revisada.'});
  if(eligible._count.proofs>=3)return reply.code(409).send({error:'Podés adjuntar hasta tres comprobantes.'});
  const stored = await storeMedia(bytes,parsed.data.mimeType,'proofs');
  try {
    const proof = await db.$transaction(async tx => {
      const reservation = await tx.reservation.findUnique({ where: { lookupToken: request.params.token }, select: { id: true, status: true, expiresAt: true, _count: { select: { proofs: true } } } });
      if (!reservation || !['ACTIVE', 'PENDING_REVIEW'].includes(reservation.status) || (reservation.status === 'ACTIVE' && reservation.expiresAt <= new Date())) throw new Error('RESERVATION_CLOSED');
      if (reservation._count.proofs >= 3) throw new Error('PROOF_LIMIT');
      const created = await tx.paymentProof.create({ data: { reservationId: reservation.id, mimeType: parsed.data.mimeType, ...stored }, select: { id: true } });
      if (reservation.status === 'ACTIVE') {
        const updated = await tx.reservation.updateMany({ where: { id: reservation.id, status: 'ACTIVE', expiresAt: { gt: new Date() } }, data: { status: 'PENDING_REVIEW', proofSubmittedAt: new Date() } });
        if (updated.count !== 1) throw new Error('RESERVATION_CLOSED');
        // The initial reservation email includes proof-upload instructions and review status guidance.
      }
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    broadcast('proofs');
    emailWorker.kick();
    return reply.code(201).send({ id: proof.id, status: 'PENDING_REVIEW' });
  } catch (error) {
    if (error instanceof Error && error.message === 'RESERVATION_CLOSED') return reply.code(409).send({ error: 'La reserva ya venció o fue revisada.' });
    if (error instanceof Error && error.message === 'PROOF_LIMIT') return reply.code(409).send({ error: 'Podés adjuntar hasta tres comprobantes.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return reply.code(409).send({ error: 'La reserva cambió. Intentá de nuevo.' });
    throw error;
  }
});

app.get('/api/admin/preview/session', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  return {ok:true};
});

app.get('/api/admin/preview', async (request, reply) => {
  reply.header('Cache-Control','private, no-store');
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const items = await db.campaign.findMany({
    orderBy:{createdAt:'desc'},
    include:{photos:photoSelect,packages:packageSelect,_count:{select:{numbers:{where:{status:'SOLD'}}}}}
  });
  // Keep the public ordering first, then show work in progress.
  const rank=(c:typeof items[number])=>c.status==='CLOSED'?2:c.status==='LIVE' && !c.isTest ? 0 : 1;
  return items.sort((a,b)=>rank(a)-rank(b)).map(({photos,_count,...campaign})=>({
    ...campaign,photos:imageList(photos),soldCount:_count.numbers
  }));
});

app.get('/api/admin/campaigns', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const campaigns = await db.campaign.findMany({ orderBy: { createdAt: 'desc' }, include: { photos: photoSelect, packages: packageSelect, winners: { select: { position: true, numberValue: true, reservationId: true }, orderBy: { position: 'asc' } } } });
  return campaigns.map(({ photos, ...campaign }) => ({ ...campaign, photos: imageList(photos) }));
});

app.get<{ Params: { id: string } }>('/api/admin/campaign-photos/:id', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const photo = await db.campaignPhoto.findUnique({ where: { id: request.params.id }, select: { mimeType: true, data: true, storageKey: true, sha256: true } });
  if (!photo) return reply.code(404).send({ error: 'Foto no encontrada' });
  return reply.type(photo.mimeType).header('Cache-Control', 'private, no-store').send(await readMedia(photo));
});

app.post<{ Params: { id: string } }>('/api/admin/campaigns/:id/photos', { bodyLimit: 3_000_000 }, async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const parsed = photoInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'La foto debe ser JPG, PNG o WebP y pesar menos de 2 MB.' });
  const bytes = Buffer.from(parsed.data.base64, 'base64');
  if (!validPhoto(bytes, parsed.data.mimeType)) return reply.code(400).send({ error: 'Archivo de imagen inválido o demasiado grande.' });
  const eligible = await db.campaign.findUnique({where:{id:request.params.id},select:{_count:{select:{photos:true}}}});
  if(!eligible)return reply.code(404).send({error:'Rifa no encontrada'});
  if(eligible._count.photos>=3)return reply.code(409).send({error:'Cada rifa admite hasta 3 fotos.'});
  const stored = await storeMedia(bytes,parsed.data.mimeType,'photos');
  try {
    const photo = await db.$transaction(async tx => {
      const campaign = await tx.campaign.findUnique({ where: { id: request.params.id }, select: { id: true, _count: { select: { photos: true } } } });
      if (!campaign) throw new Error('CAMPAIGN_NOT_FOUND');
      if (campaign._count.photos >= 3) throw new Error('PHOTO_LIMIT');
      return tx.campaignPhoto.create({
        data: { campaignId: campaign.id, mimeType: parsed.data.mimeType, ...stored, sortOrder: campaign._count.photos },
        select: { id: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    broadcast('campaigns');
    return reply.code(201).send({ id: photo.id, url: `/api/campaign-photos/${photo.id}` });
  } catch (error) {
    if (error instanceof Error && error.message === 'CAMPAIGN_NOT_FOUND') return reply.code(404).send({ error: 'Rifa no encontrada' });
    if (error instanceof Error && error.message === 'PHOTO_LIMIT') return reply.code(409).send({ error: 'Cada rifa admite hasta 3 fotos.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return reply.code(409).send({ error: 'Las fotos cambiaron. Intentá de nuevo.' });
    throw error;
  }
});

app.delete<{ Params: { id: string } }>('/api/admin/campaign-photos/:id', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const deleted = await db.campaignPhoto.deleteMany({ where: { id: request.params.id } });
  if (!deleted.count) return reply.code(404).send({ error: 'Foto no encontrada' });
  broadcast('campaigns');
  return { ok: true };
});

app.get('/api/admin/reservations', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  await expireReservations();
  const reservations = await db.reservation.findMany({
    where: { status: { in: ['ACTIVE', 'PENDING_REVIEW'] } },
    orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
    take: 100,
    select: {
      id: true,
      buyerName: true,
      status: true,
      createdAt: true,
      expiresAt: true,
      selectedValues: true,
      totalCrc: true,
      proofSubmittedAt: true,
      _count: { select: { proofs: true } },
      campaign: { select: { title: true, numberWidth: true } },
      numbers: { select: { value: true }, orderBy: { value: 'asc' } },
    },
  });
  return reservations.map(({ numbers, selectedValues, _count, ...reservation }) => ({
    ...reservation,
    proofCount: _count.proofs,
    ticketCount: selectedValues.length || numbers.length,
    values: selectedValues.length ? selectedValues : numbers.map(number => number.value),
  }));
});

app.get<{ Params: { id: string } }>('/api/admin/reservations/:id', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  await expireReservations();
  const reservation = await db.reservation.findUnique({ where: { id: request.params.id }, select: {
    paymentMethod:true, id: true, orderNumber: true, buyerName: true, buyerEmail: true, buyerPhone: true, selectedValues: true, status: true, totalCrc: true,
    createdAt: true, expiresAt: true, proofSubmittedAt: true, confirmedAt: true, reviewNote: true,
    campaign: { select: { title: true, numberWidth: true } },
    proofs: { orderBy: { createdAt: 'asc' }, select: { id: true, createdAt: true } },
    emails: { select: { status: true, sentAt: true, lastError: true }, orderBy: { createdAt: 'desc' } },
  } });
  if (!reservation) return reply.code(404).send({ error: 'Reserva no encontrada.' });
  return { ...reservation, emailConfigured: emailConfigured() };
});

app.get<{ Params: { id: string } }>('/api/admin/payment-proofs/:id', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const proof = await db.paymentProof.findUnique({ where: { id: request.params.id }, select: { mimeType: true, data: true, storageKey: true, sha256: true } });
  if (!proof) return reply.code(404).send({ error: 'Comprobante no encontrado.' });
  return reply.type(proof.mimeType).header('Cache-Control', 'private, no-store').send(await readMedia(proof));
});

app.post('/api/admin/campaigns', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const parsed = campaignInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Datos inválidos', details: parsed.error.flatten() });
  const input = parsed.data;
  const schedule=resolveDrawSchedule(input);
  if(!schedule.success) return reply.code(400).send({error:"Indicá la fecha y hora del sorteo."});
  if (new Set(input.packages.map(item => item.quantity)).size !== input.packages.length || input.packages.some(item => input.numbersPerSticker ? !validStickerQuantity(item.quantity, input.numbersPerSticker) : (item.quantity < 2 || item.quantity > 20 || item.priceCrc >= item.quantity * input.priceCrc))) {
    return reply.code(400).send({ error: 'Revisá las tarjetas: las cantidades deben ser distintas, incluir boletos completos y respetar los límites.' });
  }
  const campaign = await db.$transaction(async tx => {
    const created = await tx.campaign.create({
      data: {
        isTest: input.isTest,
        title: input.title,
        slug: input.slug,
        description: input.description,
        prize: input.prize,
        prizes: input.prizes, prizeSources: input.prizeSources, prizeCount: input.prizeCount,
        secondPrize: input.prizeCount >= 2 ? input.secondPrize : null,
        thirdPrize: input.prizes[2] ?? null,
        imageUrl: input.imageUrl,
        priceCrc: input.priceCrc,
        numbersPerSticker: input.numbersPerSticker,
        numberCount: input.numberCount,
        numberWidth: String(input.numberCount - 1).length,
        invertedEnabled: input.invertedEnabled,
        invertedPrizeEnabled: input.invertedPrizeEnabled,
        ...schedule.data,
        packages: { create: input.packages },
      },
    });
    for (let start = 0; start < input.numberCount; start += 1000) {
      await tx.entryNumber.createMany({
        data: Array.from({ length: Math.min(1000, input.numberCount - start) }, (_, offset) => ({
          campaignId: created.id,
          value: start + offset,
        })),
      });
    }
    return created;
  }, { timeout: 60_000 });
  broadcast('campaigns');
  return reply.code(201).send(campaign);
});

app.patch<{ Params: { id: string } }>('/api/admin/campaigns/:id', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const current = await db.campaign.findUnique({ where: { id: request.params.id }, select: { status: true, drawMode:true, drawDate:true } });
  if (!current) return reply.code(404).send({ error: 'Rifa no encontrada.' });
  const parsed = (current.status === 'DRAFT' ? campaignInput : z.object({ ...drawFields, title: z.string().min(3).max(120), description: z.string().max(3000).default(''), packages: z.array(z.object({quantity:z.number().int().min(1).max(100),priceCrc:z.number().int().positive().max(100_000_000)})).max(10).optional(), numbersPerSticker: z.number().int().min(1).max(20).optional() }).strict()).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Revisá los datos de la rifa.' });
  const hasSchedule=parsed.data.drawMode!==undefined || parsed.data.drawDate!==undefined;
  const schedule=resolveDrawSchedule(parsed.data,current);
  if(!schedule.success || (hasSchedule && current.status==='CLOSED')) return reply.code(400).send({error:'Revisá la fecha del sorteo; una rifa finalizada no admite cambios de fecha.'});
  const scheduleUpdate=hasSchedule ? schedule.data : {};
  try {
    const updated = await db.$transaction(async tx => {
      const campaign = await tx.campaign.findUnique({ where: { id: request.params.id }, select: { status: true, numbersPerSticker: true, numberCount: true, _count: { select: { reservations: true, winners: true } } } });
      if (!campaign || campaign.status !== current.status) throw new Error('CAMPAIGN_CHANGED');
      if (campaign.status !== 'DRAFT') {
        let packages = parsed.data.packages;
        // Numbers per boleto may change on a LIVE sticker raffle. It only applies to new
        // selections: every Reservation keeps its own numbersPerSticker, stickerCount,
        // selectedValues and totalCrc, and is never written here.
        const requestedPerSticker = parsed.data.numbersPerSticker;
        const perStickerChanged = requestedPerSticker !== undefined && requestedPerSticker !== campaign.numbersPerSticker;
        if (perStickerChanged && (campaign.status !== 'LIVE' || !campaign.numbersPerSticker)) throw new Error('PER_STICKER_LOCKED');
        const perSticker = perStickerChanged ? requestedPerSticker! : campaign.numbersPerSticker || 1;
        if (perStickerChanged && packages === undefined) {
          // Keep the same boletos and prices per card, recalculating how many numbers each includes.
          const current = await tx.pricePackage.findMany({ where: { campaignId: request.params.id }, select: { quantity: true, priceCrc: true } });
          packages = current.map(item => ({ quantity: item.quantity / campaign.numbersPerSticker! * perSticker, priceCrc: item.priceCrc }));
        }
        if (packages !== undefined) {
          if (campaign.status !== 'LIVE') throw new Error('CAMPAIGN_CHANGED');
          if (new Set(packages.map(item => item.quantity)).size !== packages.length || packages.some(item => !validStickerQuantity(item.quantity, perSticker))) throw new Error('INVALID_PACKAGES');
          await tx.pricePackage.deleteMany({where:{campaignId:request.params.id}});
        }
        if (perStickerChanged) {
          // Temporary selections were sized for the old boleto; release them so buyers choose again.
          await tx.numberProposal.deleteMany({ where: { campaignId: request.params.id, consumedAt: null } });
          await tx.entryNumber.updateMany({ where: { campaignId: request.params.id, status: 'AVAILABLE', holdKey: { not: null } }, data: { holdKey: null, holdExpiresAt: null } });
        }
        return tx.campaign.update({where:{id:request.params.id},data:{...scheduleUpdate,title:parsed.data.title,description:parsed.data.description,...(perStickerChanged ? {numbersPerSticker: perSticker} : {}),...(packages !== undefined ? {packages:{create:packages}} : {})}});
      }
      const input = parsed.data as z.infer<typeof campaignInput>;
      if (campaign._count.reservations || campaign._count.winners) throw new Error('CAMPAIGN_CHANGED');
      if (new Set(input.packages.map(item => item.quantity)).size !== input.packages.length || input.packages.some(item => input.numbersPerSticker ? !validStickerQuantity(item.quantity, input.numbersPerSticker) : (item.quantity < 2 || item.quantity > 20 || item.priceCrc >= item.quantity * input.priceCrc))) throw new Error('INVALID_PACKAGES');
      if (input.numberCount !== campaign.numberCount) {
        await tx.entryNumber.deleteMany({ where: { campaignId: request.params.id } });
        for (let start = 0; start < input.numberCount; start += 1000) await tx.entryNumber.createMany({
          data: Array.from({ length: Math.min(1000, input.numberCount - start) }, (_, offset) => ({ campaignId: request.params.id, value: start + offset })),
        });
      }
      await tx.pricePackage.deleteMany({ where: { campaignId: request.params.id } });
      return tx.campaign.update({ where: { id: request.params.id }, data: {
        ...scheduleUpdate, title: input.title, slug: input.slug, description: input.description, prize: input.prize,
        prizes: input.prizes, prizeSources: input.prizeSources, prizeCount: input.prizeCount, secondPrize: input.prizeCount >= 2 ? input.secondPrize : null,
        thirdPrize: input.prizes[2] ?? null, priceCrc: input.priceCrc, numbersPerSticker: input.numbersPerSticker,
        numberCount: input.numberCount, numberWidth: String(input.numberCount - 1).length,
        invertedEnabled: input.invertedEnabled, invertedPrizeEnabled: input.invertedPrizeEnabled,
        packages: { create: input.packages },
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 });
    broadcast('campaigns');
    return updated;
  } catch (error) {
    if (error instanceof Error && error.message === 'CAMPAIGN_CHANGED') return reply.code(409).send({ error: 'La rifa cambió. Actualizá el panel antes de editarla.' });
    if (error instanceof Error && error.message === 'INVALID_PRIZES') return reply.code(400).send({ error: 'Indicá el premio de cada posición.' });
    if (error instanceof Error && error.message === 'INVALID_INVERTED') return reply.code(400).send({ error: 'Activá los invertidos antes de darles premio.' });
    if (error instanceof Error && error.message === 'INVALID_PACKAGES') return reply.code(400).send({ error: 'Revisá las cantidades y precios de las tarjetas.' });
    if (error instanceof Error && error.message === 'PER_STICKER_LOCKED') return reply.code(400).send({ error: 'Solo una rifa abierta con boletos puede cambiar los números por boleto.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return reply.code(409).send({ error: 'Ese identificador URL ya existe.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return reply.code(409).send({ error: 'La rifa cambió. Intentá de nuevo.' });
    throw error;
  }
});

// Only explicitly marked diagnostic campaigns can be retired this way.
app.post<{ Params: { id: string } }>('/api/admin/campaigns/:id/finish-test', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({error:'Acceso no autorizado'});
  const result = await db.$transaction(async tx => {
    const campaign = await tx.campaign.findUnique({where:{id:request.params.id},select:{isTest:true}});
    if (!campaign?.isTest) return false;
    await tx.campaign.update({where:{id:request.params.id},data:{status:'PAUSED'}});
    await tx.reservation.updateMany({where:{campaignId:request.params.id},data:{status:'CANCELLED',reviewNote:'Prueba técnica finalizada. Sin compra ni pago real.'}});
    await tx.entryNumber.updateMany({where:{campaignId:request.params.id},data:{status:'AVAILABLE',reservationId:null,holdKey:null,holdExpiresAt:null}});
    await tx.numberProposal.deleteMany({where:{campaignId:request.params.id}});
    return true;
  }, {isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  if (!result) return reply.code(409).send({error:'Solo se puede finalizar una rifa de prueba.'});
  broadcast('campaigns');
  return {ok:true};
});

app.post<{ Params: { id: string } }>('/api/admin/campaigns/:id/publish', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const campaign = await db.campaign.findUnique({ where: { id: request.params.id } });
  if (!campaign) return reply.code(404).send({ error: 'Rifa no encontrada' });
  if (campaign.status !== 'DRAFT') return reply.code(409).send({ error: 'Solo se publican rifas en borrador' });
  const published = await db.campaign.update({ where: { id: campaign.id }, data: { status: 'LIVE' } });
  broadcast('campaigns');
  return published;
});

app.get('/api/winners', async () => {
  return publicCache.get('winners', async () => {
  const campaigns = await db.campaign.findMany({
    where: { isTest: false, winners: { some: {} } },
    select: { id: true, title: true, prize: true, prizeCount: true, prizes: true, prizeSources: true, drawResults: true, drawReference: true, numberWidth: true,
      winners: { select: { position: true, numberValue: true, publishedAt: true, reservationId: true } } },
  });
  return campaigns.flatMap(({ winners, prizes, prizeSources, ...campaign }) => winners.map(({ reservationId, ...winner }) => ({
    ...winner, prize: prizes[winner.position - 1], inverseOf: prizeSources[winner.position - 1] || 0, awarded: Boolean(reservationId),
    campaign: { ...campaign, prizes: prizes.slice(0, 3), prizeSources: prizeSources.slice(0, 3), secondPrize: prizes[1] ?? null, thirdPrize: prizes[2] ?? null },
  }))).sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  });
});

app.get<{ Params: { id: string } }>('/api/admin/campaigns/:id/sales.xlsx', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const dates = purchaseDates.safeParse(request.query);
  if (!dates.success) return reply.code(400).send({ error: 'Revisá las fechas de compra: usá fechas válidas y un rango en orden.' });
  const dateWhere = purchaseDateWhere(dates.data);
  const campaign = await db.campaign.findUnique({ where: { id: request.params.id }, select: { title: true } });
  if (!campaign) return reply.code(404).send({ error: 'Rifa no encontrada' });
  const rows = await db.reservation.findMany({ where: { campaignId: request.params.id, status: 'CONFIRMED', ...dateWhere }, select: { orderNumber: true, buyerName: true, createdAt: true, totalCrc: true, paymentMethod: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const buffer = await salesWorkbook(campaign.title, rows);
  return reply.header('Cache-Control', 'private, no-store').header('Content-Disposition', 'attachment; filename="ventas-rifa.xlsx"').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(buffer);
});

app.get<{ Params: { id: string }; Querystring: { page?: string; search?: string; status?: string } }>('/api/admin/campaigns/:id/overview', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const dates = purchaseDates.safeParse(request.query);
  if (!dates.success) return reply.code(400).send({ error: 'Revisá las fechas de compra: usá fechas válidas y un rango en orden.' });
  const dateWhere = purchaseDateWhere(dates.data);
  await expireReservations();
  const campaign = await db.campaign.findUnique({ where: { id: request.params.id }, select: { id: true, slug:true,status:true,numbersPerSticker:true,priceCrc:true,packages:packageSelect, title: true, numberCount: true, numberWidth: true, prizeCount: true, prizes: true, prizeSources: true, drawResults: true, drawReference: true, prize: true, secondPrize: true, thirdPrize: true, invertedPrizeEnabled: true, winners: { select: { position: true, numberValue: true, reservationId: true }, orderBy: { position: 'asc' } } } });
  if (!campaign) return reply.code(404).send({ error: 'Rifa no encontrada' });
  const page = Math.max(1, Math.min(1000, Number(request.query.page) || 1));
  const search = request.query.search?.trim() || '';
  if (search.length > 100) return reply.code(400).send({ error: 'La búsqueda es demasiado larga.' });
  const status = ['AVAILABLE', 'RESERVED', 'SOLD'].includes(request.query.status || '') ? request.query.status as 'AVAILABLE' | 'RESERVED' | 'SOLD' : undefined;
  const where = { campaignId: campaign.id, ...(ticketSearchWhere(search, campaign.numberWidth) || {}), ...(status ? { status } : {}), ...(dateWhere.createdAt ? { reservation: { is: dateWhere } } : {}) };
  const [counts, total, numbers, sales] = await Promise.all([
    db.entryNumber.groupBy({ by: ['status'], where: { campaignId: campaign.id, ...(dateWhere.createdAt ? { reservation: { is: dateWhere } } : {}) }, _count: { _all: true } }),
    db.entryNumber.count({ where }),
    db.entryNumber.findMany({ where, orderBy: { value: 'asc' }, skip: (page - 1) * 100, take: 100,
      select: { value: true, status: true, reservation: { select: { id: true, buyerName: true, includesInverted: true, baseValues: true } } } }),
    raffleSales(db, campaign.id, dateWhere),
  ]);
  const inverseValue = inversePrizeNumber(campaign.prizeSources, campaign.winners.length + 1, campaign.numberWidth, campaign.winners);
  const inverseTicket = inverseValue === null ? null : await db.entryNumber.findUnique({ where: { campaignId_value: { campaignId: campaign.id, value: inverseValue } }, select: { status: true, reservation: { select: { buyerName: true } } } });
  const nextInverse = inverseValue === null ? null : { value: inverseValue, buyerName: inverseTicket?.status === 'SOLD' ? inverseTicket.reservation?.buyerName : null, sold: inverseTicket?.status === 'SOLD' };
  return { campaign, sales, nextInverse, counts: Object.fromEntries(counts.map(item => [item.status, item._count._all])), page, pageCount: Math.ceil(total / 100), numbers: numbers.map(item => ({ value: item.value, status: item.status, reservation: item.reservation ? { id: item.reservation.id, buyerName: item.reservation.buyerName } : null, prizeEligible: nextInverse === null && (campaign.prizeSources[campaign.winners.length] || 0) === 0 })) };
});

app.get<{ Params: { id: string }; Querystring: { page?: string } }>('/api/admin/campaigns/:id/history', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const dates = purchaseDates.safeParse(request.query);
  if (!dates.success) return reply.code(400).send({ error: 'Revisá las fechas de compra: usá fechas válidas y un rango en orden.' });
  const dateWhere = purchaseDateWhere(dates.data);
  await expireReservations();
  const page = Math.max(1, Math.min(1000, Number(request.query.page) || 1));
  const campaign = await db.campaign.findUnique({ where: { id: request.params.id }, select: { id: true, numberWidth: true } });
  if (!campaign) return reply.code(404).send({ error: 'Rifa no encontrada' });
  const [total, reservations] = await Promise.all([
    db.reservation.count({ where: { campaignId: campaign.id, ...dateWhere } }),
    db.reservation.findMany({ where: { campaignId: campaign.id, ...dateWhere }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * 30, take: 30,
      select: { id: true, buyerName: true, selectedValues: true, status: true, createdAt: true, expiresAt: true, confirmedAt: true, totalCrc: true } }),
  ]);
  return { page, pageCount: Math.ceil(total / 30), reservations };
});

app.get<{ Params: { id: string }; Querystring: { page?: string } }>('/api/admin/participants/by-reservation/:id', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  await expireReservations();
  const source = await db.reservation.findUnique({ where: { id: request.params.id }, select: {
    id: true, campaignId: true, buyerName: true, buyerEmail: true, buyerPhone: true, selectedValues: true,
    status: true, createdAt: true, expiresAt: true, totalCrc: true,
    campaign: { select: { title: true, numberWidth: true } },
  } });
  if (!source) return reply.code(404).send({ error: 'Participante no encontrado.' });
  const page = Math.max(1, Math.min(1000, Number(request.query.page) || 1));
  const where = { buyerEmail: { equals: source.buyerEmail, mode: 'insensitive' as const } };
  const [total, reservations] = await Promise.all([
    db.reservation.count({ where }),
    db.reservation.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * 30, take: 30,
      select: { id: true, buyerName: true, selectedValues: true, status: true, createdAt: true, totalCrc: true,
        campaign: { select: { title: true, numberWidth: true } } } }),
  ]);
  return { participant: { name: source.buyerName, email: source.buyerEmail, phone: source.buyerPhone }, source,
    page, pageCount: Math.ceil(total / 30), total, reservations };
});


// Explicit, admin-only diagnostics: no campaign, payment, or ticket is created or changed.
app.post('/api/admin/email-tests', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  if (!emailConfigured()) return reply.code(503).send({ error: 'Resend no está configurado.' });
  const parsed = z.object({ email: z.string().email().max(200), requestId: z.string().uuid(), group: z.enum(['payment', 'reservation', 'cash']).default('payment') }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Correo o identificador inválido.' });
  const { email, requestId } = parsed.data;
  const kinds = parsed.data.group === 'cash' ? ['CONFIRMED'] as const : parsed.data.group === 'reservation' ? ['RESERVED', 'PENDING_REVIEW'] as const : ['CONFIRMED', 'REJECTED'] as const;
  const ids = kinds.map(kind => 'email-test-' + requestId + '-' + kind);
  try {
    await db.$transaction(async tx => {
      if (await tx.emailNotification.count({ where: { id: { in: ids } } }) === ids.length) return;
      const recent = await tx.emailNotification.count({ where: { kind: { startsWith: 'TEST_' }, createdAt: { gte: new Date(Date.now() - 60 * 60_000) } } });
      if (recent >= 10) throw new Error('TEST_LIMIT');
      for (const [index, kind] of kinds.entries()) {
        const content = paymentEmail({ paymentMethod:parsed.data.group==='cash'?'CASH':'SINPE', orderNumber: 0, buyerName: 'Prueba de correo', lookupToken: '', selectedValues: [12, 34, 56], totalCrc: 4000, reviewNote: 'Rechazo de prueba solicitado para comprobar la notificación; no se realizó ningún cobro.', campaign: { title: 'Prueba técnica de notificaciones', numberWidth: 4 } }, kind, process.env.PUBLIC_APP_URL || 'https://vnovatcg.com', true);
        await tx.emailNotification.create({ data: { id: ids[index], kind: 'TEST_' + kind, recipient: email, ...content } });
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Error && error.message === 'TEST_LIMIT') return reply.code(429).send({ error: 'Límite de pruebas alcanzado. Esperá una hora.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code)) return reply.code(409).send({ error: 'Reintentá con el mismo identificador.' });
    throw error;
  }
  emailWorker.kick();
  return reply.code(202).send({ requestId });
});

app.get<{ Params: { id: string } }>('/api/admin/email-tests/:id', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  if (!z.string().uuid().safeParse(request.params.id).success) return reply.code(400).send({ error: 'Identificador inválido.' });
  return db.emailNotification.findMany({ where: { id: { in: ['CONFIRMED', 'REJECTED', 'RESERVED', 'PENDING_REVIEW'].map(kind => 'email-test-' + request.params.id + '-' + kind) }, kind: { startsWith: 'TEST_' } }, select: { kind: true, status: true, attempts: true, sentAt: true, lastError: true } });
});

app.post<{ Params: { id: string } }>('/api/admin/reservations/:id/confirm', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  await expireReservations();
  try {
    const confirmed = await db.$transaction(async tx => {
      const reservation = await tx.reservation.findUnique({ where: { id: request.params.id }, select: { selectedValues: true, _count: { select: { proofs: true } } } });
      if (!reservation || reservation._count.proofs === 0) throw new Error('RESERVATION_NOT_ACTIVE');
      const changed = await tx.reservation.updateMany({ where: { id: request.params.id, status: 'PENDING_REVIEW' }, data: { status: 'CONFIRMED', confirmedAt: new Date() } });
      if (changed.count !== 1) throw new Error('RESERVATION_NOT_ACTIVE');
      const sold = await tx.entryNumber.updateMany({ where: { reservationId: request.params.id, status: 'RESERVED' }, data: { status: 'SOLD' } });
      if (sold.count !== reservation.selectedValues.length) throw new Error('RESERVATION_NOT_ACTIVE');
      await enqueuePaymentEmail(tx, request.params.id, 'CONFIRMED');
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    broadcast('reservations');
    emailWorker.kick();
    void sendMetaPurchase(db, request.params.id, message => app.log.warn(message)).catch(() => app.log.warn('Meta CAPI Purchase failed'));
    return { confirmed };
  } catch (error) {
    if (error instanceof Error && error.message === 'RESERVATION_NOT_ACTIVE') return reply.code(409).send({ error: 'La reserva debe tener un comprobante pendiente de revisión.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return reply.code(409).send({ error: 'La reserva cambió mientras se confirmaba. Intentá de nuevo.' });
    throw error;
  }
});

app.post<{ Params: { id: string } }>('/api/admin/reservations/:id/cancel', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({error:'Acceso no autorizado'});
  const parsed = z.object({reason:z.string().trim().min(3).max(500)}).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({error:'Indicá el motivo de la cancelación.'});
  await expireReservations();
  try {
    await db.$transaction(async tx => {
      const changed = await tx.reservation.updateMany({where:{id:request.params.id,status:'ACTIVE',expiresAt:{gt:new Date()},proofs:{none:{}}},data:{status:'CANCELLED',reviewNote:parsed.data.reason}});
      if (changed.count !== 1) throw new Error('RESERVATION_CHANGED');
      await tx.entryNumber.updateMany({where:{reservationId:request.params.id,status:'RESERVED'},data:{status:'AVAILABLE',reservationId:null}});
      await enqueuePaymentEmail(tx,request.params.id,'CANCELLED');
    }, {isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    broadcast('reservations'); emailWorker.kick(); return {ok:true};
  } catch (error) {
    if ((error instanceof Error && error.message === 'RESERVATION_CHANGED') || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')) return reply.code(409).send({error:'La reserva cambió o venció. Actualizá antes de continuar.'});
    throw error;
  }
});

app.post<{ Params: { id: string } }>('/api/admin/reservations/:id/reject', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const parsed = z.object({ reason: z.string().trim().min(3).max(500) }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Indicá el motivo del rechazo.' });
  try {
    await db.$transaction(async tx => {
      const changed = await tx.reservation.updateMany({ where: { id: request.params.id, status: 'PENDING_REVIEW' }, data: { status: 'CANCELLED', reviewNote: parsed.data.reason } });
      if (changed.count !== 1) throw new Error('RESERVATION_NOT_PENDING');
      await tx.entryNumber.updateMany({ where: { reservationId: request.params.id, status: 'RESERVED' }, data: { status: 'AVAILABLE', reservationId: null } });
      await enqueuePaymentEmail(tx, request.params.id, 'REJECTED');
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    broadcast('reservations');
    emailWorker.kick();
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.message === 'RESERVATION_NOT_PENDING') return reply.code(409).send({ error: 'Esta reserva ya fue revisada.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') return reply.code(409).send({ error: 'La reserva cambió. Intentá de nuevo.' });
    throw error;
  }
});

app.post<{ Params: { id: string } }>('/api/admin/campaigns/:id/draw-preview', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const parsed = z.object({position:z.number().int().positive(),drawResults:z.array(z.string().regex(/^\d{2}$/)).min(1).max(4),drawReference:z.string().trim().min(3).max(120)}).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({error:'Revisá los resultados oficiales.'});
  const campaign = await db.campaign.findUnique({where:{id:request.params.id},include:{winners:{select:{position:true}}}});
  if (!campaign || campaign.status !== 'LIVE' || parsed.data.position !== campaign.winners.length+1) return reply.code(409).send({error:'La posición no está disponible.'});
  const source = campaign.prizeSources[parsed.data.position-1] || 0;
  try {
    const value=composeLotteryNumber(campaign.numberWidth,-source,parsed.data.drawResults);
    if (campaign.drawResults.length && (JSON.stringify(campaign.drawResults)!==JSON.stringify(parsed.data.drawResults) || campaign.drawReference!==parsed.data.drawReference)) throw Error('INVALID_DRAW');
    const number=await db.entryNumber.findUnique({where:{campaignId_value:{campaignId:campaign.id,value}},select:{status:true,reservation:{select:{buyerName:true}}}});
    return {value,sold:number?.status==='SOLD',buyerName:number?.status==='SOLD'?number.reservation?.buyerName:null};
  } catch { return reply.code(400).send({error:'La composición o los resultados no son válidos.'}); }
});

app.post<{ Params: { id: string } }>('/api/admin/campaigns/:id/winner', async (request, reply) => {
  if (!adminAuthorized(request.headers.authorization)) return reply.code(401).send({ error: 'Acceso no autorizado' });
  const parsed = z.object({ numberValue: z.number().int().nonnegative().optional(), position: z.number().int().min(1).max(10_000), expectedSold: z.boolean().optional(), drawResults: z.array(z.string().regex(/^\d{2}$/)).min(1).max(4).optional(), drawReference: z.string().trim().min(3).max(120).optional() }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: 'Número inválido.' });
  try {
    const winner = await db.$transaction(async tx => {
      const campaign = await tx.campaign.findUnique({ where: { id: request.params.id }, select: { status: true, prizeCount: true, numberWidth: true, prizeSources: true, drawResults: true, drawReference: true, winners: { select: { position: true, numberValue: true, reservationId: true } } } });
      if (!campaign || campaign.status !== 'LIVE' || parsed.data.position !== campaign.winners.length + 1 || parsed.data.position > campaign.prizeCount) throw new Error('WINNER_NOT_ALLOWED');
      const inverseValue = inversePrizeNumber(campaign.prizeSources, parsed.data.position, campaign.numberWidth, campaign.winners);
      const source = campaign.prizeSources[parsed.data.position - 1] || 0;
      const calculated = source < 0 ? composeLotteryNumber(campaign.numberWidth, -source, campaign.drawResults.length ? campaign.drawResults : parsed.data.drawResults || []) : inverseValue;
      if (source < 0) {
        const needed = Math.max(...campaign.prizeSources.filter(n => n < 0).map(n => -n - 1 + Math.ceil(campaign.numberWidth / 2)));
        if (!parsed.data.drawReference || !parsed.data.drawResults || parsed.data.drawResults.length < needed) throw Error('INVALID_DRAW');
        if (campaign.drawResults.length && (JSON.stringify(campaign.drawResults) !== JSON.stringify(parsed.data.drawResults) || campaign.drawReference !== parsed.data.drawReference)) throw Error('INVALID_DRAW');
        if (!campaign.drawResults.length) await tx.campaign.update({where:{id:request.params.id},data:{drawResults:parsed.data.drawResults,drawReference:parsed.data.drawReference}});
      }
      const value = calculated ?? parsed.data.numberValue;
      if (value === undefined || (calculated !== null && parsed.data.numberValue !== undefined && parsed.data.numberValue !== calculated)) throw new Error('INVERSE_MISMATCH');
      if (source === 0 && campaign.winners.some(item => campaign.prizeSources[item.position - 1] <= 0 && item.numberValue === value)) throw new Error('WINNER_NOT_ALLOWED');
      const number = await tx.entryNumber.findUnique({ where: { campaignId_value: { campaignId: request.params.id, value } }, select: { status: true, reservationId: true } });
      if (calculated !== null && parsed.data.expectedSold !== undefined && parsed.data.expectedSold !== (number?.status === 'SOLD')) throw new Error('INVERSE_CHANGED');
      if (calculated === null && (number?.status !== 'SOLD' || !number.reservationId)) throw new Error('NUMBER_NOT_SOLD');
      const winner = await tx.winner.create({ data: { campaignId: request.params.id, reservationId: number?.status === 'SOLD' ? number.reservationId : null, numberValue: value, position: parsed.data.position } });
      if (parsed.data.position === campaign.prizeCount) await tx.campaign.update({ where: { id: request.params.id }, data: { status: 'CLOSED' } });
      return winner;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    broadcast('winners');
    return reply.code(201).send(winner);
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_DRAW') return reply.code(400).send({ error: 'Revisá los resultados y el sorteo. Una vez publicado, no se pueden cambiar.' });
    if (error instanceof Error && error.message === 'WINNER_NOT_ALLOWED') return reply.code(409).send({ error: 'La posición no está disponible o este número ya ganó.' });
    if (error instanceof Error && error.message === 'NUMBER_NOT_SOLD') return reply.code(409).send({ error: 'Solo puede ganar un boleto vendido y confirmado.' });
    if (error instanceof Error && error.message === 'INVERSE_CHANGED') return reply.code(409).send({ error: 'El estado del boleto cambió. Actualizá el resultado antes de publicarlo.' });
    if (error instanceof Error && ['INVERSE_MISMATCH', 'DIRECT_RESULT_REQUIRED'].includes(error.message)) return reply.code(409).send({ error: 'El inverso debe corresponder al resultado directo publicado.' });
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) return reply.code(409).send({ error: 'El resultado cambió. Actualizá la rifa.' });
    throw error;
  }
});

const timer = setInterval(() => expireReservations().catch(error => app.log.error(error)), 60_000);
timer.unref();
const proposalCleanup = setInterval(() => {
  for (const [key, value] of failedLogins) if (value.resetAt <= Date.now()) failedLogins.delete(key);
  void db.numberProposal.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 24 * 60 * 60_000) } } }).catch(error => app.log.error(error));
}, 60 * 60_000);
proposalCleanup.unref();
app.addHook('onClose', async () => { clearInterval(timer); clearInterval(proposalCleanup); await emailWorker.close(); await db.$disconnect(); });
app.addHook('preClose', async () => { for (const close of closeStreams) close(); });
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => {
  if (stopping) return;
  stopping = true;
  void app.close().catch(error => { app.log.error(error); process.exitCode = 1; });
});

const port = Number(process.env.PORT || 4100);
await app.listen({ host: process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1', port });

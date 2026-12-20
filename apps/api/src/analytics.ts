import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { purchaseDates, purchaseDateWhere } from './purchaseDates.js';

export const context = z.object({
  visitor:z.string().uuid().optional(), session:z.string().uuid(), device:z.enum(['Móvil','Tableta','Escritorio']),
  source:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
}).strict();
export const visit = context.extend({
  campaignId:z.string().max(80), step:z.enum(['ComingSoon','Landing','NumberSelectionStarted','ViewContent','PackageSelected','NumbersSelected',
    'CheckoutOpened','HoldExpired','ReservationSubmitted','ReservationFailed','ProofSelected',
    'ProofUploadFailed','NumberSelectionFailed','CheckoutClosed','FormStarted'])
}).refine(v=>Boolean(v.campaignId) === (v.step!=='Landing' && v.step!=='ComingSoon'));

export async function record(db:PrismaClient,v:z.infer<typeof visit>){
  await db.$executeRaw`
    INSERT INTO "Visit" (visitor,"session","campaignId",device,source,steps)
    SELECT ${v.visitor ?? v.session},${v.session},${v.campaignId},${v.device},${v.source},ARRAY[${v.step}]::text[]
    WHERE ${v.campaignId}='' OR EXISTS (
      SELECT 1 FROM "Campaign" WHERE id=${v.campaignId} AND NOT "isTest" AND status='LIVE')
    ON CONFLICT ("session","campaignId") DO UPDATE SET steps="Visit".steps || excluded.steps
    WHERE NOT ("Visit".steps @> excluded.steps)`;
}

export const filters = purchaseDates.and(z.object({campaignId:z.string().max(80).optional()}));
export async function report(db:PrismaClient,input:z.infer<typeof filters>){
  const {createdAt}=purchaseDateWhere(input);
  const id=input.campaignId || undefined;
  const from=createdAt?.gte ?? new Date(0);
  const to=createdAt?.lt ?? new Date();
  const [segments,orders] = await db.$transaction([
    db.$queryRaw`
      WITH sessions AS (
        SELECT MIN(v.visitor) visitor,v.session,v.device,v.source,
          bool_or('ComingSoon'=ANY(v.steps)) coming,
          bool_or('Landing'=ANY(v.steps) OR v."campaignId"<>'') opened,
          bool_or('NumberSelectionStarted'=ANY(v.steps)) selecting,
          bool_or('ViewContent'=ANY(v.steps)) viewed,
          bool_or('PackageSelected'=ANY(v.steps)) package,
          bool_or('NumbersSelected'=ANY(v.steps)) assigned,
          bool_or('FormStarted'=ANY(v.steps)) started,
          bool_or('CheckoutOpened'=ANY(v.steps)) checkout,
          bool_or('ReservationSubmitted'=ANY(v.steps)) submitted,
          bool_or('HoldExpired'=ANY(v.steps)) expired,
          bool_or('ReservationFailed'=ANY(v.steps)) failed,
          bool_or('NumberSelectionFailed'=ANY(v.steps)) unavailable,
          bool_or('ProofUploadFailed'=ANY(v.steps)) uploaderror,
          bool_or('CheckoutClosed'=ANY(v.steps)) closed,
          bool_or('ProofSelected'=ANY(v.steps)) selectedproof,
          bool_or(r.id IS NOT NULL) reserved,
          bool_or(r."proofSubmittedAt" IS NOT NULL OR EXISTS(SELECT 1 FROM "PaymentProof" p WHERE p."reservationId"=r.id)) proof,
          bool_or(r.status='CONFIRMED') paid
        FROM "Visit" v LEFT JOIN "Reservation" r ON r.journey=v.session AND r."campaignId"=v."campaignId" AND r."paymentMethod"='SINPE'
        WHERE v."createdAt">=${from} AND v."createdAt"<${to}
        ${id ? Prisma.sql`AND v."campaignId"=${id}` : Prisma.empty}
        GROUP BY v.session,v.device,v.source
      )
      SELECT device,source,count(DISTINCT visitor)::int visitors,count(*)::int visits,
      count(*) FILTER(WHERE coming AND NOT opened)::int "closedOnly",
      count(*) FILTER(WHERE opened)::int eligible,
      count(*) FILTER(WHERE selecting)::int selecting,count(*) FILTER(WHERE viewed)::int viewed,count(*) FILTER(WHERE package)::int package,
      count(*) FILTER(WHERE assigned)::int assigned,count(*) FILTER(WHERE checkout)::int checkout,
      count(*) FILTER(WHERE started)::int started,count(*) FILTER(WHERE submitted)::int submitted,count(*) FILTER(WHERE reserved)::int reserved,
      count(*) FILTER(WHERE selectedproof)::int selectedproof,count(*) FILTER(WHERE proof)::int proof,count(*) FILTER(WHERE paid)::int paid,
      count(*) FILTER(WHERE viewed AND NOT (package OR assigned OR checkout OR started OR submitted OR reserved))::int undecided,
      count(*) FILTER(WHERE package AND NOT (assigned OR checkout OR started OR submitted OR reserved))::int noassignment,
      count(*) FILTER(WHERE checkout AND NOT (started OR submitted OR reserved))::int untouched,
      count(*) FILTER(WHERE started AND NOT reserved)::int unfinished,
      count(*) FILTER(WHERE reserved AND NOT proof AND NOT paid)::int missingproof,
      count(*) FILTER(WHERE proof AND NOT paid)::int awaiting,
      count(*) FILTER(WHERE checkout AND NOT reserved)::int abandoned,
      count(*) FILTER(WHERE assigned AND NOT (checkout OR started OR submitted OR reserved))::int stalled,
      count(*) FILTER(WHERE expired)::int expired,count(*) FILTER(WHERE failed)::int failed,
      count(*) FILTER(WHERE unavailable)::int unavailable,count(*) FILTER(WHERE uploaderror)::int uploaderror,
      count(*) FILTER(WHERE closed)::int closed
      FROM sessions GROUP BY GROUPING SETS ((),(device),(source)) ORDER BY visits DESC`,
    db.reservation.groupBy({by:['status'],orderBy:{status:'asc'},where:{campaignId:id,campaign:{isTest:false},paymentMethod:'SINPE',createdAt},_count:true,_sum:{totalCrc:true}})
  ]);
  return {segments,orders};
}

import Confirmation from './Confirmation';
import AdminSale, {type SaleCampaign} from './AdminSale';
import LotteryDrawPanel from './LotteryDrawPanel';
import { useCallback, useEffect, useRef, useState } from 'react';
import AdminParticipantDetail from './AdminParticipantDetail';

type NumberRow = {
  value: number;
  status: 'AVAILABLE' | 'RESERVED' | 'SOLD';
  prizeEligible: boolean;
  reservation: null | { id: string; buyerName: string };
};
type Overview = {
  campaign: SaleCampaign & { drawResults: string[]; drawReference: string; title: string; numberWidth: number; numberCount: number; prizeCount: number; prizes: string[]; prizeSources: number[]; prize: string; secondPrize: string | null; thirdPrize: string | null; winners: { position: number; numberValue: number; reservationId: string | null }[] };
  nextInverse: null | { value: number; buyerName: string | null; sold: boolean };
  sales: { cashCrc: number; sinpeCrc: number; totalCrc: number; cashOrders: number; sinpeOrders: number };
  counts: Record<string, number>;
  page: number;
  pageCount: number;
  numbers: NumberRow[];
};
type History = {
  page: number;
  pageCount: number;
  reservations: { id: string; buyerName: string; selectedValues: number[]; status: string; createdAt: string; expiresAt: string; confirmedAt: string | null; totalCrc: number }[];
};

async function adminRequest<T>(url: string, token: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'No se pudo completar la acción.');
  return result as T;
}

const numberLabel = (value: number, width: number) => String(value).padStart(width, '0');
const currency = (value: number) => new Intl.NumberFormat('es-CR', { style: 'currency', currency: 'CRC', maximumFractionDigits: 0 }).format(value);
const statusOptions = [
  { value: '', label: 'Todos' },
  { value: 'AVAILABLE', label: 'Disponibles' },
  { value: 'RESERVED', label: 'Apartados' },
  { value: 'SOLD', label: 'Vendidos' },
];

export default function AdminRaffleDetail({ id, token, onBack, onChange, onReview }: { id: string; token: string; onBack: () => void; onChange: () => void; onReview: (id: string) => void }) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [page, setPage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [status, setStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [datePreset, setDatePreset] = useState('all');
  function chooseDatePreset(value: string) {
    setDatePreset(value);
    if (value === 'custom') return;
    const today = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const day = (offset: number) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset)).toISOString().slice(0, 10);
    const offset = value === 'yesterday' ? 1 : value === 'before' ? 2 : 0;
    setDateFrom(value === 'all' ? '' : day(value === 'week' ? 6 : offset));
    setDateTo(value === 'all' ? '' : day(offset));
    setPage(1); setHistoryPage(1);
  }
  const invalidDates = Boolean(dateFrom && dateTo && dateFrom > dateTo);
  const dateQuery = new URLSearchParams({ ...(dateFrom ? { dateFrom } : {}), ...(dateTo ? { dateTo } : {}) }).toString();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedWinner, setSelectedWinner] = useState<NumberRow | null>(null);
  const [winnerError, setWinnerError] = useState('');
  const [statusOpen, setStatusOpen] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const winnerCancelRef = useRef<HTMLButtonElement>(null);
  const requestSequence = useRef(0);
  const [selectedTicket, setSelectedTicket] = useState<NumberRow | null>(null);
  const [participantReservationId, setParticipantReservationId] = useState<string | null>(null);
  const [saleOpen,setSaleOpen]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timeout);
  }, [search]);

  const reload = useCallback(async () => {
    const sequence = ++requestSequence.current;
    if (invalidDates) return;
    const query = new URLSearchParams(dateQuery);
    query.set('page', String(page));
    if (status) query.set('status', status);
    if (debouncedSearch) query.set('search', debouncedSearch);
    try {
      const [inventory, audit] = await Promise.all([
        adminRequest<Overview>(`/api/admin/campaigns/${id}/overview?${query}`, token),
        adminRequest<History>(`/api/admin/campaigns/${id}/history?page=${historyPage}&${dateQuery}`, token),
      ]);
      if (sequence === requestSequence.current) { setOverview(inventory); setHistory(audit); setError(''); }
    } catch (cause) { if (sequence === requestSequence.current) setError((cause as Error).message); }
  }, [id, token, page, historyPage, status, debouncedSearch, dateQuery, invalidDates]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void reload(); };
    window.addEventListener('cifraya:update', refresh);
    return () => { window.removeEventListener('cifraya:update', refresh); };
  }, [reload]);
  useEffect(() => {
    if (!statusOpen) return;
    const closeOutside = (event: PointerEvent) => { if (!statusRef.current?.contains(event.target as Node)) setStatusOpen(false); };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setStatusOpen(false); };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', closeEscape); };
  }, [statusOpen]);
  useEffect(() => {
    if (!selectedWinner) return;
    winnerCancelRef.current?.focus();
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) setSelectedWinner(null); };
    document.addEventListener('keydown', closeEscape);
    return () => document.removeEventListener('keydown', closeEscape);
  }, [selectedWinner, busy]);

  async function downloadSales() {
    setExporting(true); setExportError('');
    try {
      const response = await fetch('/api/admin/campaigns/' + id + '/sales.xlsx?' + dateQuery, { headers: { Authorization: 'Bearer ' + token } });
      if (!response.ok) throw new Error(response.status === 401 ? 'Tu sesión venció. Volvé a ingresar para descargar.' : 'No se pudo descargar el resumen. Intentá de nuevo.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = 'ventas-' + (overview?.campaign.slug || id) + '.xlsx';
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) { setExportError((cause as Error).message); }
    finally { setExporting(false); }
  }

  async function publishWinner() {
    if (!selectedWinner) return;
    setBusy(true);
    try {
      await adminRequest(`/api/admin/campaigns/${id}/winner`, token, { method: 'POST', body: JSON.stringify({ numberValue: selectedWinner.value, position: (overview?.campaign.winners.length || 0) + 1, expectedSold: overview?.nextInverse?.sold }) });
      setSelectedWinner(null); await reload(); onChange();
    } catch (cause) { setWinnerError((cause as Error).message); }
    finally { setBusy(false); }
  }

  return <section className="admin-raffle-detail">
    <button className="admin-back" type="button" onClick={onBack}>← Todas las rifas</button>
    <div className="admin-detail-heading"><div><span className="eyebrow">INVENTARIO Y RESULTADO</span><h2>{overview?.campaign.title || 'Cargando rifa...'}</h2></div><button type="button" onClick={() => void reload()} disabled={busy}>Actualizar</button></div>
    {overview?.campaign.status==='LIVE' && <button type="button" className="admin-sale-launch" onClick={()=>setSaleOpen(true)}>+ Registrar venta</button>}
    {saleOpen && overview && <AdminSale campaign={overview.campaign} token={token} onClose={()=>{setSaleOpen(false);void reload();onChange();}} onReview={reservationId=>{setSaleOpen(false);void reload();onChange();onReview(reservationId);}}/>}
    <fieldset className="admin-purchase-dates"><legend>Fecha de compra</legend>
      <div className="admin-date-presets" role="group" aria-label="Período de compra">
        {[['all', 'Todas'], ['today', 'Hoy'], ['yesterday', 'Ayer'], ['before', 'Anteayer'], ['week', 'Últimos 7 días'], ['custom', 'Elegir fechas']].map(([value, label]) => <button key={value} type="button" aria-pressed={datePreset === value} onClick={() => chooseDatePreset(value)}>{label}</button>)}
      </div>
      {datePreset === 'custom' && <div className="admin-date-custom">
      <label>Desde<input type="date" value={dateFrom} max={dateTo || undefined} onChange={event => { setDateFrom(event.target.value); setPage(1); setHistoryPage(1); }}/></label>
      <label>Hasta<input type="date" value={dateTo} min={dateFrom || undefined} onChange={event => { setDateTo(event.target.value); setPage(1); setHistoryPage(1); }}/></label>
      </div>}
      <p>{dateFrom && dateTo ? `${dateFrom} → ${dateTo}. ` : ''}Horario de Costa Rica. Aplica a boletos, historial, ventas y Excel.</p>
    </fieldset>
    {invalidDates && <Confirmation variant="error" message="La fecha Desde no puede ser posterior a Hasta."/>}
    {error && <Confirmation variant="error" message={error}/>}
    {overview && <>
      <section className="admin-sales-summary" aria-label="Resumen de ventas">
        <h3>Ventas confirmadas</h3>
        <button type="button" disabled={exporting || invalidDates} onClick={() => void downloadSales()}>{exporting ? 'Preparando Excel...' : 'Descargar Excel'}</button>
        {exportError && <Confirmation variant="error" message={exportError}/>}
        <p>Solo pagos aprobados. No incluye apartados, pagos en revisión ni pedidos cancelados o vencidos.</p>
        <div className="admin-sales-grid">
          <div><span>Efectivo</span><strong>{currency(overview.sales.cashCrc)}</strong><small>{overview.sales.cashOrders} pedidos</small></div>
          <div><span>SINPE</span><strong>{currency(overview.sales.sinpeCrc)}</strong><small>{overview.sales.sinpeOrders} pedidos</small></div>
          <div className="admin-sales-total"><span>Total cobrado</span><strong>{currency(overview.sales.totalCrc)}</strong><small>{dateQuery ? 'En el período seleccionado' : 'En esta rifa'}</small></div>
        </div>
      </section>
      <div className="admin-detail-stats"><div><strong>{overview.counts.AVAILABLE || 0}</strong><span>Disponibles</span></div><div><strong>{overview.counts.RESERVED || 0}</strong><span>Apartados</span></div><div><strong>{overview.counts.SOLD || 0}</strong><span>Vendidos</span></div></div>
      {(overview.campaign.prizeSources[overview.campaign.winners.length] || 0) < 0 && <LotteryDrawPanel key={overview.campaign.winners.length} id={id} token={token} position={overview.campaign.winners.length + 1} width={overview.campaign.numberWidth} start={-overview.campaign.prizeSources[overview.campaign.winners.length]} requiredCount={Math.max(...overview.campaign.prizeSources.filter(n => n < 0).map(n => -n - 1 + Math.ceil(overview.campaign.numberWidth / 2)))} savedResults={overview.campaign.drawResults} savedReference={overview.campaign.drawReference} onSaved={() => { void reload(); onChange(); }}/>}
      <div className="admin-winner-banner">{Array.from({ length: overview.campaign.prizeCount }, (_, index) => { const winner = overview.campaign.winners.find(item => item.position === index + 1); const prize = overview.campaign.prizes[index]; return <span key={index}><strong>{index + 1}.º premio · {prize}{overview.campaign.prizeSources[index] > 0 ? ` · Inverso del ${overview.campaign.prizeSources[index]}.º` : overview.campaign.prizeSources[index] < 0 ? ` · JPS desde ${-overview.campaign.prizeSources[index]}.º` : ' · Directo'}</strong><span>{winner ? `${winner.reservationId ? 'Ganador' : 'Sin boleto vendido'} ${numberLabel(winner.numberValue, overview.campaign.numberWidth)}` : 'Pendiente'}</span></span>; })}</div>
      {overview.nextInverse && <div className="inverse-result"><div><strong>Próximo premio: inverso del {overview.campaign.prizeSources[overview.campaign.winners.length]}.º resultado</strong><p>{numberLabel(overview.nextInverse.value, overview.campaign.numberWidth)} · {overview.nextInverse.buyerName || 'Sin boleto vendido'}</p></div><button type="button" onClick={() => { setWinnerError(''); setSelectedWinner({ value: overview.nextInverse!.value, status: overview.nextInverse!.sold ? 'SOLD' : 'AVAILABLE', prizeEligible: true, reservation: overview.nextInverse!.buyerName ? { id: '', buyerName: overview.nextInverse!.buyerName } : null }); }}>Revisar resultado inverso</button></div>}
      <button className="button dark" type="button" aria-pressed={status === 'SOLD'} onClick={() => { setPage(1); setSearch(''); setStatus(status === 'SOLD' ? '' : 'SOLD'); }}>
        {status === 'SOLD' ? 'Ver todos los números' : 'Solo números vendidos'}
      </button>
      <div className="admin-detail-controls"><label>Buscar boleto o persona<input type="search" value={search} maxLength={100} onChange={event => { setPage(1); setSearch(event.target.value); }} placeholder="Número, nombre, correo o teléfono" /></label><div className="admin-status-filter" ref={statusRef}><span>Estado</span><button type="button" className="admin-status-trigger" aria-label={`Estado: ${statusOptions.find(option => option.value === status)?.label}`} aria-expanded={statusOpen} aria-controls="ticket-status-options" onClick={() => setStatusOpen(open => !open)}>{statusOptions.find(option => option.value === status)?.label}<span aria-hidden="true">⌄</span></button>{statusOpen && <div id="ticket-status-options" className="admin-status-options" role="group" aria-label="Filtrar por estado">{statusOptions.map(option => <button key={option.value} type="button" aria-pressed={status === option.value} onClick={() => { setPage(1); setStatus(option.value); setStatusOpen(false); }}>{option.label}{status === option.value && <span aria-hidden="true">✓</span>}</button>)}</div>}</div></div>
      {status === 'SOLD' ? <section aria-label="Números vendidos">
        <h3>Números vendidos</h3>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(68px,1fr))',gap:8}}>
          {overview.numbers.filter(item => item.status === 'SOLD').map(item => <button type="button" className="button dark" key={item.value} onClick={() => {setSelectedTicket(item); if(item.reservation) setParticipantReservationId(item.reservation.id);}}>{numberLabel(item.value,overview.campaign.numberWidth)}</button>)}
        </div>
        {!overview.numbers.length && <p>No hay ventas con estos filtros.</p>}
      </section> : <>
      <p className="admin-detail-help">Abrí un boleto para ver sus números y el historial del participante.</p>
      <div className="admin-ticket-grid">{overview.numbers.map(item => <button className={'admin-ticket-card ' + item.status.toLowerCase()} type="button" key={item.value} onClick={() => { setSelectedTicket(item); if (item.reservation) setParticipantReservationId(item.reservation.id); }} aria-label={`Boleto ${numberLabel(item.value, overview.campaign.numberWidth)}, ${item.status === 'SOLD' ? 'vendido' : item.status === 'RESERVED' ? 'apartado' : 'disponible'}${item.reservation ? ', ' + item.reservation.buyerName : ''}`}><span className="admin-ticket-top"><span>VNOVA TCG / BOLETO</span><span>{item.status === 'SOLD' ? 'VENDIDO' : item.status === 'RESERVED' ? 'APARTADO' : 'DISPONIBLE'}</span></span><strong className="admin-ticket-number">{numberLabel(item.value, overview.campaign.numberWidth)}</strong><span className="admin-ticket-divider"/><span className="admin-ticket-bottom"><span>{item.reservation?.buyerName || 'Sin asignar'}</span><span>VER →</span></span></button>)}{overview.numbers.length === 0 && <p>No hay números con este filtro.</p>}</div></>}
      {overview.pageCount > 1 && <div className="admin-detail-pages"><button disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button><span>{page} / {overview.pageCount}</span><button disabled={page >= overview.pageCount} onClick={() => setPage(page + 1)}>Siguiente</button></div>}
    </>}
    <div className="admin-history"><h3>Personas y participaciones</h3><p>Abrí una tarjeta para ver todas las rifas y números de esa persona.</p><div className="admin-history-grid">{history?.reservations.map(item => <article className="admin-history-card" key={item.id}><button type="button" onClick={() => setParticipantReservationId(item.id)}><span className="admin-history-card-top"><strong>{item.buyerName}</strong><span>{item.status === 'CONFIRMED' ? 'Vendido' : item.status === 'PENDING_REVIEW' ? 'En revisión' : item.status === 'ACTIVE' ? 'Apartado' : item.status === 'EXPIRED' ? 'Vencido' : 'Cancelado'}</span></span><span className="admin-history-card-count">{item.selectedValues.length} <small>{item.selectedValues.length === 1 ? 'boleto' : 'boletos'}</small></span><span className="admin-history-card-bottom"><span>{new Date(item.createdAt).toLocaleDateString('es-CR', { timeZone: 'America/Costa_Rica' })} · {currency(item.totalCrc)}</span><span>ABRIR →</span></span></button>{['ACTIVE', 'PENDING_REVIEW'].includes(item.status) && <button className="admin-history-review" type="button" disabled={busy} onClick={() => onReview(item.id)}>Revisar pago</button>}</article>)}{history?.reservations.length === 0 && <p>No hay movimientos con estos filtros.</p>}</div>{history && history.pageCount > 1 && <div className="admin-detail-pages"><button disabled={historyPage <= 1} onClick={() => setHistoryPage(historyPage - 1)}>Anterior</button><span>{historyPage} / {history.pageCount}</span><button disabled={historyPage >= history.pageCount} onClick={() => setHistoryPage(historyPage + 1)}>Siguiente</button></div>}</div>
    {selectedTicket && !participantReservationId && overview && <div className="participant-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedTicket(null); }}><section className="participant-panel participant-available" role="dialog" aria-modal="true" aria-label="Detalle del boleto"><button className="participant-close" type="button" onClick={() => setSelectedTicket(null)} aria-label="Cerrar">×</button><span className="eyebrow">VNOVA TCG / BOLETO</span><strong>{numberLabel(selectedTicket.value, overview.campaign.numberWidth)}</strong><p>Este número está disponible. Aún no tiene una persona asignada.</p></section></div>}
    {participantReservationId && <AdminParticipantDetail reservationId={participantReservationId} token={token} onClose={() => { setParticipantReservationId(null); setSelectedTicket(null); }} onReview={reservationId => { setParticipantReservationId(null); setSelectedTicket(null); onReview(reservationId); }} onChooseWinner={selectedTicket?.status === 'SOLD' && selectedTicket.prizeEligible && overview && overview.campaign.winners.length < overview.campaign.prizeCount && !overview.campaign.winners.some(item => !overview.campaign.prizeSources[item.position - 1] && item.numberValue === selectedTicket.value) ? () => { setWinnerError(''); setSelectedWinner(selectedTicket); setParticipantReservationId(null); setSelectedTicket(null); } : undefined} />}
    {selectedWinner && overview && <div className="winner-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setSelectedWinner(null); }}><section className="winner-modal" role="dialog" aria-modal="true" aria-labelledby="winner-modal-title"><span className="eyebrow">PUBLICAR RESULTADO</span><h2 id="winner-modal-title">¿Publicar el {overview.campaign.winners.length + 1}.º premio?</h2><div className="winner-modal-ticket"><span>{overview.campaign.prizes[overview.campaign.winners.length]}</span><strong>{numberLabel(selectedWinner.value, overview.campaign.numberWidth)}</strong><span>{selectedWinner.reservation?.buyerName || 'Sin boleto vendido'}</span></div><p>{overview.nextInverse ? 'El número se obtiene invirtiendo el resultado directo. ' : ''}{overview.nextInverse && !overview.nextInverse.sold ? 'Se publicará sin ganador porque no hay una compra confirmada. ' : 'El resultado aparecerá en el podio público. '}{overview.campaign.winners.length + 1 === overview.campaign.prizeCount ? ' Esta publicación cerrará la rifa.' : ' Podrás publicar el siguiente premio después.'}</p>{winnerError && <Confirmation variant="error" message={winnerError}/>}<div className="winner-modal-actions"><button ref={winnerCancelRef} type="button" disabled={busy} onClick={() => setSelectedWinner(null)}>Cancelar</button><button type="button" disabled={busy} onClick={() => void publishWinner()}>{busy ? 'Publicando...' : overview.nextInverse && !overview.nextInverse.sold ? 'Publicar sin ganador' : 'Publicar ganador'}</button></div></section></div>}
  </section>;
}

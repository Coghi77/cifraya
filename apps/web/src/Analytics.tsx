import BrandSelect from './BrandSelect';
import {RefreshCw,CalendarDays,Ticket,ChartNoAxesCombined} from 'lucide-react';
import EventReport from './EventReport';
import {useEffect,useState} from 'react';

type Segment = {device:string|null; source:string|null} & Record<string,number>;
type Data = {segments:Segment[];orders:{status:string;_count:number;_sum:{totalCrc:number}}[]};
const stages=[
  ['eligible','Sitio abierto'],['viewed','Detalle de la rifa'],['package','Paquete elegido'],
  ['assigned','Números asignados'],['checkout','Formulario abierto'],['started','Datos iniciados'],
  ['submitted','Formulario enviado'],['reserved','Reserva creada'],['proof','Comprobante recibido'],['paid','Pago confirmado']
];
const losses=[
  ['undecided','viewed','Detalle sin elegir paquete'],
  ['noassignment','package','Paquete sin números asignados'],
  ['stalled','assigned','Números sin abrir el formulario'],
  ['untouched','checkout','Formulario abierto sin iniciar datos'],
  ['unfinished','started','Datos iniciados sin reservar'],
  ['missingproof','reserved','Reserva sin comprobante'],
];
const diagnostics=[
  ['awaiting','Comprobante sin pago confirmado'],['abandoned','Formulario abierto sin reserva'],
  ['selectedproof','Comprobante seleccionado'],['closed','Formulario cerrado'],['expired','Apartados de 5 min vencidos'],['unavailable','Fallos de asignación'],
  ['failed','Error al reservar'],['uploaderror','Error al subir comprobante']
];
const states:Record<string,string>={CONFIRMED:'Confirmados',ACTIVE:'Por pagar',PENDING_REVIEW:'En revisión',CANCELLED:'Cancelados o rechazados',EXPIRED:'Vencidos'};
const day=(ago=0)=>new Date(Date.now()-21600000-ago*86400000).toISOString().slice(0,10);
const pct=(n:number,d:number)=>d?(100*n/d).toLocaleString('es-CR',{maximumFractionDigits:1})+' %':'—';

function OrderMix({orders}:{orders:Data['orders']}){
  const total=orders.reduce((sum,o)=>sum+o._count,0);
  if(!total)return <p>Sin pedidos en estas fechas.</p>;
  return <>
    <strong>{total} pedidos</strong>
    <div className="order-mix">{Object.keys(states).map(status=>{
      const n=orders.find(o=>o.status===status)?._count||0;
      return <i key={status} style={{width:100*n/total+'%'}} title={states[status]+' '+pct(n,total)}/>;
    })}</div>
  </>;
}

export default function Analytics({token,raffles,events}:{events?:boolean;token:string;raffles:{id:string;title:string;isTest?:boolean}[]}){
  const [id,choose]=useState('');
  const [from,start]=useState(day(27));
  const [to,end]=useState(day());
  const [refresh,update]=useState(0);
  const [data,set]=useState<Data>();
  const [error,fail]=useState('');
  useEffect(()=>{
    const abort=new AbortController();
    set(undefined); fail('');
    if(!from || !to || from>to){fail('Revisá las fechas del informe.');return;}
    const q=new URLSearchParams({dateFrom:from,dateTo:to,campaignId:id});
    fetch('/api/admin/analytics?'+q,{headers:{Authorization:'Bearer '+token},signal:abort.signal})
      .then(async r=>{if(!r.ok) throw Error(r.status===401?'Volvé a iniciar sesión.':'No se pudo cargar el informe.');return r.json()})
      .then(result=>{if(!abort.signal.aborted)set(result)})
      .catch(e=>{if(!abort.signal.aborted)fail(e.message)});
    return ()=>abort.abort();
  },[id,from,to,token,refresh]);
  const all=data?.segments.find(s=>!s.device&&!s.source);
  const peak=all && losses.reduce((best,row)=>all[row[0]]>all[best[0]]?row:best);
  const sale=data?.orders.find(o=>o.status==='CONFIRMED');
  return <section className="conversion" aria-label="Analítica de compras">
    <div className="eyebrow">VNOVA / ANALÍTICA</div>
    <h2>{events?'Eventos de Meta':'Recorrido de compra'}</h2>
    <div className="report-tools">
      <div className="periods">{[1,0,7,14,28].map(n=>{
        const first=day(n===0?1:n-1),last=day(n===0?1:0);
        return <button key={n} type="button" aria-pressed={from===first&&to===last} onClick={()=>{start(first);end(last)}}>{n===0?'Ayer':n===1?'Hoy':n+' días'}</button>
      })}
        <button type="button" onClick={()=>update(n=>n+1)}><RefreshCw size={15}/> Actualizar</button>
      </div>
      <div className="conversion-filters">
        {!events && <div className="raffle-filter"><span><Ticket size={15}/> Rifa</span>
          <BrandSelect label="Rifa" value={id} onChange={choose} options={[{value:'',label:'Todas las rifas'},...raffles.filter(r=>!r.isTest).map(r=>({value:r.id,label:r.title}))]}/>
        </div>}
        <label><span><CalendarDays size={15}/> Desde</span><input type="date" value={from} max={to||day()} onChange={e=>start(e.target.value)}/></label>
        <label><span><CalendarDays size={15}/> Hasta</span><input type="date" value={to} min={from} max={day()} onChange={e=>end(e.target.value)}/></label>
      </div>
    </div>
    <p role="status"> {error || (!data?'Cargando informe…':'Fechas de Costa Rica · Solo rifas reales')}</p>
    {events && <EventReport token={token} from={from} to={to} refresh={refresh} all={all}/> }
    {!events && data && all && <>
      <div className="conversion-stats">
        <div>Visitantes únicos<strong>{all.visitors} </strong><small>{all.visits} sesiones</small></div>
        <div>Conversión<strong>{pct(all.paid,all.eligible)}</strong></div>
        <div>Ventas SINPE<strong>{sale?._count||0}</strong></div>
        <div>Ingresos SINPE<strong>₡{(sale?._sum.totalCrc||0).toLocaleString('es-CR')}</strong></div>
      </div>
      {all.closedOnly>0 && <p>{all.closedOnly} sesiones solo vieron «Próximamente». Se excluyen de la conversión y del recorrido de compra.</p>}
      {peak && all[peak[0]]>0 && <div className="conversion-focus">
        <div className="eyebrow">MAYOR DIFERENCIA EN SESIONES</div>
        <h3>{peak[2]}</h3>
        <strong>{all[peak[0]]} de {all[peak[1]]} · {pct(all[peak[0]],all[peak[1]])}</strong>
        <p>Incluye recorridos en curso. Los pasos pueden superponerse si hubo varios intentos.</p>
        <details><summary>Comparar etapas</summary>{losses.map(([key,base,label])=><p key={key}>{label} · {all[key]} de {all[base]} ({pct(all[key],all[base])})</p>)}</details>
      </div>}
      <div className="metric-panel"><h3>Sesiones por etapa</h3>
      <p>Visitantes estimados por navegador durante 30 días. Una sesión por pestaña. Cada etapa cuenta una vez, incluso si se reintenta. Los porcentajes usan las sesiones con el sitio abierto.</p>
      {!all.eligible?<div className="report-empty"><ChartNoAxesCombined size={23}/>Todavía no hay sesiones con el sitio abierto en estas fechas.</div>:stages.map(([k,label])=><div className="stage" key={k}>
        <span>{label}</span><strong>{all[k]}</strong><span>{pct(all[k],all.eligible)}</span>
        <div><i style={{width:100*all[k]/all.eligible+'%'}}/></div>
      </div>)}
      </div>
      <div className="conversion-columns">
        <div><h3>Fricción por sesión</h3>{diagnostics.map(([k,label])=><p key={k}>{label}<b>{all[k]}</b></p>)}</div>
        <div><h3>Pedidos SINPE</h3><OrderMix orders={data.orders}/>{Object.entries(states).map(([k,label])=><p key={k}>{label}<b>{data.orders.find(o=>o.status===k)?._count||0}</b></p>)}</div>
      </div>
      <p>Sesiones según su primera visita registrada en el período seleccionado. Una sesión puede tener varios pedidos o reintentos. Los pedidos se cuentan por fecha de creación y estado actual, incluso sin seguimiento. Los abiertos todavía pueden convertirse.</p>
      {!!all.visits && (['device','source'] as const).map(key=><div key={key}>
        <h3>{key==='device'?'Dispositivo por ancho de pantalla':'Campaña o fuente de entrada'}</h3>
        <p>Sesiones con pago / sitio abierto / total</p>
        {data.segments.filter(row=>row[key]).map(row=><div className="stage" key={row[key]}><span>{row[key]}</span><strong>{row.paid} / {row.eligible} / {row.visits}</strong><span>{pct(row.paid,row.eligible)}</span></div>)}
      </div>)}
      <small>El seguimiento empieza al publicar la actualización. Los pedidos anteriores no reconstruyen el recorrido. Usá utm_campaign con letras, números, guiones o guiones bajos para distinguir anuncios.</small>
    </>}
  </section>;
}

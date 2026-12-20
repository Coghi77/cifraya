import {useEffect,useState} from 'react';

const catalog=[
 ['PageView','Página vista','visits'],['ViewContent','Detalle de la rifa','viewed'],
 ['PackageSelected','Paquete elegido','package'],['NumberSelectionStarted','Inicio de asignación','selecting'],
 ['NumbersSelected','Números asignados','assigned'],['NumberSelectionFailed','Error de asignación','unavailable'],
 ['HoldExpired','Apartado vencido','expired'],['InitiateCheckout','Inicio de pago','checkout'],
 ['CheckoutOpened','Formulario abierto','checkout'],['FormStarted','Datos iniciados','started'],
 ['CheckoutClosed','Formulario cerrado','closed'],['ReservationSubmitted','Solicitud enviada','submitted'],
 ['ReservationCreated','Reserva creada','reserved'],['ReservationFailed','Error de reserva','failed'],
 ['ProofSelected','Comprobante elegido','selectedproof'],['ProofUploaded','Comprobante recibido','proof'],
 ['ProofUploadFailed','Error de carga','uploaderror'],['Purchase','Pago confirmado','paid']
];
type Channel={hourly?:{time:number;counts:Record<string,number>}[];counts?:Record<string,number>;error?:string};
type Report={web?:Channel;server?:Channel;pixel?:string;error?:string};
const fmt=(n?:number)=>n==null?'—':n.toLocaleString('es-CR');
const total=(c?:Channel)=>c?.counts?Object.values(c.counts).reduce((a,b)=>a+b,0):undefined;
const count=(c:Channel|undefined,key:string)=>c?.counts?Object.prototype.hasOwnProperty.call(c.counts,key)?c.counts[key]:0:undefined;

function Trend({web,server,from,to,options}:{web?:Channel;server?:Channel;from:string;to:string;options:string[][]}){
 const [event,pick]=useState('');
 const [focus,select]=useState<number>();
 const start=Date.parse(from+'T00:00:00-06:00');
 const hourly=from===to;
 const step=hourly?3600000:86400000;
 const end=Math.min(Date.now(),Date.parse(to+'T00:00:00-06:00')+86400000);
 const size=Math.ceil((end-start)/step);
 if(!web?.hourly&&!server?.hourly || !(size>0&&size<=28))return null;
 const series=[web,server].map(channel=>{
   if(!channel?.hourly)return;
   const values=Array<number>(size).fill(0);
   for(const row of channel.hourly){
     const i=Math.floor((row.time-start)/step);
     if(i>=0&&i<size)values[i]+=event?(Object.hasOwn(row.counts,event)?row.counts[event]:0):Object.values(row.counts).reduce((a,b)=>a+b,0);
   }
   return values;
 });
 const max=Math.max(1,...series.flatMap(v=>v??[]));
 const active=Math.min(focus??size-1,size-1);
 const label=(i:number)=>hourly?String(i).padStart(2,'0')+' h':new Date(start+i*step).toLocaleDateString('es-CR',{day:'numeric',month:'short',timeZone:'America/Costa_Rica'});
 const describe=(i:number)=>['Navegador','Servidor'].map((name,j)=>name+' '+fmt(series[j]?.[i])).join(' · ');
 return <div className="metric-panel">
   <div className="trend-head"><h3>Eventos por {hourly?'hora':'día'}</h3>
     <select aria-label="Evento del gráfico" value={event} onChange={e=>pick(e.target.value)}>
       <option value="">Todos los eventos</option>
       {options.map(([key,title])=><option key={key} value={key}>{title==='Otro evento'?key:title}</option>)}
     </select>
   </div>
   <div className="trend-info"><b>{label(active)}</b><span>Navegador {fmt(series[0]?.[active])}</span><span>Servidor {fmt(series[1]?.[active])}</span></div>
   <div className="trend-plot">{Array.from({length:size},(_,i)=>
     <button type="button" key={i} aria-label={label(i)+' · '+describe(i)} aria-pressed={i===active}
       onFocus={()=>select(i)} onMouseEnter={()=>select(i)} onClick={()=>select(i)}>
       {series.map((v,j)=><i key={j} style={{height:v?.[i]?'max(2px, '+100*v[i]/max+'%)':'0'}}/>)}
     </button>)}</div>
   <div className="trend-axis"><span>{label(0)}</span>{size>2&&<span>{label(Math.floor(size/2))}</span>}{size>1&&<span>{label(size-1)}</span>}</div>
 </div>;
}

export default function EventReport({token,from,to,refresh,all}:{
 token:string;from:string;to:string;refresh:number;all?:Record<string,number>
}){
 const [data,set]=useState<Report>();
 const [search,find]=useState('');
 useEffect(()=>{
   const abort=new AbortController();
   set(undefined);
   if(!from||!to||from>to){set({error:'range'});return}
   const query=new URLSearchParams({dateFrom:from,dateTo:to});
   fetch('/api/admin/meta-stats?'+query,{signal:abort.signal,headers:{Authorization:'Bearer '+token}})
    .then(async r=>r.ok||[400,401].includes(r.status)?await r.json():{error:'unavailable'})
    .then(d=>{if(!abort.signal.aborted)set(d)})
    .catch(()=>{if(!abort.signal.aborted)set({error:'unavailable'})});
   return ()=>abort.abort();
 },[from,to,token,refresh]);
 const {web,server}=data||{};
 const error=data?.error||web?.error||server?.error;
 const extra=new Set([...Object.keys(web?.counts||{}),...Object.keys(server?.counts||{})]);
 catalog.forEach(([name])=>extra.delete(name));
 const options=[...catalog,...Array.from(extra,name=>[name,'Otro evento',''])];
 const rows=options.filter(([name,label])=>
   (name+' '+label).toLowerCase().includes(search.trim().toLowerCase()));
 function bar(channel:Channel|undefined,name:string){
   const peak=Math.max(1,...rows.map(([key])=>count(channel,key)??0));
   return {backgroundSize:100*(count(channel,name)??0)/peak+'% 4px'};
 }
 const messages:Record<string,string>={
   range:'Elegí hasta 28 días para consultar Meta.',
   unauthorized:'Volvé a iniciar sesión.',
   missing:'Falta configurar el acceso de lectura de Meta en el servidor.',
   permission:'Meta rechazó la consulta de estadísticas. Las columnas sin acceso muestran un guion. Podés consultar las sesiones internas y abrir el Administrador de eventos.',
   unavailable:'No se pudo consultar Meta. Probá actualizar en unos minutos.'
 };
 return <>
  <div className="conversion-stats">
   <div>Eventos del navegador<strong>{fmt(total(web))}</strong></div>
   <div>Eventos del servidor<strong>{fmt(total(server))}</strong></div>
   <div>Sesiones del sitio<strong>{fmt(all?.visits)}</strong>{!!all?.closedOnly && <small>{fmt(all.closedOnly)} solo en «Próximamente»</small>}</div>
   <div>Sesiones con pago<strong>{fmt(all?.paid)}</strong></div>
  </div>
  <p role="status">{!data?'Consultando Meta…':error?messages[error]||messages.unavailable:'Píxel '+data.pixel+' · Todos los dominios'}</p>
  {error && data?.pixel && <a href={'https://eventsmanager.facebook.com/events_manager2/list/dataset/'+data.pixel+'/overview'} target="_blank" rel="noreferrer">Abrir el Administrador de eventos de Meta ↗</a>}
  <Trend key={from+to} options={options} web={web} server={server} from={from} to={to}/>
  <h3>Rendimiento por evento</h3>
  <p>Una acción puede llegar por ambos canales. No sumés las columnas. El guion indica que falta el dato.</p>
  <div className="conversion-filters"><label>Buscar evento<input type="search" placeholder="Ej. Compra o Purchase" value={search} onChange={e=>find(e.target.value)}/></label></div>
  <div className="pixel-list">
   <div className="pixel-row"><strong>Evento</strong><span>Navegador</span><span>Servidor</span><span>Sesiones</span></div>
   {rows.map(([name,label,key])=><div className="pixel-row" key={name}>
     <div><b>{label}</b><small>{name}</small></div>
     <span data-label="Navegador" style={bar(web,name)}>{fmt(count(web,name))}</span>
     <span data-label="Servidor" style={bar(server,name)}>{fmt(count(server,name))}</span>
     <span data-label="Sesiones">{fmt(key?all?.[key]:undefined)}</span>
   </div>)}
   {!rows.length&&<p>Sin coincidencias.</p>}
  </div>
  <p>Sesiones cuenta recorridos internos con esa etapa por fecha de inicio. Una sesión puede incluir varias vistas o compras. Inicio de pago y formulario abierto comparten la misma etapa. El inicio de asignación se mide internamente desde esta actualización.</p>
 </>;
}

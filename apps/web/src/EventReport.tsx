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
type Channel={counts?:Record<string,number>;error?:string};
type Report={web?:Channel;server?:Channel;pixel?:string;error?:string};
const fmt=(n?:number)=>n==null?'—':n.toLocaleString('es-CR');
const total=(c?:Channel)=>c?.counts?Object.values(c.counts).reduce((a,b)=>a+b,0):undefined;
const count=(c:Channel|undefined,key:string)=>c?.counts?Object.prototype.hasOwnProperty.call(c.counts,key)?c.counts[key]:0:undefined;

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
 const rows=[...catalog,...Array.from(extra,name=>[name,'Otro evento',''])].filter(([name,label])=>
   (name+' '+label).toLowerCase().includes(search.trim().toLowerCase()));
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
   <div>Sesiones del sitio<strong>{fmt(all?.visits)}</strong></div>
   <div>Sesiones con pago<strong>{fmt(all?.paid)}</strong></div>
  </div>
  <p role="status">{!data?'Consultando Meta…':error?messages[error]||messages.unavailable:'Píxel '+data.pixel+' · Todos los dominios'}</p>
  {error && data?.pixel && <a href={'https://eventsmanager.facebook.com/events_manager2/list/dataset/'+data.pixel+'/overview'} target="_blank" rel="noreferrer">Abrir el Administrador de eventos de Meta ↗</a>}
  <p>Una acción puede llegar por ambos canales. No sumés las columnas. El guion indica que falta el dato.</p>
  <div className="conversion-filters"><label>Buscar evento<input type="search" placeholder="Ej. Compra o Purchase" value={search} onChange={e=>find(e.target.value)}/></label></div>
  <div className="pixel-list">
   <div className="pixel-row"><strong>Evento</strong><span>Navegador</span><span>Servidor</span><span>Sesiones</span></div>
   {rows.map(([name,label,key])=><div className="pixel-row" key={name}>
     <div><b>{label}</b><small>{name}</small></div>
     <span data-label="Navegador">{fmt(count(web,name))}</span>
     <span data-label="Servidor">{fmt(count(server,name))}</span>
     <span data-label="Sesiones">{fmt(key?all?.[key]:undefined)}</span>
   </div>)}
   {!rows.length&&<p>Sin coincidencias.</p>}
  </div>
  <p>Sesiones cuenta recorridos internos con esa etapa por fecha de inicio. Una sesión puede incluir varias vistas o compras. Inicio de pago y formulario abierto comparten la misma etapa. El inicio de asignación se mide internamente desde esta actualización.</p>
 </>;
}

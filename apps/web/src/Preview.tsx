import {useEffect,useState} from 'react';
import App, {type Raffle} from './App';

export const previewPath='/estudio-vnova/vista-previa';
export type Preview={token:string;raffles:Raffle[];exit:()=>void};

export default function PreviewSite({token,exit}:{token:string;exit:()=>void}){
  const [items,set]=useState<Raffle[]>();
  const [error,fail]=useState('');
  useEffect(()=>{
    const ctrl=new AbortController();
    const urls:string[]=[];
    const get=async(path:string)=>{
      const response=await fetch('/api/admin/'+path,{signal:ctrl.signal,headers:{Authorization:'Bearer '+token},cache:'no-store'});
      if(!response.ok)throw Error(response.status===401?'Sesión vencida. Volvé a iniciar sesión.':'No se pudo cargar la vista previa.');
      return response;
    };
    function stop(e:unknown){
      if(ctrl.signal.aborted)return;
      ctrl.abort();
      set(undefined);
      fail(e instanceof Error?e.message:'No se pudo verificar la sesión.');
    }
    async function load(){
      const rows:Raffle[]=await (await get('preview')).json();
      if(ctrl.signal.aborted)return;
      set(rows.map(r=>({...r,photos:[]})));
      // Private photos require the bearer header, never put credentials in URLs.
      for(const row of rows){
        for(const photo of row.photos){
          const response=await fetch('/api/admin/campaign-photos/'+encodeURIComponent(photo.id),{signal:ctrl.signal,headers:{Authorization:'Bearer '+token},cache:'no-store'});
          if(response.status===401)throw Error('Sesión vencida. Volvé a iniciar sesión.');
          if(!response.ok)continue;
          const blob=await response.blob();
          if(ctrl.signal.aborted)return;
          const url=URL.createObjectURL(blob);
          urls.push(url);
          set(list=>list?.map(r=>r.id===row.id?{...r,photos:[...r.photos,{id:photo.id,url}]}:r));
        }
      }
    }
    void load().catch(stop);
    const verify=()=>{if(!document.hidden&&!ctrl.signal.aborted)void get('preview/session').catch(stop)};
    const interval=setInterval(verify,30000);
    document.addEventListener('visibilitychange',verify);
    return ()=>{ctrl.abort();clearInterval(interval);document.removeEventListener('visibilitychange',verify);urls.forEach(url=>URL.revokeObjectURL(url))};
  },[token]);
  return <>
    <div className="preview-strip"><span>Vista privada · Simulación sin ventas ni correos</span><button type="button" onClick={exit}>Volver al panel</button></div>
    {items?<App preview={{token,raffles:items,exit}}/>:<p className="preview-status" role="status">{error||'Cargando vista privada…'}</p>}
  </>;
}

export function sample(raffle:Raffle,quantity:number){
  if(quantity>raffle.numberCount)throw Error('La cantidad supera los números de la rifa.');
  const picks=new Set<number>();
  while(picks.size<quantity)picks.add(Math.floor(Math.random()*raffle.numberCount));
  const values=[...picks];
  const reverse=values.map(n=>Number(String(n).padStart(raffle.numberWidth,'0').split('').reverse().join('')));
  return {values,expiresAt:new Date(Date.now()+300000).toISOString(),
    invertedValues:raffle.invertedEnabled && reverse.every(n=>!picks.has(n)&&n<raffle.numberCount)?reverse:null};
}

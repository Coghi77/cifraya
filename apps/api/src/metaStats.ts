import {z} from 'zod';

const result=z.object({
  data:z.array(z.object({
    start_time:z.union([z.string(),z.number()]),
    data:z.array(z.object({event:z.string().optional(),value:z.string().optional(),count:z.union([z.number(),z.string().regex(/^\d+$/)]).transform(Number).pipe(z.number().int().nonnegative())}))
  })),
  paging:z.object({next:z.string().optional(),cursors:z.object({after:z.string().optional()}).optional()}).optional()
});
export async function pixelStats(from:Date,to:Date,source:'WEB_ONLY'|'SERVER_ONLY',token:string,pixel:string){
  const url=new URL('https://graph.facebook.com/v25.0/'+pixel+'/stats');
  url.search=new URLSearchParams({aggregation:'event',event_source:source,
    start_time:String(Math.floor(+from/1000)),end_time:String(Math.floor(+to/1000)),limit:'1000'}).toString();
  const events=new Map<string,number>();
  const signal=AbortSignal.timeout(12000);
  try{
    for(let page=0;page<20;page++){
      const response=await fetch(url,{headers:{Authorization:'Bearer '+token},signal,redirect:'error'});
      const json=await response.json();
      if(!response.ok){
        const code=Number(json?.error?.code)||response.status;
        const reason=String(json?.error?.message);
        const field=['unsupported get','object with id','does not have permission','event_source','start_time','end_time','limit','aggregation','ads_read','ads_management','permission','unsupported get'].find(k=>reason.toLowerCase().includes(k));
        return {error:[10,190,200,294].includes(code)||/permission|ads_read|ads_management/i.test(reason)?'permission':'unavailable',diagnostic:[code,Number(json?.error?.error_subcode)||undefined,field].filter(Boolean).join(' ')};
      }
      const {data,paging}=result.parse(json);
      for(const hour of data){
        const time=/^\d+$/.test(String(hour.start_time))?Number(hour.start_time)*1000:Date.parse(String(hour.start_time));
        if(!Number.isFinite(time)) throw Error();
        if(time<+from || time>=+to) continue;
        for(const item of hour.data){
          const name=item.event || item.value;
          if(!name) throw Error();
          events.set(name,(events.get(name)??0)+item.count);
        }
      }
      if(!paging?.next) return {counts:Object.fromEntries(events)};
      const cursor=paging.cursors?.after;
      if(!cursor || cursor===url.searchParams.get('after')) break;
      url.searchParams.set('after',cursor);
    }
  }catch(e){
    const diagnostic=e instanceof z.ZodError?'format '+e.issues[0].path.join('.'):signal.aborted?'timeout':'response';
    return {error:'unavailable',diagnostic};
  }
  return {error:'unavailable',diagnostic:'pagination'};
}

export async function metaReport(from:Date,to:Date){
  const token=process.env.META_STATS_ACCESS_TOKEN || process.env.META_CAPI_ACCESS_TOKEN;
  const pixel=process.env.META_PIXEL_ID || '1616494973611926';
  if(!token || !/^\d+$/.test(pixel)) return {error:'missing'};
  const [web,server]=await Promise.all([pixelStats(from,to,'WEB_ONLY',token,pixel),pixelStats(from,to,'SERVER_ONLY',token,pixel)]);
  if(web.error==='permission' && server.error==='permission'){
    // Distinguish missing scopes from missing asset assignments without logging credentials.
    const inspect=async(path:string)=>{
      try{
        const response=await fetch('https://graph.facebook.com/v25.0/'+path,{
          headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(4500)
        });
        const json=await response.json();
        if(!response.ok) return Number(json.error?.code)||response.status;
        if(path==='me/permissions') return Array.isArray(json.data) && json.data.some((s:{permission:string;status:string})=>s.permission==='ads_read'&&s.status==='granted');
        return json.id===pixel;
      }catch{return null}
    };
    const [readScope,pixelVisible]=await Promise.all([inspect('me/permissions'),inspect(pixel+'?fields=id')]);
    // Check the basic stats edge separately from the per-channel filters.
    let statsStatus='unavailable';
    if(pixelVisible===true && readScope===true){
      try{
        const check=await fetch('https://graph.facebook.com/v25.0/'+pixel+'/stats?aggregation=event&limit=1',{
          headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(4500)
        });
        const body=await check.json();
        const allowed=new Set('permission permissions missing requires required user app account ad ads advertising advertiser admin access pixel pixels stats statistics read manage view business management must have for to the or on is not a this an you has does do data owned by with of be granted token insights role owner client asset dataset standard advanced marketing api only can request invalid parameter application developer system allowed'.split(' '));
        statsStatus=check.ok?'available':String(body?.error?.message).toLowerCase().split(/[^a-z_]+/).filter(w=>allowed.has(w)).slice(0,40).join(' ');
      }catch{ /* A failed diagnostic should not fail the report. */ }
    }
    return {web,server,pixel,access:{readScope,pixelVisible,statsStatus,dedicated:Boolean(process.env.META_STATS_ACCESS_TOKEN)}};
  }
  return {web,server,pixel};
}

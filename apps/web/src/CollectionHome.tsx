import {lazy,Suspense,useRef,useEffect,useState} from 'react';
const AnniversaryCarousel=lazy(()=>import('./AnniversaryCarousel'));
const FeaturedCards=lazy(()=>import('./FeaturedCards'));
import './collection.css';

export default function CollectionHome({previewToken}:{previewToken?:string}){
 const container=useRef<HTMLDivElement>(null);
 const [visible,setVisible]=useState(false);
 useEffect(()=>{const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'300px'});if(container.current)observer.observe(container.current);return()=>observer.disconnect();},[]);
 return <div ref={container} style={{minHeight:200}} className="collection-home">
   {visible&&<Suspense fallback={<p>Cargando cartas…</p>}><AnniversaryCarousel/><FeaturedCards previewToken={previewToken}/></Suspense>}
 </div>;
}

import Confirmation from './Confirmation';
import { useState } from 'react';

export default function SinpePaymentInfo({amount}:{amount?:number}) {
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  async function copy(value:string, label:string) { setFailed(false);
    try { await navigator.clipboard.writeText(value); setMessage(label+' copiado'); }
    catch { setFailed(true); setMessage('Copiá manualmente '+value); }
  }
  return <section className="sinpe-payment-info" aria-label="Datos para pagar por SINPE Móvil">
    <span>Pagá por SINPE Móvil al</span>
    <strong>7283 3548</strong>
    <span>A nombre de <b>David Vilanova Campos</b></span>
    <button type="button" onClick={() => void copy('72833548','Número')}>Copiar número</button>
    {amount && <button type="button" onClick={() => void copy(String(amount),'Monto')}>Copiar monto · ₡{amount.toLocaleString('es-CR')}</button>}
    <small>Transferí el total de tu compra y adjuntá el comprobante. El pago queda sujeto a revisión.</small>
    {message && <Confirmation variant={failed?'error':'success'} message={message} onClose={()=>setMessage('')}/>}
  </section>;
}

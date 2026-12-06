import { useEffect, useState } from 'react';
import QRCode from 'qrcode';            // npm i qrcode
import { useApp } from './ui.jsx';

/** Standard UPI payment link. Works with GPay, PhonePe, Paytm, BHIM and every other UPI app. */
export const upiLink = ({ upi, name, amount, note }) => {
  let link = `upi://pay?pa=${upi.trim()}&pn=${encodeURIComponent(name || 'Shop')}&cu=INR`;
  if (+amount > 0) link += `&am=${(+amount).toFixed(2)}`;
  if (note) link += `&tn=${encodeURIComponent(note)}`;
  return link;
};

/**
 * QR code for the shop's UPI ID.
 * Uses the saved UPI ID and shop name from Settings, or pass `upi` / `name` to preview unsaved values.
 * `amount` is optional: with it the customer's app opens with the amount filled in.
 */
export default function UpiQr({ upi, name, amount = 0, note, size = 150, caption = true, className = '' }) {
  const { settings, money } = useApp();
  const id = (upi ?? settings.upi_id ?? '').trim();
  const shop = name ?? settings.shop_name;
  const [src, setSrc] = useState('');

  useEffect(() => {
    if (!id) { setSrc(''); return; }
    let live = true;
    QRCode.toDataURL(upiLink({ upi: id, name: shop, amount, note }), { width: size * 3, margin: 1, errorCorrectionLevel: 'M' })
      .then((u) => live && setSrc(u)).catch(() => live && setSrc(''));
    return () => { live = false; };
  }, [id, shop, amount, note, size]);

  if (!id || !src) return null;
  return (
    <div className={`inline-flex flex-col items-center text-center ${className}`}>
      <img src={src} alt="UPI QR code" width={size} height={size} style={{ imageRendering: 'pixelated' }} />
      {caption && (
        <p className="text-xs text-slate-600 mt-1 leading-tight">
          Scan to pay{+amount > 0 ? <> <b>{money(amount)}</b></> : ''}<br /><span className="text-slate-500">{id}</span>
        </p>
      )}
    </div>
  );
}

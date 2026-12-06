import { useApp, fmtDate, btnPrimary, Icon } from './ui.jsx';
import UpiQr from './UpiQr.jsx';

/** Thermal-printer receipt (58 mm or 80 mm roll, chosen in Settings → Billing & Tax). */
export default function Receipt({ sale }) {
  const { settings, money } = useApp();
  const W = settings.paper_width === '58' ? 58 : 80;       // paper width in mm
  const fs = W === 58 ? 11 : 12.5;                          // font size in px

  // the print rules only exist while this receipt is on screen
  const css = `
    #receipt { width: ${W}mm; max-width: 100%; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'Courier New', monospace; font-size: ${fs}px; line-height: 1.35; color: #111; background: #fff; padding: 3mm; box-sizing: border-box; }
    #receipt .dash { border-top: 1px dashed #333; margin: 6px 0; }
    #receipt .row { display: flex; justify-content: space-between; gap: 6px; }
    @media print {
      @page { size: ${W}mm auto; margin: 0; }
      html, body { width: ${W}mm !important; margin: 0 !important; padding: 0 !important; background: #fff !important; }
      #receipt { width: ${W}mm !important; padding: 2mm 3mm 6mm !important; }
      #receipt, #receipt * { color: #000 !important; }
    }`;

  return (
    <div>
      <style>{css}</style>
      <div className="overflow-x-auto">
        <div id="receipt" className="mx-auto border border-slate-300 print:border-0">
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: fs + 3, fontWeight: 700 }}>{settings.shop_name}</div>
            {settings.shop_tagline && <div>{settings.shop_tagline}</div>}
            {settings.address && <div>{settings.address}</div>}
            {settings.phone && <div>Ph: {settings.phone}</div>}
            {settings.gst_number && <div>GST: {settings.gst_number}</div>}
          </div>
          <div className="dash" />
          <div className="row"><span>Bill: <b>{sale.invoice_no}</b></span><span>{fmtDate(sale.created_at)}</span></div>
          <div className="row"><span>{sale.customer_name}{sale.customer_phone ? ` · ${sale.customer_phone}` : ''}</span><span>{new Date(sale.created_at.replace(' ', 'T')).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span></div>
          <div className="dash" />

          {sale.items.map((i) => (
            <div key={i.id} style={{ marginBottom: 4 }}>
              <div style={{ fontWeight: 600 }}>{i.product_name}{i.returned_qty > 0 ? ` (ret ${i.returned_qty})` : ''}</div>
              <div className="row"><span>{i.quantity} x {money(i.unit_price)}</span><span>{money(i.total_price)}</span></div>
            </div>
          ))}

          <div className="dash" />
          <Row l="Subtotal" v={money(sale.subtotal)} />
          {sale.discount > 0 && <Row l="Discount" v={`- ${money(sale.discount)}`} />}
          {sale.tax > 0 && <Row l={`Tax (${settings.tax_rate}%)`} v={money(sale.tax)} />}
          <div className="dash" />
          <Row l="TOTAL" v={money(sale.grand_total)} big fs={fs} />
          <Row l="Paid" v={money(sale.paid_amount)} />
          {sale.due_amount > 0 && <Row l="DUE" v={money(sale.due_amount)} bold />}
          {settings.upi_id && (
            <>
              <div className="dash" />
              <div style={{ textAlign: 'center', display: 'flex', justifyContent: 'center' }}>
                <UpiQr amount={sale.due_amount > 0 ? sale.due_amount : 0} note={sale.invoice_no} size={W === 58 ? 110 : 140} />
              </div>
            </>
          )}
          <div className="dash" />
          <div style={{ textAlign: 'center' }}>{settings.receipt_footer}</div>
        </div>
      </div>
      <button onClick={() => window.print()} className={`${btnPrimary} w-full mt-4 no-print`}><Icon name="print" /> Print receipt ({W} mm)</button>
      <p className="no-print text-xs text-slate-400 text-center mt-2">In the print window pick your thermal printer and switch off “Headers and footers”.</p>
    </div>
  );
}

const Row = ({ l, v, big, bold, fs }) => (
  <div className="row" style={{ fontWeight: big || bold ? 700 : 400, fontSize: big ? fs + 2 : undefined }}><span>{l}</span><span>{v}</span></div>
);
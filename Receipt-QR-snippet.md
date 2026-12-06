# Add the QR to the printed bill (Receipt.jsx)

Receipt.jsx was not in the upload, so it is not changed. Add 2 lines:

```jsx
import UpiQr from './UpiQr.jsx';
// inside Receipt, just above the footer text. `settings` comes from useApp():
{settings.upi_id && (
  <div style={{ textAlign: 'center', marginTop: 8 }}>
    <UpiQr amount={sale.due_amount > 0 ? sale.due_amount : 0} note={sale.invoice_no} size={110} />
  </div>
)}
```

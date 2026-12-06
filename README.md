# Retail Manager

Billing, inventory, dues, returns and expenses for a small shop. Works on PC and phone.
**All data is stored in one SQLite file on your computer: `data/retail.db`.** No Google account, no internet and no cloud service needed.

## Start it

- **Mac:** double-click `start.command` (right-click → Open the first time).
- **Windows:** double-click `start.bat`.

The first start installs everything and opens the app in your browser (needs Node.js 18 or newer).

## First start

The first screen asks you to create the **owner account** (shop name, your name, username, password). That account is the admin. Add staff later in **Settings → Staff** (each person gets their own username and password; admins can reset a password with the key button).

## Staff and phones

- Keep the app running on one computer (the shop PC). Other devices on the same Wi-Fi open `http://<that-computer's-IP>:3000` (for example `http://192.168.1.20:3000`) and sign in with their own username.
- Live camera barcode scanning needs `https` or `localhost` in most browsers; on a plain `http://192.168…` address use **Take photo of barcode** or a USB / Bluetooth scanner.
- Passwords are stored hashed (scrypt). Wrong-password attempts are rate limited.

## Where is my data? Backup & restore

- Everything is in `data/retail.db` (plus `retail.db-wal` / `retail.db-shm` while the app runs: normal for SQLite WAL mode). Changes are saved instantly.
- **Settings → Data & Backup → Download database (.db)** gives a consistent copy while the app is running. Also available as JSON (without passwords).
- **Restore:** stop the app, replace `data/retail.db` with your backup (delete `retail.db-wal` and `retail.db-shm` next to it), start the app.
- You can open the file in any SQLite tool (e.g. DB Browser for SQLite) to look at or export the tables.
- To keep the file elsewhere, start with `DATA_DIR=/path/to/folder npm start`.

## Pages

| Page | What it does |
|---|---|
| Dashboard | Summary cards, 7 / 30 day sales graph, low-stock banner, recent sales, top sellers |
| Inventory | Excel-style item grid, search, scan barcode, Import / Export CSV, categories, units, suppliers |
| Billing | Click or scan barcodes, discount, partial payment, printable receipt |
| Dues | Customers who owe you: Collect payment (oldest bills first) and Remind on WhatsApp |
| Bill History | All bills, record later payments, start a return |
| Customers · Returns · Expense | As the names say |
| Settings | Shop, Billing & Tax, Staff, Data & Backup |

The bell icon shows items that are at or below their low-stock level.

## Barcode scanning
Scan buttons are in Billing, Inventory search and the product form.
Bills print for thermal rolls (58 mm or 80 mm, set in Settings → Billing & Tax).
Chrome on Android works best. USB / Bluetooth scanners work too: click the search box, scan, and the item is added on Enter.

## Subscription (Mobile Recharge)
1. Create a Firebase project + **Realtime Database**, then fill in `src/firebaseConfig.js` (Firebase keys and `RAZORPAY_KEY_ID`).
2. `npm install` (adds the `firebase` package), then `npm run build`.
3. Free trial: 7 days, once per PC (`used_devices/{deviceId}`). Plans: ₹299 / 30 days, ₹799 / 90 days.
4. Offline: up to 48 hours since the last online check, then internet is required.

**Security note:** the checks run in the browser, and the payment `handler` writes the new expiry straight to Firebase. For real protection, verify payments on a server (Razorpay order + signature check or webhook, e.g. a Cloud Function) and make `users/*/expiryDate` writable only from there via database rules.

## One-click updates
Admin users see an **Update** button in the header when a newer signed version is published from the admin panel (see the `retail-admin` project). To make a release: raise `version` in `package.json`, run `npm run pack-update`, upload `release/*.zip` and publish it in the admin panel. Put your **public** signing key in `server/update-public-key.txt` before shipping the software to customers.

import express from 'express';
import path from 'path';
import fs from 'fs';
import { exec, spawn, execFileSync } from 'child_process';
import { pipeline } from 'stream/promises';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import os from 'os';
import crypto from 'crypto';
import { db, round2, nextNo, getSettings, randomToken, seedDefaults, hashPassword, checkPassword, backupTo, DB_FILE, dataDir } from './db.js';
import { createAiRouter } from './ai.mjs';

seedDefaults();

/* ---------- phone numbers: compare by the 10 digits only (ignores +91, spaces, dashes) ---------- */
const normPhone = (v) => {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length > 10 && d.startsWith('91')) d = d.slice(-10);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
};
const findCustomerByPhone = (phone) => {
  const p = normPhone(phone);
  return p ? db.prepare('SELECT * FROM customers').all().find((c) => normPhone(c.phone) === p) : null;
};

// one-time clean-up: old bills that carry a phone number but were never linked to a customer
(function backfillCustomers() {
  const rows = db.prepare("SELECT id, customer_name, customer_phone FROM sales WHERE customer_id IS NULL AND COALESCE(customer_phone,'')<>'' ORDER BY id").all();
  if (!rows.length) return;
  const known = new Map(db.prepare('SELECT id, phone FROM customers').all().map((c) => [normPhone(c.phone), c.id]));
  const addC = db.prepare('INSERT INTO customers (customer_code,name,phone) VALUES (?,?,?)');
  const link = db.prepare('UPDATE sales SET customer_id=? WHERE id=?');
  db.transaction(() => {
    for (const r of rows) {
      const ph = normPhone(r.customer_phone);
      if (ph.length < 10) continue;
      let id = known.get(ph);
      if (!id) {
        const nm = r.customer_name && r.customer_name !== 'Walk-in' ? r.customer_name : ph;
        id = addC.run(nextNo('CUST', 'customers', 'customer_code'), nm, ph).lastInsertRowid;
        known.set(ph, id);
      }
      link.run(id, r.id);
    }
  })();
})();

const app = express();
app.set('trust proxy', true);
// AI routes go BEFORE the 1mb body limit below, because photos need a larger one (ai.mjs sets 12mb)
app.use('/api/ai', createAiRouter({ auth: requireAuth, dataDir }));
app.use(express.json({ limit: '1mb' }));

const api = express.Router();
const h = (fn) => (req, res, next) => { try { Promise.resolve(fn(req, res, next)).catch(next); } catch (e) { next(e); } };
const fail = (msg, code = 400) => Object.assign(new Error(msg), { status: code });
const today = () => db.prepare("SELECT date('now','localtime') d").get().d;

/* ================= AUTH (username + password, stored in the local database) ================= */
const hasUsers = () => db.prepare('SELECT COUNT(*) c FROM users').get().c > 0;
const cleanUser = (v) => String(v || '').trim().toLowerCase();
const checkNewPassword = (pw) => { if (String(pw || '').length < 6) throw fail('Password must be at least 6 characters'); };

// slow down password guessing: 8 wrong tries per username+address, then wait 5 minutes
const tries = new Map();
const tooMany = (k) => { const t = tries.get(k); return t && t.n >= 8 && Date.now() < t.until; };
const miss = (k) => { const t = tries.get(k) || { n: 0 }; t.n++; t.until = Date.now() + 5 * 60 * 1000; tries.set(k, t); };

const startSession = (userId) => {
  const token = randomToken();
  db.prepare('INSERT INTO sessions (token,user_id) VALUES (?,?)').run(token, userId);
  db.prepare("DELETE FROM sessions WHERE created_at < datetime('now','localtime','-30 days')").run();
  return token;
};

api.get('/auth/info', (_q, res) => res.json({ shop_name: getSettings().shop_name, has_owner: hasUsers() }));

/* ---- Subscription: stable PC fingerprint (hostname + CPU model + MAC), hashed. Public on purpose: needed before sign-in. ---- */
const deviceFingerprint = () => {
  const macs = Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && !n.internal && n.mac && n.mac !== '00:00:00:00:00:00')
    .map((n) => n.mac).sort();
  const raw = [os.hostname(), os.cpus()[0]?.model || '', macs[0] || ''].join('|');
  return crypto.createHash('sha256').update(raw).digest('hex');
};
const DEVICE_ID = deviceFingerprint();
api.get('/device-id', (_q, res) => res.json({ deviceId: DEVICE_ID }));

/* ---- Software update helpers ---- */
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readPkg = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const BOOT_VERSION = readPkg().version; // version of the code that is actually running (changes only after a restart)
const verParts = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
const isNewer = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
api.get('/version', (_q, res) => res.json({ version: BOOT_VERSION }));

// first run only: create the owner (admin) account
api.post('/auth/setup', h((req, res) => {
  if (hasUsers()) throw fail('Setup is already done. Please sign in.', 403);
  const username = cleanUser(req.body.username), full_name = String(req.body.full_name || '').trim();
  const shop = String(req.body.shop_name || '').trim();
  if (!full_name) throw fail('Enter your name');
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw fail('Username: 3 to 30 letters, numbers, dot, dash or underscore');
  checkNewPassword(req.body.password);
  const id = db.transaction(() => {
    if (shop) db.prepare("UPDATE settings SET value=? WHERE key='shop_name'").run(shop);
    return db.prepare('INSERT INTO users (username,password_hash,full_name,role) VALUES (?,?,?,?)').run(username, hashPassword(req.body.password), full_name, 'admin').lastInsertRowid;
  })();
  res.json({ token: startSession(id) });
}));

api.post('/auth/login', h((req, res) => {
  const username = cleanUser(req.body.username), key = username + '|' + req.ip;
  if (tooMany(key)) throw fail('Too many wrong attempts. Try again in a few minutes.', 429);
  const u = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!u || !checkPassword(req.body.password, u.password_hash)) { miss(key); throw fail('Wrong username or password', 401); }
  tries.delete(key);
  res.json({ token: startSession(u.id) });
}));

// a named function, so the AI routes above can use the same login check
function requireAuth(req, _res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const u = token && db.prepare(
    'SELECT u.id,u.username,u.full_name,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?').get(token);
  if (!u) return next(fail('Please log in', 401));
  req.user = u; req.token = token; next();
}
api.use(requireAuth);
const adminOnly = (req, _res, next) => (req.user.role === 'admin' ? next() : next(fail('Admin only', 403)));

/* ================= ONE-CLICK SOFTWARE UPDATE =================
   The vendor publishes { version, url, sha256, signature } (signed with their private key in the admin panel).
   This PC only installs a package whose signature verifies against server/update-public-key.txt AND whose SHA-256 matches.
   Your data folder (data/) is never touched. The previous version is kept in .update-backup/. */
let updating = false;
const MAX_UPDATE_BYTES = 400 * 1024 * 1024;
api.post('/update/apply', adminOnly, h(async (req, res) => {
  if (updating) throw fail('An update is already running');
  const { version, url, sha256, signature } = req.body || {};
  if (!/^\d+\.\d+\.\d+$/.test(String(version || ''))) throw fail('Bad version number');
  if (!/^https:\/\//i.test(String(url || ''))) throw fail('The update link must be https');
  if (!/^[a-f0-9]{64}$/i.test(String(sha256 || ''))) throw fail('Bad checksum');
  const keyFile = path.join(ROOT, 'server', 'update-public-key.txt');
  const keyB64 = fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf8').trim() : '';
  if (!keyB64 || keyB64.startsWith('PASTE')) throw fail('Update key is not installed on this PC (server/update-public-key.txt)');
  let signed = false;
  try {
    signed = crypto.verify(null, Buffer.from(`${version}|${url}|${String(sha256).toLowerCase()}`),
      crypto.createPublicKey({ key: Buffer.from(keyB64, 'base64'), format: 'der', type: 'spki' }), Buffer.from(String(signature || ''), 'base64'));
  } catch { signed = false; }
  if (!signed) throw fail('Update signature is not valid, so it was not installed', 400);
  if (!isNewer(version, readPkg().version)) throw fail('You already have this version or a newer one');

  updating = true;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-update-'));
  const bak = path.join(ROOT, '.update-backup');
  let restarting = false;
  try {
    // 1. download + checksum
    const zip = path.join(work, 'update.zip');
    const resp = await fetch(url, { redirect: 'follow' });
    if (!resp.ok || !resp.body) throw fail(`Could not download the update (${resp.status})`);
    const hash = crypto.createHash('sha256'); let size = 0;
    await pipeline(Readable.fromWeb(resp.body), async function* (src) {
      for await (const c of src) { size += c.length; if (size > MAX_UPDATE_BYTES) throw fail('Update file is too large'); hash.update(c); yield c; }
    }, fs.createWriteStream(zip));
    if (hash.digest('hex') !== String(sha256).toLowerCase()) throw fail('Downloaded file is corrupted (checksum mismatch)');

    // 2. unpack (tar reads .zip on Windows 10+ and macOS; unzip as a fallback)
    const dir = path.join(work, 'x'); fs.mkdirSync(dir);
    const run = (cmd, args) => { try { execFileSync(cmd, args, { stdio: 'ignore' }); return true; } catch { return false; } };
    if (!run('tar', ['-xf', zip, '-C', dir]) && !run('unzip', ['-q', '-o', zip, '-d', dir])) throw fail('Could not unpack the update on this PC');
    let src = dir;
    if (!fs.existsSync(path.join(src, 'dist'))) {
      const subs = fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory());
      if (subs.length === 1) src = path.join(dir, subs[0]);
    }
    const okPkg = fs.existsSync(path.join(src, 'package.json')) && JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8')).version === version;
    if (!okPkg || !fs.existsSync(path.join(src, 'dist', 'index.html')) || !fs.existsSync(path.join(src, 'server', 'index.js'))) throw fail('The update package is not valid');

    // 3. back up the current version, then replace it (rolled back automatically if anything fails)
    fs.rmSync(bak, { recursive: true, force: true }); fs.mkdirSync(bak);
    for (const n of ['dist', 'server', 'package.json']) if (fs.existsSync(path.join(ROOT, n))) fs.cpSync(path.join(ROOT, n), path.join(bak, n), { recursive: true });
    try {
      fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });
      fs.cpSync(path.join(src, 'dist'), path.join(ROOT, 'dist'), { recursive: true });
      fs.cpSync(path.join(src, 'server'), path.join(ROOT, 'server'), { recursive: true, force: true, filter: (f) => path.basename(f) !== 'update-public-key.txt' });
      fs.copyFileSync(path.join(src, 'package.json'), path.join(ROOT, 'package.json'));
    } catch (e) {
      fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });
      for (const n of ['dist', 'server', 'package.json']) if (fs.existsSync(path.join(bak, n))) fs.cpSync(path.join(bak, n), path.join(ROOT, n), { recursive: true, force: true });
      throw fail('Installing failed and the old version was restored: ' + e.message, 500);
    }

    // 4. answer first, then restart ourselves
    restarting = true;
    res.json({ ok: true, version });
    setTimeout(() => {
      if (process.execArgv.includes('--watch')) return; // dev mode: node --watch restarts by itself
      const relaunch = `setTimeout(()=>require('child_process').spawn(process.execPath,['server/index.js'],{cwd:${JSON.stringify(ROOT)},detached:true,stdio:'ignore',env:{...process.env,NO_OPEN:'1'}}).unref(),2000)`;
      spawn(process.execPath, ['-e', relaunch], { detached: true, stdio: 'ignore' }).unref();
      shutdown();
    }, 600);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
    if (!restarting) updating = false;
  }
}));

api.get('/auth/me', (req, res) => res.json(req.user));
api.post('/auth/logout', (req, res) => { db.prepare('DELETE FROM sessions WHERE token=?').run(req.token); res.json({ ok: true }); });
api.post('/auth/password', h((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!checkPassword(req.body.current, u.password_hash)) throw fail('Current password is wrong');
  checkNewPassword(req.body.password);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(req.body.password), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(u.id, req.token); // sign out other devices
  })();
  res.json({ ok: true });
}));

/* ================= DATABASE INFO & BACKUP ================= */
const TABLES = ['users', 'settings', 'categories', 'units', 'suppliers', 'products', 'customers',
  'sales', 'sale_items', 'payments', 'returns', 'return_items', 'expenses'];
api.get('/db/info', adminOnly, (_q, res) => {
  const size = fs.existsSync(DB_FILE) ? fs.statSync(DB_FILE).size : 0;
  res.json({ file: DB_FILE, size, counts: Object.fromEntries(['products', 'customers', 'sales', 'expenses'].map((t) => [t, db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c])) });
});
// consistent copy of the live database file (open it with any SQLite tool, or restore by replacing data/retail.db)
api.get('/backup', adminOnly, h(async (_q, res) => {
  const tmp = path.join(os.tmpdir(), `retail-backup-${Date.now()}.db`);
  await backupTo(tmp);
  res.download(tmp, `shop-backup-${today()}.db`, () => fs.rm(tmp, { force: true }, () => {}));
}));
// the same data as readable JSON (passwords are never included)
api.get('/backup/json', adminOnly, (_q, res) => {
  const tables = Object.fromEntries(TABLES.map((t) => [t, t === 'users'
    ? db.prepare('SELECT id,username,full_name,role,created_at FROM users').all()
    : db.prepare(`SELECT * FROM ${t}`).all()]));
  res.setHeader('Content-Disposition', `attachment; filename="shop-backup-${today()}.json"`);
  res.json({ exported_at: new Date().toISOString(), tables });
});

/* ================= SETTINGS & USERS ================= */
api.get('/settings', (_q, res) => res.json(getSettings()));
api.put('/settings', adminOnly, h((req, res) => {
  if ('upi_id' in req.body) {
    req.body.upi_id = String(req.body.upi_id || '').trim();
    if (req.body.upi_id && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(req.body.upi_id)) throw fail('UPI ID looks wrong. It should look like name@bank');
  }
  const up = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  db.transaction(() => Object.entries(req.body).forEach(([k, v]) => up.run(k, String(v ?? ''))))();
  res.json(getSettings());
}));

// people who may sign in
api.get('/users', adminOnly, (_q, res) => res.json(db.prepare('SELECT id,username,full_name,role FROM users ORDER BY id').all()));
api.post('/users', adminOnly, h((req, res) => {
  const username = cleanUser(req.body.username);
  const { full_name, role = 'staff' } = req.body;
  if (!full_name?.trim()) throw fail("Enter the person's name");
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw fail('Username: 3 to 30 letters, numbers, dot, dash or underscore');
  if (!['admin', 'manager', 'staff'].includes(role)) throw fail('Pick a valid role');
  checkNewPassword(req.body.password);
  try { db.prepare('INSERT INTO users (username,password_hash,full_name,role) VALUES (?,?,?,?)').run(username, hashPassword(req.body.password), full_name.trim(), role); }
  catch { throw fail('That username is already taken'); }
  res.json({ ok: true });
}));
const lastAdminGuard = (u, newRole) => {
  if (u.role === 'admin' && newRole !== 'admin' && db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin'").get().c <= 1)
    throw fail('There must be at least one admin');
};
api.put('/users/:id', adminOnly, h((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) throw fail('User not found', 404);
  const role = req.body.role || u.role;
  if (!['admin', 'manager', 'staff'].includes(role)) throw fail('Pick a valid role');
  lastAdminGuard(u, role);
  db.transaction(() => {
    db.prepare('UPDATE users SET role=?, full_name=? WHERE id=?').run(role, (req.body.full_name || u.full_name).trim(), u.id);
    if (req.body.password) { // admin resets someone's password
      checkNewPassword(req.body.password);
      db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(req.body.password), u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    }
  })();
  res.json({ ok: true });
}));
api.delete('/users/:id', adminOnly, h((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) throw fail('User not found', 404);
  if (u.id === req.user.id) throw fail("You can't delete your own account");
  lastAdminGuard(u, 'none');
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  res.json({ ok: true });
}));

/* ================= CATEGORIES & PRODUCTS ================= */
api.get('/categories', (_q, res) => res.json(db.prepare('SELECT * FROM categories ORDER BY name').all()));
api.post('/categories', h((req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) throw fail('Category name is required');
  db.prepare('INSERT OR IGNORE INTO categories (name) VALUES (?)').run(name);
  res.json(db.prepare('SELECT * FROM categories WHERE name=?').get(name));
}));

api.delete('/categories/:id', (req, res) => { db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id); res.json({ ok: true }); });

/* ---- units ---- */
api.get('/units', (_q, res) => res.json(db.prepare('SELECT * FROM units ORDER BY name').all()));
api.post('/units', h((req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) throw fail('Unit name is required');
  db.prepare('INSERT OR IGNORE INTO units (name) VALUES (?)').run(name);
  res.json(db.prepare('SELECT * FROM units WHERE name=?').get(name));
}));
api.delete('/units/:id', (req, res) => { db.prepare('DELETE FROM units WHERE id=?').run(req.params.id); res.json({ ok: true }); });

/* ---- suppliers ---- */
api.get('/suppliers', (_q, res) => res.json(db.prepare('SELECT * FROM suppliers ORDER BY name').all()));
api.post('/suppliers', h((req, res) => {
  const { name, phone, address } = req.body;
  if (!name?.trim()) throw fail('Supplier name is required');
  const r = db.prepare('INSERT INTO suppliers (name,phone,address) VALUES (?,?,?)').run(name.trim(), phone || null, address || null);
  res.json({ id: r.lastInsertRowid });
}));
api.put('/suppliers/:id', h((req, res) => {
  const { name, phone, address } = req.body;
  if (!name?.trim()) throw fail('Supplier name is required');
  db.prepare('UPDATE suppliers SET name=?,phone=?,address=? WHERE id=?').run(name.trim(), phone || null, address || null, req.params.id);
  res.json({ ok: true });
}));
api.delete('/suppliers/:id', (req, res) => { db.prepare('DELETE FROM suppliers WHERE id=?').run(req.params.id); res.json({ ok: true }); });

api.get('/products', (req, res) => {
  const q = `%${req.query.q || ''}%`;
  res.json(db.prepare(`
    SELECT p.*, c.name AS category_name, s.name AS supplier_name FROM products p
    LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN suppliers s ON s.id=p.supplier_id
    WHERE p.is_active=1 AND (p.name LIKE ? OR p.barcode LIKE ?) ORDER BY p.name`).all(q, q));
});

const productFields = (b) => {
  if (!b.name?.trim()) throw fail('Product name is required');
  return {
    barcode: (b.barcode || '').trim() || 'P' + Date.now().toString().slice(-9),
    name: b.name.trim(), category_id: b.category_id || null, supplier_id: b.supplier_id || null, unit: b.unit || '',
    purchase_price: +b.purchase_price || 0, selling_price: +b.selling_price || 0,
    stock_quantity: +b.stock_quantity || 0, min_stock: +b.min_stock || 0,
  };
};
api.post('/products', h((req, res) => {
  const p = productFields(req.body);
  try {
    const r = db.prepare(`INSERT INTO products (barcode,name,category_id,supplier_id,unit,purchase_price,selling_price,stock_quantity,min_stock)
      VALUES (@barcode,@name,@category_id,@supplier_id,@unit,@purchase_price,@selling_price,@stock_quantity,@min_stock)`).run(p);
    res.json({ id: r.lastInsertRowid });
  } catch { throw fail('That barcode already exists'); }
}));
api.put('/products/:id', h((req, res) => {
  const p = productFields(req.body);
  try {
    db.prepare(`UPDATE products SET barcode=@barcode,name=@name,category_id=@category_id,supplier_id=@supplier_id,unit=@unit,purchase_price=@purchase_price,
      selling_price=@selling_price,stock_quantity=@stock_quantity,min_stock=@min_stock WHERE id=@id`).run({ ...p, id: req.params.id });
  } catch { throw fail('That barcode already exists'); }
  res.json({ ok: true });
}));
api.delete('/products/:id', (req, res) => {
  // soft delete keeps old invoices intact; free the barcode for reuse
  db.prepare("UPDATE products SET is_active=0, barcode = barcode || '~del' || id WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

/* ================= CUSTOMERS ================= */
api.get('/customers', (req, res) => {
  const q = `%${req.query.q || ''}%`;
  res.json(db.prepare(`
    SELECT c.*, COALESCE((SELECT SUM(grand_total) FROM sales WHERE customer_id=c.id),0) AS total_spent,
                COALESCE((SELECT SUM(due_amount)  FROM sales WHERE customer_id=c.id),0) AS due
    FROM customers c WHERE c.name LIKE ? OR c.phone LIKE ? OR c.customer_code LIKE ? ORDER BY c.name`).all(q, q, q));
});
api.get('/customers/:id', h((req, res) => {
  const c = db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id);
  if (!c) throw fail('Customer not found', 404);
  c.sales = db.prepare('SELECT id,invoice_no,grand_total,due_amount,payment_status,created_at FROM sales WHERE customer_id=? ORDER BY id DESC').all(c.id);
  res.json(c);
}));
api.post('/customers', h((req, res) => {
  const { name, phone, email, address } = req.body;
  if (!name?.trim() || !phone?.trim()) throw fail('Name and phone are required');
  const ph = normPhone(phone);
  if (ph.length < 10) throw fail('Enter a valid 10-digit phone number');
  const dup = findCustomerByPhone(ph);
  if (dup) throw fail(`${dup.name} (${dup.customer_code}) already uses this phone number`);
  const code = nextNo('CUST', 'customers', 'customer_code');
  const r = db.prepare('INSERT INTO customers (customer_code,name,phone,email,address) VALUES (?,?,?,?,?)')
    .run(code, name.trim(), ph, email || null, address || null);
  res.json({ id: r.lastInsertRowid, customer_code: code });
}));
api.put('/customers/:id', h((req, res) => {
  const { name, phone, email, address } = req.body;
  if (!name?.trim() || !phone?.trim()) throw fail('Name and phone are required');
  const cur = db.prepare('SELECT phone FROM customers WHERE id=?').get(req.params.id);
  let newPhone = phone.trim();
  if (cur && normPhone(cur.phone) !== normPhone(newPhone)) {   // phone was changed: check it
    const ph = normPhone(newPhone);
    if (ph.length < 10) throw fail('Enter a valid 10-digit phone number');
    const dup = findCustomerByPhone(ph);
    if (dup && String(dup.id) !== String(req.params.id)) throw fail(`${dup.name} (${dup.customer_code}) already uses this phone number`);
    newPhone = ph;
  }
  db.prepare('UPDATE customers SET name=?,phone=?,email=?,address=? WHERE id=?').run(name.trim(), newPhone, email || null, address || null, req.params.id);
  res.json({ ok: true });
}));
api.delete('/customers/:id', h((req, res) => {
  if (db.prepare('SELECT COUNT(*) c FROM sales WHERE customer_id=?').get(req.params.id).c)
    throw fail('This customer has bills, so it cannot be deleted');
  db.prepare('DELETE FROM customers WHERE id=?').run(req.params.id);
  res.json({ ok: true });
}));

/* ================= SALES / BILLING ================= */
api.post('/sales', h((req, res) => {
  const { customer_id, items = [], payment_method = 'cash' } = req.body;
  if (!items.length) throw fail('Add at least one item');
  const settings = getSettings();

  const id = db.transaction(() => {
    // every bill needs a customer phone number: reuse the customer if the phone is known, otherwise save a new customer
    let cust = customer_id ? db.prepare('SELECT * FROM customers WHERE id=?').get(customer_id) : null;
    if (!cust) {
      const ph = normPhone(req.body.customer_phone);
      if (ph.length < 10) throw fail('Customer phone number is required (10 digits)');
      cust = findCustomerByPhone(ph);
      if (!cust) {
        const code = nextNo('CUST', 'customers', 'customer_code');
        const nm = req.body.customer_name?.trim() || ph;
        const r = db.prepare('INSERT INTO customers (customer_code,name,phone) VALUES (?,?,?)').run(code, nm, ph);
        cust = db.prepare('SELECT * FROM customers WHERE id=?').get(r.lastInsertRowid);
      }
    }
    const name = cust.name, phone = cust.phone;

    const lines = items.map((it) => {
      const p = db.prepare('SELECT * FROM products WHERE id=? AND is_active=1').get(it.product_id);
      const qty = +it.quantity;
      if (!p) throw fail('A product in the cart no longer exists');
      if (!(qty > 0)) throw fail(`Enter a quantity for ${p.name}`);
      if (qty > p.stock_quantity) throw fail(`Only ${p.stock_quantity} of ${p.name} in stock`);
      const price = it.unit_price !== undefined && it.unit_price !== '' ? +it.unit_price : p.selling_price;
      return { p, qty, price, total: round2(qty * price) };
    });

    const subtotal = round2(lines.reduce((s, l) => s + l.total, 0));
    const discount = Math.min(Math.max(+req.body.discount || 0, 0), subtotal);
    const tax = round2(((subtotal - discount) * (+settings.tax_rate || 0)) / 100);
    const grand = round2(subtotal - discount + tax);
    const paid = req.body.paid_amount === undefined || req.body.paid_amount === '' ? grand : Math.min(Math.max(+req.body.paid_amount, 0), grand);
    const due = round2(grand - paid);
    const status = due <= 0 ? 'paid' : paid > 0 ? 'partial' : 'pending';

    const sale = db.prepare(`INSERT INTO sales (invoice_no,customer_id,customer_name,customer_phone,subtotal,discount,tax,grand_total,
      paid_amount,due_amount,payment_method,payment_status,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(nextNo('INV', 'sales', 'invoice_no'), cust.id, name, phone, subtotal, discount, tax, grand, paid, due, payment_method, status, req.user.id);

    const addItem = db.prepare('INSERT INTO sale_items (sale_id,product_id,product_name,quantity,unit_price,cost_price,total_price) VALUES (?,?,?,?,?,?,?)');
    const cut = db.prepare('UPDATE products SET stock_quantity = stock_quantity - ? WHERE id=?');
    lines.forEach((l) => { addItem.run(sale.lastInsertRowid, l.p.id, l.p.name, l.qty, l.price, l.p.purchase_price, l.total); cut.run(l.qty, l.p.id); });
    if (paid > 0) db.prepare('INSERT INTO payments (sale_id,amount,method) VALUES (?,?,?)').run(sale.lastInsertRowid, paid, payment_method);
    return sale.lastInsertRowid;
  })();
  res.json(loadSale(id));
}));

function loadSale(id) {
  const s = db.prepare('SELECT * FROM sales WHERE id=?').get(id);
  if (!s) throw fail('Bill not found', 404);
  s.items = db.prepare(`SELECT si.*, COALESCE((SELECT SUM(quantity) FROM return_items WHERE sale_item_id=si.id),0) AS returned_qty
                        FROM sale_items si WHERE sale_id=?`).all(id);
  s.payments = db.prepare('SELECT * FROM payments WHERE sale_id=? ORDER BY id').all(id);
  return s;
}

api.get('/sales', (req, res) => {
  const { q = '', status = '', from = '', to = '' } = req.query;
  const like = `%${q}%`;
  res.json(db.prepare(`
    SELECT * FROM sales WHERE (invoice_no LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)
      AND (? = '' OR payment_status = ?) AND (? = '' OR date(created_at) >= ?) AND (? = '' OR date(created_at) <= ?)
    ORDER BY id DESC LIMIT 300`).all(like, like, like, status, status, from, from, to, to));
});
api.get('/sales/:id', h((req, res) => res.json(loadSale(req.params.id))));

api.post('/sales/:id/pay', h((req, res) => {
  const s = db.prepare('SELECT * FROM sales WHERE id=?').get(req.params.id);
  if (!s) throw fail('Bill not found', 404);
  const amt = Math.min(round2(req.body.amount), s.due_amount);
  if (!(amt > 0)) throw fail('Enter a valid amount');
  db.transaction(() => {
    const paid = round2(s.paid_amount + amt), due = round2(s.due_amount - amt);
    db.prepare('UPDATE sales SET paid_amount=?, due_amount=?, payment_status=? WHERE id=?').run(paid, due, due <= 0 ? 'paid' : 'partial', s.id);
    db.prepare('INSERT INTO payments (sale_id,amount,method) VALUES (?,?,?)').run(s.id, amt, req.body.method || 'cash');
  })();
  res.json(loadSale(s.id));
}));

/* ================= RETURNS ================= */
api.get('/returns', (_q, res) => res.json(db.prepare('SELECT * FROM returns ORDER BY id DESC LIMIT 300').all()));

api.post('/returns', h((req, res) => {
  const { sale_id, reason = '', items = [] } = req.body;
  const sale = loadSale(sale_id);
  const picked = items.filter((i) => +i.quantity > 0);
  if (!picked.length) throw fail('Choose at least one item to return');

  const id = db.transaction(() => {
    const ratio = sale.subtotal > 0 ? sale.grand_total / sale.subtotal : 1; // spreads discount + tax across items
    const lines = picked.map((i) => {
      const si = sale.items.find((x) => x.id === i.sale_item_id);
      if (!si) throw fail('Item is not on this bill');
      const qty = +i.quantity;
      if (qty > si.quantity - si.returned_qty) throw fail(`Only ${si.quantity - si.returned_qty} of ${si.product_name} can still be returned`);
      return { si, qty, total: round2(qty * si.unit_price * ratio) };
    });
    const refund = round2(lines.reduce((s, l) => s + l.total, 0));
    const toDue = Math.min(sale.due_amount, refund);

    const r = db.prepare('INSERT INTO returns (return_no,sale_id,invoice_no,customer_name,reason,refund_amount,applied_to_due,created_by) VALUES (?,?,?,?,?,?,?,?)')
      .run(nextNo('RET', 'returns', 'return_no'), sale.id, sale.invoice_no, sale.customer_name, reason, refund, toDue, req.user.id);
    const add = db.prepare('INSERT INTO return_items (return_id,sale_item_id,product_id,product_name,quantity,unit_price,total_price) VALUES (?,?,?,?,?,?,?)');
    const back = db.prepare('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id=?');
    lines.forEach((l) => { add.run(r.lastInsertRowid, l.si.id, l.si.product_id, l.si.product_name, l.qty, l.si.unit_price, l.total); back.run(l.qty, l.si.product_id); });

    if (toDue > 0) {
      const due = round2(sale.due_amount - toDue);
      db.prepare('UPDATE sales SET due_amount=?, payment_status=? WHERE id=?').run(due, due <= 0 ? 'paid' : sale.paid_amount > 0 ? 'partial' : 'pending', sale.id);
    }
    return r.lastInsertRowid;
  })();
  res.json(db.prepare('SELECT * FROM returns WHERE id=?').get(id));
}));

/* ================= EXPENSES ================= */
api.get('/expenses', (req, res) => {
  const { from = '', to = '' } = req.query;
  res.json(db.prepare(`SELECT * FROM expenses WHERE (?='' OR expense_date>=?) AND (?='' OR expense_date<=?) ORDER BY expense_date DESC, id DESC`).all(from, from, to, to));
});
api.post('/expenses', h((req, res) => {
  const { amount, category, description = '', expense_date, payment_method = 'cash' } = req.body;
  if (!(+amount > 0) || !category) throw fail('Amount and category are required');
  db.prepare('INSERT INTO expenses (amount,category,description,expense_date,payment_method,created_by) VALUES (?,?,?,?,?,?)')
    .run(+amount, category, description, expense_date || today(), payment_method, req.user.id);
  res.json({ ok: true });
}));
api.delete('/expenses/:id', (req, res) => { db.prepare('DELETE FROM expenses WHERE id=?').run(req.params.id); res.json({ ok: true }); });

/* ================= ALERTS (low stock) ================= */
api.get('/alerts', (_q, res) => {
  const items = db.prepare(`SELECT id,name,barcode,unit,stock_quantity,min_stock FROM products
                            WHERE is_active=1 AND stock_quantity<=min_stock ORDER BY stock_quantity, name`).all();
  res.json({ count: items.length, out: items.filter((p) => p.stock_quantity <= 0).length, items });
});

/* ================= DUES ================= */
const OVERDUE_DAYS = 30;
// bills with a due amount, grouped per customer (registered customers by id, others by phone/name)
const GROUP_KEY = "COALESCE('c'||customer_id, 'p'||COALESCE(NULLIF(customer_phone,''), customer_name))";

api.get('/dues', (_q, res) => {
  const rows = db.prepare(`
    SELECT ${GROUP_KEY} AS gkey, customer_id, MAX(customer_name) AS name, MAX(customer_phone) AS phone,
           ROUND(SUM(due_amount),2) AS due, COUNT(*) AS bills, MIN(created_at) AS oldest,
           CAST(julianday('now','localtime') - julianday(MIN(created_at)) AS INTEGER) AS days
    FROM sales WHERE due_amount>0 GROUP BY gkey ORDER BY due DESC`).all();
  const m = "strftime('%Y-%m', 'now','localtime')";
  // a "collection" is any payment after the first one on a bill (the first is paid at billing time)
  const later = 'p.id NOT IN (SELECT MIN(id) FROM payments GROUP BY sale_id)';
  const collected = db.prepare(`SELECT COALESCE(SUM(p.amount),0) t FROM payments p WHERE ${later} AND strftime('%Y-%m',p.created_at)=${m}`).get().t;
  const recent = db.prepare(`SELECT p.id, p.amount, p.method, p.created_at, s.invoice_no, s.customer_name
                             FROM payments p JOIN sales s ON s.id=p.sale_id WHERE ${later} ORDER BY p.id DESC LIMIT 10`).all();
  const overdue = rows.filter((r) => r.days >= OVERDUE_DAYS);
  res.json({
    overdue_days: OVERDUE_DAYS,
    summary: {
      total: round2(rows.reduce((s, r) => s + r.due, 0)), customers: rows.length,
      overdue_amount: round2(overdue.reduce((s, r) => s + r.due, 0)), overdue_count: overdue.length,
      collected_month: round2(collected),
    },
    rows, recent,
  });
});

// bills of one customer that still have a due amount (oldest first)
api.get('/dues/bills', h((req, res) => {
  const { customer_id = '', phone = '', name = '' } = req.query;
  res.json(dueBills(customer_id, phone, name));
}));
function dueBills(customer_id, phone, name) {
  if (customer_id) return db.prepare('SELECT id,invoice_no,grand_total,due_amount,created_at FROM sales WHERE due_amount>0 AND customer_id=? ORDER BY id').all(customer_id);
  return db.prepare(`SELECT id,invoice_no,grand_total,due_amount,created_at FROM sales
    WHERE due_amount>0 AND customer_id IS NULL AND (? <> '' AND customer_phone=? OR ? = '' AND customer_name=?) ORDER BY id`).all(phone, phone, phone, name);
}

// take a payment from a customer and settle their oldest bills first
api.post('/dues/collect', h((req, res) => {
  const { customer_id, phone = '', name = '', method = 'cash' } = req.body;
  const bills = dueBills(customer_id || '', phone, name);
  const totalDue = round2(bills.reduce((s, b) => s + b.due_amount, 0));
  if (!bills.length) throw fail('This customer has no pending dues');
  let left = Math.min(round2(req.body.amount), totalDue);
  if (!(left > 0)) throw fail('Enter a valid amount');
  const taken = left;
  db.transaction(() => {
    for (const b of bills) {
      if (left <= 0) break;
      const amt = Math.min(left, b.due_amount);
      const s = db.prepare('SELECT paid_amount FROM sales WHERE id=?').get(b.id);
      const due = round2(b.due_amount - amt);
      db.prepare('UPDATE sales SET paid_amount=?, due_amount=?, payment_status=? WHERE id=?').run(round2(s.paid_amount + amt), due, due <= 0 ? 'paid' : 'partial', b.id);
      db.prepare('INSERT INTO payments (sale_id,amount,method) VALUES (?,?,?)').run(b.id, amt, method);
      left = round2(left - amt);
    }
  })();
  res.json({ collected: taken, remaining: round2(totalDue - taken) });
}));

/* ================= DASHBOARD ================= */
api.get('/dashboard', (_q, res) => {
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const m = "strftime('%Y-%m', 'now','localtime')";

  const todaySales = one("SELECT COUNT(*) c, COALESCE(SUM(grand_total),0) t FROM sales WHERE date(created_at)=date('now','localtime')");
  const monthSales = one(`SELECT COUNT(*) c, COALESCE(SUM(grand_total),0) t, COALESCE(SUM(discount),0) d FROM sales WHERE strftime('%Y-%m',created_at)=${m}`);
  const monthReturns = one(`SELECT COALESCE(SUM(refund_amount),0) t FROM returns WHERE strftime('%Y-%m',created_at)=${m}`).t;
  const margin = one(`SELECT COALESCE(SUM(si.total_price - si.quantity*si.cost_price),0) g FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE strftime('%Y-%m',s.created_at)=${m}`).g;
  const expenses = one(`SELECT COALESCE(SUM(amount),0) t FROM expenses WHERE strftime('%Y-%m',expense_date)=${m}`).t;

  res.json({
    today: { count: todaySales.c, total: todaySales.t },
    month: { count: monthSales.c, total: round2(monthSales.t - monthReturns), returns: monthReturns,
             gross_profit: round2(margin - monthSales.d), expenses },
    dues: one("SELECT COALESCE(SUM(due_amount),0) amount, COUNT(*) count FROM sales WHERE due_amount>0"),
    stock_value: one('SELECT COALESCE(SUM(stock_quantity*purchase_price),0) v FROM products WHERE is_active=1').v,
    customers: one('SELECT COUNT(*) c FROM customers').c,
    low_stock: all('SELECT id,name,stock_quantity,min_stock,unit FROM products WHERE is_active=1 AND stock_quantity<=min_stock ORDER BY stock_quantity LIMIT 8'),
    recent: all('SELECT id,invoice_no,customer_name,grand_total,payment_status,created_at FROM sales ORDER BY id DESC LIMIT 6'),
    methods: all(`SELECT method, SUM(amount) total FROM payments WHERE strftime('%Y-%m',created_at)=${m} GROUP BY method`),
    top_products: all(`SELECT si.product_name name, SUM(si.quantity) qty, SUM(si.total_price) total FROM sale_items si JOIN sales s ON s.id=si.sale_id
                       WHERE strftime('%Y-%m',s.created_at)=${m} GROUP BY si.product_name ORDER BY total DESC LIMIT 5`),
    categories: all(`SELECT COALESCE(c.name,'Uncategorized') name, SUM(si.total_price) total FROM sale_items si
                     JOIN sales s ON s.id=si.sale_id LEFT JOIN products p ON p.id=si.product_id LEFT JOIN categories c ON c.id=p.category_id
                     WHERE strftime('%Y-%m',s.created_at)=${m} GROUP BY 1 ORDER BY total DESC LIMIT 6`),
    last30: all(`WITH RECURSIVE d(day,n) AS (SELECT date('now','localtime','-29 days'),1 UNION ALL SELECT date(day,'+1 day'),n+1 FROM d WHERE n<30)
                SELECT day, COALESCE((SELECT SUM(grand_total) FROM sales WHERE date(created_at)=day),0) total FROM d`),
  });
});

/* ================= SERVE ================= */
app.use('/api', api);
app.use('/api', (_q, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, _req, res, _next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong on the server' });
});

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_q, res) => res.sendFile(path.join(dist, 'index.html')));
}

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
  console.log(`\n  Retail Manager running → http://localhost:${PORT}`);
  console.log(`  Data is saved in ${DB_FILE}\n`);
  if (!process.env.NO_OPEN && fs.existsSync(dist)) {   // only open the browser when there is a built app to show
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open';
    exec(`${cmd} http://localhost:${PORT}`, () => {});
  }
});

// close the database cleanly when the program stops
let stopping = false;
const shutdown = () => {
  if (stopping) return; stopping = true;
  server.close();
  try { db.pragma('wal_checkpoint(TRUNCATE)'); db.close(); } catch { /* already closed */ }
  process.exit(0);
};
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
// Builds the app and creates release/retail-manager-v<version>.zip (dist + server + package.json)
// Upload that zip anywhere with a direct https link, then publish it from the admin panel.
// Bump "version" in package.json BEFORE running this.
import { execSync, execFileSync } from 'child_process';
import fs from 'fs';
import crypto from 'crypto';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
execSync('npx vite build', { stdio: 'inherit' });
fs.mkdirSync('release', { recursive: true });
const out = `release/retail-manager-v${version}.zip`;
fs.rmSync(out, { force: true });
const items = ['dist', 'server', 'package.json'];
try { execFileSync('tar', ['-a', '-cf', out, ...items], { stdio: 'ignore' }); }   // Windows 10+ / macOS
catch { execFileSync('zip', ['-qr', out, ...items]); }                             // Linux
const buf = fs.readFileSync(out);
console.log(`\nCreated ${out} (${(buf.length / 1048576).toFixed(1)} MB)`);
console.log(`Version : ${version}`);
console.log(`SHA-256 : ${crypto.createHash('sha256').update(buf).digest('hex')}\n`);

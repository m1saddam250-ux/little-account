import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const candidates = [
  ['node_modules/lucide/dist/umd/lucide.min.js', 'www/vendor/lucide.min.js'],
  ['node_modules/sql.js/dist/sql-wasm.js', 'www/vendor/sql-wasm.js'],
  ['node_modules/sql.js/dist/sql-wasm.wasm', 'www/vendor/sql-wasm.wasm'],
  ['node_modules/@supabase/supabase-js/dist/umd/supabase.js', 'www/vendor/supabase.js'],
  ['node_modules/qrcode/build/qrcode.min.js', 'www/vendor/qrcode.min.js'],
  ['node_modules/jsqr/dist/jsQR.js', 'www/vendor/jsQR.js']
];
for (const [src, dst] of candidates) {
  if (!fs.existsSync(src)) { console.warn(`Asset not found yet: ${src}`); continue; }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

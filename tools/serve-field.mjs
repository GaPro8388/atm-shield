// Local review server. No backend, uploads, database endpoint or directory listing.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeCassetteSetup } from '../field-model.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const prefix = '/atm-shield/';
const files = new Set([
  'index.html','styles.css','app.js','core.js','data.js','db.js','sw.js',
  'ocr-parser.js','ocr-ui.js','authorization-layout.js','document-engine.js','ocr.css',
  'field.html','field.css','field-app.js','field-model.js','field-store.js',
  'icon.svg','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png'
]);
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json', '.wasm':'application/wasm', '.gz':'application/gzip' };
const ocrAsset = /^vendor\/ocr\/(?:tesseract\.min\.js|worker\.min\.js|core\/tesseract-core(?:-simd)?(?:-lstm)?\.wasm(?:\.js)?|lang\/(?:eng|vie)\.traineddata\.gz)$/;
const port = Number(process.env.ATM_SHIELD_PREVIEW_PORT || 8787);

createServer(async (request, response) => {
  try {
    if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405).end();return; }
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path === '/') { response.writeHead(302, { Location:prefix+'field.html' }).end();return; }
    const file = path.startsWith(prefix) ? path.slice(prefix.length) || 'index.html' : '';
    if (!files.has(file) && !ocrAsset.test(file)) { response.writeHead(404).end('Not found');return; }
    const absolute = resolve(root, file);
    if (file === 'field.html') {
      let html = await readFile(absolute,'utf8');
      // Optional private presets never enter the repository or public artifact.
      // They are embedded only by this 127.0.0.1 review server, not fetched/uploaded.
      try {
        const presets = JSON.parse(await readFile(resolve(root,'.qa/authorization-presets.local.json'),'utf8'));
        const amounts = [...new Set((presets.amounts || []).filter(n => Number.isSafeInteger(n) && n > 0 && n <= 1e12))];
        let cassetteSetup;
        try { cassetteSetup=normalizeCassetteSetup(presets.cassetteSetup); } catch { /* Amounts alone remain valid. */ }
        const json = JSON.stringify({ amounts, cassetteSetup }).replace(/</g,'\\u003c');
        html = html.replace('</head>',`<script type="application/json" id="field-local-presets">${json}</script></head>`);
      } catch { /* No local catalog is a valid public-demo state. */ }
      const body = Buffer.from(html);
      response.writeHead(200, { 'Content-Type':types['.html'], 'Content-Length':body.length, 'Cache-Control':'no-store' });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }
    const info = await stat(absolute);
    response.writeHead(200, { 'Content-Type':types[extname(file)] || 'application/octet-stream', 'Content-Length':info.size, 'Cache-Control':'no-cache' });
    if (request.method === 'HEAD') response.end();else createReadStream(absolute).pipe(response);
  } catch { response.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Field preview: http://127.0.0.1:${port}${prefix}field.html`));

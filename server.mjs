import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMarketAndGroupSor } from './sor-core/marketAndGroupSor.mjs';
import { createP1Engine } from './soi-engine/p1Engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3457;

const sor = createMarketAndGroupSor();
const engine = createP1Engine(sor);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (url.pathname === '/api/state' && req.method === 'GET') {
      return sendJson(res, 200, engine.getState());
    }

    if (url.pathname === '/api/scenario' && req.method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, engine.updateScenario(body));
    }

    if (url.pathname === '/api/proposals/generate' && req.method === 'POST') {
      return sendJson(res, 200, engine.generateProposal());
    }

    if (url.pathname === '/api/proposals/review' && req.method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, engine.reviewProposal(body));
    }

    if (url.pathname === '/api/shadow-settle/run' && req.method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, engine.runShadowSettlementPreAudit(body));
    }

    if (url.pathname === '/api/assistant/query' && req.method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, engine.queryAssistant(body));
    }

    let reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
    const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(PUBLIC_DIR, safePath);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }

    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    sendJson(res, 400, { error: err.message || '请求处理失败' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`四川华能能源销售 AI 原生平台（P1 原型）已启动: http://127.0.0.1:${PORT}`);
});

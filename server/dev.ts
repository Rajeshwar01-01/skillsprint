import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createApp } from './app.ts';
import { MemoryStore } from './store.ts';
import { GithubOAuth } from './providers.ts';
if (existsSync('.env')) { for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) { const match = /^([A-Z_]+)=(.*)$/.exec(line); if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, ''); } }
const store = new MemoryStore();
const stateFile = '.local/preview-state.json';
if (existsSync(stateFile)) { try { const saved = JSON.parse(readFileSync(stateFile, 'utf8')); store.records = new Map(saved); } catch { console.warn('Could not restore local preview state.'); } }
const app = createApp({ store, github: new GithubOAuth(), config: { origin: process.env.APP_ORIGIN || 'http://127.0.0.1:5173', production: false, demo: process.env.DEMO_MODE !== '0', maxAiJobs: 0, adminId: process.env.ADMIN_GITHUB_ID || '325494810' } });
let saving = Promise.resolve();
createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = []; let size = 0; for await (const chunk of req) { size += chunk.length; if (size > 16000) { res.writeHead(413); res.end(); return; } chunks.push(chunk); }
    const method = req.method || 'GET'; const request = new Request('http://127.0.0.1:8787' + req.url, { method, headers: req.headers as HeadersInit, ...(method === 'GET' || method === 'HEAD' ? {} : { body: Buffer.concat(chunks) }) });
    const result = await app(request, req.socket.remoteAddress || 'local');
    res.statusCode = result.status; result.headers.forEach((value, key) => { if (key !== 'set-cookie') res.setHeader(key, value); });
    const setCookies = result.headers.getSetCookie(); if (setCookies.length) res.setHeader('set-cookie', setCookies);
    res.end(Buffer.from(await result.arrayBuffer()));
    const snapshot = JSON.stringify([...store.records]); saving = saving.then(async () => { await mkdir('.local', { recursive: true }); await writeFile(stateFile, snapshot); }).catch(() => { console.error('Could not save local preview state.'); });
  } catch { res.writeHead(500); res.end('Local preview error'); }
}).listen(8787, '127.0.0.1', () => console.log('SkillSprint API: http://127.0.0.1:8787 (local preview mode)'));

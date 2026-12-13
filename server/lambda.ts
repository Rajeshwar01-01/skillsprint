import { createApp } from './app.ts';
import { DynamoStore } from './store.ts';
import { BedrockVideo, GithubOAuth } from './providers.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
const security = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob: https://*.s3.amazonaws.com https://*.s3.us-east-1.amazonaws.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'"
};
// Only serve entries emitted by the frontend build. Never open a request path.
const assets = new Map<string, { type: string; plain: string; gzip: string }>();
if (process.env.SERVE_FRONTEND === 'true') {
  const directory = join(__dirname, 'public');
  const manifest: Record<string, string> = JSON.parse(readFileSync(join(__dirname, 'manifest.json'), 'utf8'));
  for (const [file, type] of Object.entries(manifest)) {
    const bytes = readFileSync(join(directory, file));
    assets.set('/' + file, { type, plain: bytes.toString('base64'), gzip: gzipSync(bytes).toString('base64') });
  }
}
if (!process.env.DATA_TABLE || !process.env.APP_ORIGIN) throw new Error('DATA_TABLE and APP_ORIGIN are required.');
const app = createApp({ store: new DynamoStore(process.env.DATA_TABLE), github: new GithubOAuth(), video: process.env.VIDEO_BUCKET ? new BedrockVideo(process.env.VIDEO_BUCKET, process.env.BEDROCK_VIDEO_MODEL_ID || 'amazon.nova-reel-v1:1') : undefined, config: { origin: process.env.APP_ORIGIN, production: true, demo: false, maxAiJobs: Number(process.env.MAX_AI_JOBS_PER_DAY || 0), adminId: process.env.ADMIN_GITHUB_ID || '' } });
type Event = { rawPath: string; rawQueryString?: string; headers: Record<string, string>; cookies?: string[]; body?: string; isBase64Encoded?: boolean; requestContext: { http: { method: string; sourceIp: string } } };
export async function handler(event: Event) {
  const method = event.requestContext.http.method;
  if (!event.rawPath.startsWith('/api/')) {
    const file = event.rawPath === '/' ? '/index.html' : event.rawPath;
    const entry = assets.get(file);
    if (!entry || !['GET', 'HEAD'].includes(method)) return { statusCode: 404, headers: security, body: 'Not found' };
    const gzip = (event.headers['accept-encoding'] || '').split(',').some(value => value.trim() === 'gzip');
    return {
      statusCode: 200, isBase64Encoded: true,
      headers: { ...security, 'content-type': entry.type, vary: 'Accept-Encoding',
        'cache-control': file.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        ...(gzip ? { 'content-encoding': 'gzip' } : {}) },
      body: method === 'HEAD' ? '' : gzip ? entry.gzip : entry.plain
    };
  }
  const headers = { ...event.headers, ...(event.cookies?.length ? { cookie: event.cookies.join('; ') } : {}) };
  const request = new Request(process.env.APP_ORIGIN + event.rawPath + (event.rawQueryString ? '?' + event.rawQueryString : ''), { method, headers, ...(method === 'GET' || method === 'HEAD' ? {} : { body: event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : '' }) });
  const result = await app(request, event.requestContext.http.sourceIp);
  const responseHeaders: Record<string, string> = {}; result.headers.forEach((value, key) => { if (key !== 'set-cookie') responseHeaders[key] = value; });
  return { statusCode: result.status, headers: { ...security, ...responseHeaders }, cookies: result.headers.getSetCookie(), body: await result.text(), isBase64Encoded: false };
}

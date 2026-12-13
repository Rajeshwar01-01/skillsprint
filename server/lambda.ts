import { createApp } from './app.ts';
import { DynamoStore } from './store.ts';
import { BedrockVideo, GithubOAuth } from './providers.ts';
if (!process.env.DATA_TABLE || !process.env.APP_ORIGIN) throw new Error('DATA_TABLE and APP_ORIGIN are required.');
const app = createApp({ store: new DynamoStore(process.env.DATA_TABLE), github: new GithubOAuth(), video: process.env.VIDEO_BUCKET ? new BedrockVideo(process.env.VIDEO_BUCKET, process.env.BEDROCK_VIDEO_MODEL_ID || 'amazon.nova-reel-v1:1') : undefined, config: { origin: process.env.APP_ORIGIN, production: true, demo: false, maxAiJobs: Number(process.env.MAX_AI_JOBS_PER_DAY || 0), adminId: process.env.ADMIN_GITHUB_ID || '' } });
type Event = { rawPath: string; rawQueryString?: string; headers: Record<string, string>; cookies?: string[]; body?: string; isBase64Encoded?: boolean; requestContext: { http: { method: string; sourceIp: string } } };
export async function handler(event: Event) {
  const method = event.requestContext.http.method;
  const headers = { ...event.headers, ...(event.cookies?.length ? { cookie: event.cookies.join('; ') } : {}) };
  const request = new Request(process.env.APP_ORIGIN + event.rawPath + (event.rawQueryString ? '?' + event.rawQueryString : ''), { method, headers, ...(method === 'GET' || method === 'HEAD' ? {} : { body: event.body ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8') : '' }) });
  const result = await app(request, event.requestContext.http.sourceIp);
  const responseHeaders: Record<string, string> = {}; result.headers.forEach((value, key) => { if (key !== 'set-cookie') responseHeaders[key] = value; });
  return { statusCode: result.status, headers: responseHeaders, cookies: result.headers.getSetCookie(), body: await result.text(), isBase64Encoded: false };
}

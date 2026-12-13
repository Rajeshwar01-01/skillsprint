import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { lessons, publicLessons } from '../shared/curriculum.ts';
import type { Activity, Creation, Profile, Theme } from '../shared/types.ts';
import type { Store } from './store.ts';
import { storyboard, type GithubProvider, type GithubIdentity, type VideoProvider } from './providers.ts';

export type Config = { origin: string; production: boolean; demo: boolean; maxAiJobs: number; adminId: string; now?: () => number };
type Session = { userId: string; epoch: string; csrf: string; expiresAt: number };
type OAuthState = { verifier: string; expiresAt: number };
class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }
const themes: Theme[] = ['daylight', 'midnight', 'forest', 'violet'];
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const random = () => randomBytes(32).toString('base64url');
const equal = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
const cookies = (request: Request) => Object.fromEntries((request.headers.get('cookie') || '').split(';').map(part => { const index = part.indexOf('='); return [part.slice(0, index).trim(), part.slice(index + 1).trim()]; }).filter(([key]) => key));
function text(value: unknown, min: number, max: number, field: string) { if (typeof value !== 'string' || value.trim().length < min || value.length > max) throw new ApiError(400, field + ' must be ' + min + '–' + max + ' characters.'); return value.trim(); }
function uuid(value: unknown) { if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw new ApiError(400, 'Invalid request identifier.'); return value; }
export function createApp({ store, github, video, config }: { store: Store; github: GithubProvider; video?: VideoProvider; config: Config }) {
  const now = config.now || Date.now;
  const origin = new URL(config.origin).origin;
  const secure = origin.startsWith('https://');
  if (config.production && !secure) throw new Error('Production requires an HTTPS application origin.');
  const sessionCookie = secure ? '__Host-skillsprint' : 'skillsprint_dev';
  const stateCookie = secure ? '__Host-skillsprint_oauth' : 'skillsprint_oauth_dev';
  const iso = () => new Date(now()).toISOString();
  const cookie = (name: string, value: string, age: number) => name + '=' + value + '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' + age + (secure ? '; Secure' : '');
  const activity = (type: Activity['type'], label: string): Activity => ({ id: randomUUID(), type, label, at: iso() });
  const response = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers } });
  const redirect = (url: string, setCookie?: string) => new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store', ...(setCookie ? { 'Set-Cookie': setCookie } : {}) } });
  async function change(userId: string, update: (profile: Profile) => void): Promise<Profile> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const profile = await store.get<Profile>('USER#' + userId); if (!profile) throw new ApiError(401, 'Please sign in again.');
      const revision = profile.revision; update(profile); profile.revision = revision + 1;
      if (await store.put('USER#' + userId, profile, revision)) return profile;
    }
    throw new ApiError(409, 'Your progress changed in another tab. Please try again.');
  }
  async function ensureProfile(identity: GithubIdentity, demo = false) {
    const key = 'USER#' + identity.id; const existing = await store.get<Profile>(key);
    if (existing) return change(identity.id, profile => { profile.name = identity.name; profile.login = identity.login; profile.email = identity.email; profile.avatar = identity.avatar; });
    const profile: Profile = { ...identity, epoch: randomUUID(), verified: !demo, demo, createdAt: iso(), theme: 'daylight', completed: [], xp: 0, credits: 0, focusMinutes: 0, projects: [], creations: [], activity: [], revision: 0 };
    if (demo) { profile.completed = ['html-structure', 'html-forms']; profile.xp = 60; profile.credits = 4; profile.activity = [activity('lesson', 'Sample: built an accessible form'), activity('lesson', 'Sample: learned semantic HTML')]; }
    if (!await store.put(key, profile, 'absent')) return (await store.get<Profile>(key))!; return profile;
  }
  async function newSession(profile: Profile) {
    const id = random(); const session: Session = { userId: profile.id, epoch: profile.epoch, csrf: random(), expiresAt: Math.floor(now() / 1000) + 604800 };
    await store.put('SESSION#' + sha(id), session); return { session, setCookie: cookie(sessionCookie, id, 604800) };
  }
  async function authenticated(request: Request, mutate = false) {
    const id = cookies(request)[sessionCookie]; const session = id ? await store.get<Session>('SESSION#' + sha(id)) : undefined;
    if (!session || session.expiresAt <= now() / 1000) throw new ApiError(401, 'Sign in to continue your sprint.');
    const profile = await store.get<Profile>('USER#' + session.userId);
    if (!profile || profile.epoch !== session.epoch) throw new ApiError(401, 'Please sign in again.');
    if (mutate && (request.headers.get('origin') !== origin || !equal(request.headers.get('x-csrf-token') || '', session.csrf))) throw new ApiError(403, 'This request could not be verified. Reload the page and try again.');
    return { profile, session, sessionId: id };
  }
  async function body(request: Request) {
    if (!request.headers.get('content-type')?.startsWith('application/json')) throw new ApiError(415, 'Send this request as JSON.');
    const raw = await request.text(); if (Buffer.byteLength(raw) > 12000) throw new ApiError(413, 'This request is too large.');
    try { const value = JSON.parse(raw); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value as Record<string, unknown>; } catch { throw new ApiError(400, 'Check the request and try again.'); }
  }
  async function failCreation(userId: string, id: string, message: string) {
    return change(userId, profile => { const item = profile.creations.find(entry => entry.id === id); if (item && !item.refunded) { profile.credits += item.provider === 'canvas' ? 3 : 8; item.refunded = true; item.status = 'failed'; item.error = message; } });
  }
  return async function handle(request: Request, clientIp = 'local'): Promise<Response> {
    const url = new URL(request.url); const path = url.pathname;
    try {
      if (path === '/api/health') return response({ ok: true, app: 'SkillSprint' });
      if (request.method === 'GET' && path === '/api/config') {
        const settings = await github.settings().catch(() => undefined);
        return response({ githubReady: !!settings, demoEnabled: config.demo && !config.production, aiVideoEnabled: !!video && config.maxAiJobs > 0, canvasCost: 3, aiCost: 8 });
      }
      if (request.method === 'GET' && path === '/api/auth/github') {
        if (!await store.reserveQuota('LOGIN#' + sha(clientIp).slice(0, 16) + '#' + Math.floor(now() / 60000), 10, Math.floor(now() / 1000) + 3600)) throw new ApiError(429, 'Too many sign-in attempts. Please wait a minute.');
        const settings = await github.settings(); if (!settings) throw new ApiError(503, 'GitHub sign-in is being configured. Please try again later.');
        const state = random(); const verifier = random(); await store.put('OAUTH#' + sha(state), { verifier, expiresAt: Math.floor(now() / 1000) + 600 });
        const destination = new URL('https://github.com/login/oauth/authorize');
        destination.search = new URLSearchParams({ client_id: settings.clientId, redirect_uri: origin + '/api/auth/github/callback', scope: 'read:user user:email', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }).toString();
        return redirect(destination.href, cookie(stateCookie, state, 600));
      }
      if (request.method === 'GET' && path === '/api/auth/github/callback') {
        const state = url.searchParams.get('state') || ''; const supplied = cookies(request)[stateCookie] || '';
        if (!state || !supplied || !equal(state, supplied)) throw new ApiError(400, 'The sign-in request expired. Please start again.');
        const saved = await store.take<OAuthState>('OAUTH#' + sha(state));
        if (!saved || saved.expiresAt <= now() / 1000) throw new ApiError(400, 'The sign-in request expired. Please start again.');
        if (url.searchParams.has('error')) return redirect(origin + '/?auth=cancelled', cookie(stateCookie, '', 0));
        const code = text(url.searchParams.get('code'), 1, 1024, 'Sign-in code');
        let identity: GithubIdentity;
        try { identity = await github.exchange(code, saved.verifier, origin + '/api/auth/github/callback'); }
        catch (error) { return redirect(origin + '/?auth=' + ((error as Error).message === 'UNVERIFIED_EMAIL' ? 'verify-email' : 'failed'), cookie(stateCookie, '', 0)); }
        const profile = await ensureProfile(identity); const created = await newSession(profile);
        const result = redirect(origin + '/#dashboard', created.setCookie); result.headers.append('Set-Cookie', cookie(stateCookie, '', 0)); return result;
      }
      if (request.method === 'POST' && path === '/api/auth/demo') {
        if (config.production || !config.demo) throw new ApiError(404, 'Not found.');
        if (request.headers.get('origin') !== origin) throw new ApiError(403, 'This preview request could not be verified.');
        const profile = await ensureProfile({ id: 'preview', name: 'Alex Morgan', login: 'preview-student', avatar: '', email: 'preview@example.invalid' }, true);
        const created = await newSession(profile); return response({ profile, csrf: created.session.csrf, isAdmin: false }, 200, { 'Set-Cookie': created.setCookie });
      }
      const readOnly = request.method === 'GET'; const auth = await authenticated(request, !readOnly);
      if (readOnly && path === '/api/session') return response({ profile: auth.profile, csrf: auth.session.csrf, isAdmin: auth.profile.id === config.adminId && !auth.profile.demo });
      if (readOnly && path === '/api/lessons') return response(publicLessons);
      if (request.method === 'POST' && path === '/api/auth/logout') { await store.remove('SESSION#' + sha(auth.sessionId)); return response({ ok: true }, 200, { 'Set-Cookie': cookie(sessionCookie, '', 0) }); }
      if (request.method === 'DELETE' && path === '/api/account') {
        const input = await body(request); if (input.confirm !== 'DELETE') throw new ApiError(400, 'Type DELETE to confirm account deletion.');
        if (video) await video.deleteUser(auth.profile.id);
        await store.remove('USER#' + auth.profile.id); await store.remove('SESSION#' + sha(auth.sessionId));
        return response({ ok: true }, 200, { 'Set-Cookie': cookie(sessionCookie, '', 0) });
      }
      if (request.method === 'POST' && path === '/api/preferences') {
        const input = await body(request); if (!themes.includes(input.theme as Theme)) throw new ApiError(400, 'Choose an available theme.');
        return response(await change(auth.profile.id, profile => { profile.theme = input.theme as Theme; }));
      }
      if (request.method === 'POST' && path === '/api/study/tasks') {
        const input = await body(request); const title = text(input.title, 3, 120, 'Task title');
        let due: string | undefined;
        if (input.due !== undefined && input.due !== '') {
          if (typeof input.due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.due)) throw new ApiError(400, 'Choose a valid due date.');
          const date = new Date(input.due + 'T00:00:00Z');
          if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.due) throw new ApiError(400, 'Choose a valid due date.');
          due = input.due;
        }
        return response(await change(auth.profile.id, profile => { profile.tasks ||= []; if (profile.tasks.length >= 100) throw new ApiError(400, 'Your desk supports 100 tasks. Remove a task to make room.'); profile.tasks.unshift({ id: randomUUID(), title, due, done: false, createdAt: iso() }); }));
      }
      if (request.method === 'POST' && path === '/api/study/reading') {
        const input = await body(request); const title = text(input.title, 3, 120, 'Reading title'); let link: string | undefined;
        if (input.url !== undefined && input.url !== '') {
          const value = text(input.url, 8, 500, 'Reading link'); let url: URL;
          try { url = new URL(value); } catch { throw new ApiError(400, 'Use a complete HTTPS reading link.'); }
          if (url.protocol !== 'https:' || url.username || url.password) throw new ApiError(400, 'Use a complete HTTPS reading link without embedded credentials.');
          link = url.href;
        }
        return response(await change(auth.profile.id, profile => { profile.reading ||= []; if (profile.reading.length >= 50) throw new ApiError(400, 'Your reading list supports 50 items. Remove an item to make room.'); profile.reading.unshift({ id: randomUUID(), title, url: link, status: 'planned', createdAt: iso() }); }));
      }
      const studyMatch = /^\/api\/study\/(tasks|reading)\/([a-f0-9-]+)$/.exec(path);
      if (studyMatch && (request.method === 'PATCH' || request.method === 'DELETE')) {
        const collection = studyMatch[1]; const id = uuid(studyMatch[2]); const input = request.method === 'PATCH' ? await body(request) : undefined;
        if (input && collection === 'tasks' && typeof input.done !== 'boolean') throw new ApiError(400, 'Choose a task completion state.');
        if (input && collection === 'reading' && (typeof input.status !== 'string' || !['planned', 'reading', 'finished'].includes(input.status))) throw new ApiError(400, 'Choose a reading status.');
        return response(await change(auth.profile.id, profile => {
          const items = collection === 'tasks' ? profile.tasks || [] : profile.reading || [];
          if (!items.some(item => item.id === id)) throw new ApiError(404, 'This study item was not found.');
          if (request.method === 'DELETE') { if (collection === 'tasks') profile.tasks = (profile.tasks || []).filter(item => item.id !== id); else profile.reading = (profile.reading || []).filter(item => item.id !== id); }
          else if (collection === 'tasks') profile.tasks!.find(item => item.id === id)!.done = input!.done as boolean;
          else profile.reading!.find(item => item.id === id)!.status = input!.status as 'planned' | 'reading' | 'finished';
        }));
      }
      const lessonMatch = /^\/api\/lessons\/([a-z-]+)\/complete$/.exec(path);
      if (request.method === 'POST' && lessonMatch) {
        const lesson = lessons.find(item => item.id === lessonMatch[1]); if (!lesson) throw new ApiError(404, 'Lesson not found.');
        const input = await body(request); if (!Number.isInteger(input.answer) || Number(input.answer) < 0 || Number(input.answer) >= lesson.options.length) throw new ApiError(400, 'Choose one answer.');
        if (input.answer !== lesson.answer) return response({ correct: false, explanation: lesson.explanation });
        let rewarded = false; const profile = await change(auth.profile.id, item => { rewarded = !item.completed.includes(lesson.id); if (rewarded) { item.completed.push(lesson.id); item.xp += lesson.xp; item.credits += 2; item.activity = [activity('lesson', lesson.title), ...item.activity].slice(0, 60); } });
        return response({ correct: true, explanation: lesson.explanation, rewarded, profile });
      }
      if (request.method === 'POST' && path === '/api/projects') {
        const input = await body(request); const title = text(input.title, 3, 80, 'Project title'); const value = text(input.url, 10, 300, 'GitHub URL');
        let projectUrl: URL; try { projectUrl = new URL(value); } catch { throw new ApiError(400, 'Enter a GitHub repository URL.'); }
        if (projectUrl.protocol !== 'https:' || projectUrl.hostname !== 'github.com' || projectUrl.username || projectUrl.password || !/^\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(projectUrl.pathname)) throw new ApiError(400, 'Enter a GitHub repository URL such as https://github.com/owner/project.');
        projectUrl.search = ''; projectUrl.hash = '';
        return response(await change(auth.profile.id, profile => { if (profile.projects.length >= 20) throw new ApiError(400, 'Your portfolio currently supports 20 projects.'); profile.projects.unshift({ id: randomUUID(), title, url: projectUrl.href, createdAt: iso() }); profile.activity = [activity('project', 'Added ' + title), ...profile.activity].slice(0, 60); }));
      }
      if (request.method === 'POST' && path === '/api/focus/start') return response(await change(auth.profile.id, profile => { profile.activeFocus ||= iso(); }));
      if (request.method === 'POST' && path === '/api/focus/finish') return response(await change(auth.profile.id, profile => { if (!profile.activeFocus) throw new ApiError(400, 'Start a focus session first.'); const minutes = Math.min(45, Math.floor((now() - Date.parse(profile.activeFocus)) / 60000)); if (minutes < 1) throw new ApiError(400, 'Study for at least one minute before saving this session.'); profile.focusMinutes += minutes; profile.activeFocus = undefined; profile.activity = [activity('focus', 'Focused for ' + minutes + ' minutes'), ...profile.activity].slice(0, 60); }));
      if (request.method === 'POST' && path === '/api/focus/cancel') return response(await change(auth.profile.id, profile => { profile.activeFocus = undefined; }));
      if (request.method === 'POST' && path === '/api/creations') {
        const input = await body(request); const id = uuid(input.id); const title = text(input.title, 3, 72, 'Video title'); const prompt = text(input.prompt, 15, 500, 'Video description');
        if (input.provider !== 'canvas' && input.provider !== 'bedrock') throw new ApiError(400, 'Choose a video type.');
        const provider = input.provider; if (provider === 'bedrock' && (!video || config.maxAiJobs <= 0 || auth.profile.demo)) throw new ApiError(503, 'AI video generation is not enabled for this workspace. Canvas animation is available.');
        const cost = provider === 'canvas' ? 3 : 8;
        let profile = await change(auth.profile.id, item => { const existing = item.creations.find(entry => entry.id === id); if (existing) { if (existing.title !== title || existing.prompt !== prompt || existing.provider !== provider) throw new ApiError(409, 'This request identifier was already used.'); return; } if (item.creations.length >= 40) throw new ApiError(400, 'Your studio currently supports 40 saved creations.'); if (item.credits < cost) throw new ApiError(400, 'Complete more lessons to earn creation credits.'); item.credits -= cost; const creation: Creation = { id, title, prompt, provider, createdAt: iso(), status: provider === 'canvas' ? 'ready' : 'queued', scenes: storyboard(title, prompt) }; item.creations.unshift(creation); item.activity = [activity('creation', 'Created ' + title), ...item.activity].slice(0, 60); });
        const creation = profile.creations.find(entry => entry.id === id)!;
        if (provider === 'bedrock' && creation.status === 'queued' && !creation.invocationArn) {
          let available: boolean;
          try { available = await store.reserveQuota('AI#' + iso().slice(0, 10), config.maxAiJobs, Math.floor(now() / 1000) + 172800); }
          catch { profile = await failCreation(auth.profile.id, id, 'The daily usage limit could not be checked. Your credits were returned.'); return response(profile); }
          if (!available) { profile = await failCreation(auth.profile.id, id, 'The workspace reached its daily AI video limit. Your credits were returned.'); return response(profile); }
          try { const arn = await video!.start(auth.profile.id, id, prompt); profile = await change(auth.profile.id, item => { item.creations.find(entry => entry.id === id)!.invocationArn = arn; }); }
          catch { profile = await failCreation(auth.profile.id, id, 'The video service could not start this job. Your credits were returned.'); }
        }
        return response(profile);
      }
      const videoMatch = /^\/api\/creations\/([a-f0-9-]+)$/.exec(path);
      if (readOnly && videoMatch) {
        const creation = auth.profile.creations.find(item => item.id === videoMatch[1]); if (!creation) throw new ApiError(404, 'Creation not found.');
        if (creation.provider === 'canvas' || creation.status === 'failed') return response({ creation });
        if (!video || !creation.invocationArn) return response({ creation });
        const result = await video.status(auth.profile.id, creation.id, creation.invocationArn);
        if (result.status === 'failed') await failCreation(auth.profile.id, creation.id, 'The video service could not complete this job. Your credits were returned.');
        else if (result.status === 'ready') await change(auth.profile.id, profile => { profile.creations.find(item => item.id === creation.id)!.status = 'ready'; });
        return response({ creation: { ...creation, status: result.status }, url: result.url });
      }
      if (readOnly && path === '/api/admin/providers') { if (auth.profile.id !== config.adminId || auth.profile.demo) throw new ApiError(403, 'Workspace owner access is required.'); return response({ githubConnected: !!await github.settings(), videoConnected: !!video, dailyAiJobLimit: config.maxAiJobs, credentials: 'Stored server-side in AWS Secrets Manager and the Lambda execution role.' }); }
      throw new ApiError(404, 'Not found.');
    } catch (error) {
      if (error instanceof ApiError) return response({ error: error.message }, error.status);
      console.error('SkillSprint request failed', { path, type: (error as Error).name });
      return response({ error: 'Something went wrong. Please try again.' }, 500);
    }
  };
}

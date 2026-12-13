import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from './app.ts';
import { MemoryStore } from './store.ts';
import type { GithubProvider, VideoProvider } from './providers.ts';
import type { Profile, SessionView } from '../shared/types.ts';
const origin = 'https://app.example.test';
function setup(options: { production?: boolean; maxAiJobs?: number; video?: VideoProvider } = {}) {
  const store = new MemoryStore(); let timestamp = Date.parse('2026-12-14T04:00:00Z'); let lastVerifier = '';
  const github: GithubProvider = { settings: async () => ({ clientId: 'test-client', clientSecret: 'test-secret' }), exchange: async (code, verifier) => { lastVerifier = verifier; if (code === 'unverified') throw new Error('UNVERIFIED_EMAIL'); return { id: code, name: code + ' Student', login: code, avatar: '', email: code + '@example.test' }; } };
  const app = createApp({ store, github, video: options.video, config: { origin, production: options.production ?? false, demo: true, maxAiJobs: options.maxAiJobs || 0, adminId: 'owner', now: () => timestamp } });
  async function begin() { const response = await app(new Request(origin + '/api/auth/github')); assert.equal(response.status, 302); const url = new URL(response.headers.get('location')!); return { state: url.searchParams.get('state')!, cookie: response.headers.getSetCookie()[0].split(';')[0], url }; }
  async function login(id = 'alice') { const start = await begin(); const response = await app(new Request(origin + '/api/auth/github/callback?code=' + id + '&state=' + start.state, { headers: { cookie: start.cookie } })); assert.equal(response.status, 302); const cookie = response.headers.getSetCookie().find(value => value.startsWith('__Host-skillsprint='))!.split(';')[0]; const value = await app(new Request(origin + '/api/session', { headers: { cookie } })); return { cookie, view: await value.json() as SessionView }; }
  async function request(login: { cookie: string; view: SessionView }, path: string, body?: unknown, method = 'POST', headers = {}) { return app(new Request(origin + path, { method, headers: { cookie: login.cookie, origin, 'x-csrf-token': login.view.csrf, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })); }
  async function earn(user: { cookie: string; view: SessionView }) { for (const [id, answer] of [['html-structure', 1], ['html-forms', 0], ['css-layout', 1], ['css-theme', 2], ['js-events', 0], ['js-async', 2]] as const) { const response = await request(user, '/api/lessons/' + id + '/complete', { answer }); assert.equal(response.status, 200); } }
  return { app, store, begin, login, request, earn, advance: (ms: number) => timestamp += ms, verifier: () => lastVerifier };
}

test('study desk adds to older profiles and keeps student tasks and reading isolated', async () => {
  const context = setup(); const alice = await context.login(); const bob = await context.login('bob');
  assert.equal(alice.view.profile.tasks, undefined);
  const added = await context.request(alice, '/api/study/tasks', { title: 'Submit college assignment', due: '2026-12-18', userId: 'bob', done: true });
  assert.equal(added.status, 200); const profile = await added.json() as Profile; const task = profile.tasks![0];
  assert.equal(task.done, false); assert.equal(task.due, '2026-12-18');
  assert.equal((await context.request(bob, '/api/study/tasks/' + task.id, { done: true }, 'PATCH')).status, 404);
  assert.equal((await context.request(bob, '/api/study/tasks/' + task.id, undefined, 'DELETE')).status, 404);
  const reading = await (await context.request(alice, '/api/study/reading', { title: 'My web development notes', url: 'https://developer.mozilla.org/en-US/docs/Learn_web_development' })).json() as Profile;
  const book = reading.reading![0];
  assert.equal((await context.request(bob, '/api/study/reading/' + book.id, { status: 'finished' }, 'PATCH')).status, 404);
  assert.equal((await context.request(alice, '/api/study/reading/' + book.id, { status: 'reading' }, 'PATCH')).status, 200);
  assert.equal((await context.store.get<Profile>('USER#alice'))!.reading![0].status, 'reading');
  assert.equal((await context.store.get<Profile>('USER#bob'))!.tasks, undefined);
  assert.equal((await context.store.get<Profile>('USER#alice'))!.credits, 0);
});

test('study desk rejects invalid calendar dates, unsafe links, and malformed updates', async () => {
  const context = setup(); const alice = await context.login();
  for (const due of ['2026-02-29', '2026-04-31', 'tomorrow', 14]) assert.equal((await context.request(alice, '/api/study/tasks', { title: 'Revise for exams', due })).status, 400);
  assert.equal((await context.request(alice, '/api/study/tasks', { title: 'Leap day revision', due: '2028-02-29' })).status, 200);
  for (const url of ['javascript:alert(1)', 'http://example.com/book', 'https://student:password@example.com/book']) assert.equal((await context.request(alice, '/api/study/reading', { title: 'Reading title', url })).status, 400);
  const profile = await (await context.request(alice, '/api/study/reading', { title: 'A paperback from the library' })).json() as Profile;
  const id = profile.reading![0].id;
  assert.equal((await context.request(alice, '/api/study/reading/' + id, { status: ['reading'] }, 'PATCH')).status, 400);
  assert.equal((await context.request(alice, '/api/study/reading/' + id, { status: 'published' }, 'PATCH')).status, 400);
  assert.equal((await context.request(alice, '/api/study/tasks/' + profile.tasks![0].id, { done: 'yes' }, 'PATCH')).status, 400);
  assert.equal((await context.request(alice, '/api/study/reading/' + id, { status: 'reading' }, 'PATCH', { origin: 'https://evil.example' })).status, 403);
});

test('concurrent study updates preserve both collections, and removals only remove the selected item', async () => {
  const context = setup(); const alice = await context.login();
  await Promise.all([context.request(alice, '/api/study/tasks', { title: 'Review chapter one' }), context.request(alice, '/api/study/reading', { title: 'Read chapter two' })]);
  let profile = (await context.store.get<Profile>('USER#alice'))!;
  assert.equal(profile.tasks!.length, 1); assert.equal(profile.reading!.length, 1);
  await context.request(alice, '/api/study/tasks/' + profile.tasks![0].id, { done: true }, 'PATCH');
  await context.request(alice, '/api/study/reading/' + profile.reading![0].id, undefined, 'DELETE');
  profile = (await context.store.get<Profile>('USER#alice'))!;
  assert.equal(profile.tasks![0].done, true); assert.equal(profile.reading!.length, 0); assert.equal(profile.xp, 0);
  await context.request(alice, '/api/study/tasks/' + profile.tasks![0].id, undefined, 'DELETE');
  assert.equal((await context.store.get<Profile>('USER#alice'))!.tasks!.length, 0);
});
test('GitHub login uses state and PKCE, verified identity, and HTTP-only secure cookies', async () => {
  const context = setup(); const started = await context.begin();
  assert.equal(started.url.searchParams.get('scope'), 'read:user user:email'); assert.equal(started.url.searchParams.get('code_challenge_method'), 'S256'); assert.equal(started.url.searchParams.get('code_challenge')?.length, 43);
  const signedIn = await context.login(); assert.equal(signedIn.view.profile.id, 'alice'); assert.equal(signedIn.view.profile.verified, true); assert.equal(context.verifier().length, 43);
  const raw = JSON.stringify(signedIn.view); assert.ok(!raw.includes('test-secret')); assert.ok(!raw.includes('access_token'));
  const response = await context.app(new Request(origin + '/api/auth/github')); assert.match(response.headers.getSetCookie()[0], /HttpOnly; Path=\/; SameSite=Lax; Max-Age=600; Secure/);
});
test('OAuth rejects missing state, expired state, and concurrent replay', async () => {
  const context = setup(); const started = await context.begin();
  assert.equal((await context.app(new Request(origin + '/api/auth/github/callback?code=alice&state=' + started.state))).status, 400);
  const url = origin + '/api/auth/github/callback?code=alice&state=' + started.state;
  const results = await Promise.all([context.app(new Request(url, { headers: { cookie: started.cookie } })), context.app(new Request(url, { headers: { cookie: started.cookie } }))]);
  assert.deepEqual(results.map(response => response.status).sort(), [302, 400]);
  const expired = await context.begin(); context.advance(601000); assert.equal((await context.app(new Request(origin + '/api/auth/github/callback?code=alice&state=' + expired.state, { headers: { cookie: expired.cookie } }))).status, 400);
});
test('a GitHub account without a verified email cannot create a session', async () => {
  const context = setup(); const started = await context.begin(); const response = await context.app(new Request(origin + '/api/auth/github/callback?code=unverified&state=' + started.state, { headers: { cookie: started.cookie } }));
  assert.equal(response.headers.get('location'), origin + '/?auth=verify-email'); assert.equal(await context.store.get('USER#unverified'), undefined); assert.ok(!response.headers.getSetCookie().some(value => value.startsWith('__Host-skillsprint=')));
});
test('production rejects demo authentication even when the demo flag is enabled', async () => {
  const context = setup({ production: true }); const response = await context.app(new Request(origin + '/api/auth/demo', { method: 'POST', headers: { origin } })); assert.equal(response.status, 404);
  const config = await (await context.app(new Request(origin + '/api/config'))).json(); assert.equal(config.demoEnabled, false);
});
test('private routes and mutations require a valid session, same origin, and CSRF token', async () => {
  const context = setup(); assert.equal((await context.app(new Request(origin + '/api/lessons'))).status, 401);
  const user = await context.login(); assert.equal((await context.request(user, '/api/preferences', { theme: 'forest' }, 'POST', { origin: 'https://evil.example' })).status, 403); assert.equal((await context.request(user, '/api/preferences', { theme: 'forest' }, 'POST', { 'x-csrf-token': '' })).status, 403);
  assert.equal((await context.request(user, '/api/preferences', { theme: 'forest' })).status, 200); assert.equal((await context.store.get<Profile>('USER#alice'))!.theme, 'forest');
  context.advance(8 * 86400000); assert.equal((await context.app(new Request(origin + '/api/session', { headers: { cookie: user.cookie } }))).status, 401);
});
test('wrong answers earn nothing and concurrent duplicate answers earn rewards once', async () => {
  const context = setup(); const user = await context.login(); const wrong = await (await context.request(user, '/api/lessons/html-structure/complete', { answer: 0 })).json(); assert.equal(wrong.correct, false);
  await Promise.all([context.request(user, '/api/lessons/html-structure/complete', { answer: 1 }), context.request(user, '/api/lessons/html-structure/complete', { answer: 1 })]);
  const profile = await context.store.get<Profile>('USER#alice'); assert.equal(profile!.xp, 30); assert.equal(profile!.credits, 2); assert.deepEqual(profile!.completed, ['html-structure']);
  const lessons = await (await context.app(new Request(origin + '/api/lessons', { headers: { cookie: user.cookie } }))).json(); assert.equal('answer' in lessons[0], false);
});
test('student data and creations remain isolated and video requests are idempotent', async () => {
  const context = setup(); const alice = await context.login(); const bob = await context.login('bob'); await context.earn(alice);
  const input = { id: randomUUID(), provider: 'canvas', title: 'My first explainer', prompt: 'An explanation of accessible forms. Connect visible labels with each input.' };
  assert.equal((await context.request(alice, '/api/creations', input)).status, 200); assert.equal((await context.request(alice, '/api/creations', input)).status, 200);
  const profile = await context.store.get<Profile>('USER#alice'); assert.equal(profile!.credits, 9); assert.equal(profile!.creations.length, 1);
  assert.equal((await context.request(bob, '/api/creations/' + input.id, undefined, 'GET')).status, 404);
  await context.request(bob, '/api/projects', { userId: 'alice', title: 'My campus project', url: 'https://github.com/bob/campus' });
  assert.equal((await context.store.get<Profile>('USER#alice'))!.projects.length, 0); assert.equal((await context.store.get<Profile>('USER#bob'))!.projects.length, 1);
});
test('AI video global quota is enforced, and blocked or failed jobs refund credits once', async () => {
  let starts = 0; const video: VideoProvider = { start: async () => { starts++; return 'arn:example:job'; }, status: async () => ({ status: 'failed' }), deleteUser: async () => {} };
  const context = setup({ maxAiJobs: 1, video }); const alice = await context.login(); const bob = await context.login('bob'); await context.earn(alice); await context.earn(bob);
  const create = () => ({ id: randomUUID(), provider: 'bedrock', title: 'A moving idea', prompt: 'A glowing idea moves along a path and becomes a finished project.' });
  const first = create(); await context.request(alice, '/api/creations', first); const blocked = create(); await context.request(bob, '/api/creations', blocked); assert.equal(starts, 1); assert.equal((await context.store.get<Profile>('USER#bob'))!.credits, 12);
  await context.request(alice, '/api/creations/' + first.id, undefined, 'GET'); await context.request(alice, '/api/creations/' + first.id, undefined, 'GET'); assert.equal((await context.store.get<Profile>('USER#alice'))!.credits, 12);
});
test('focus time is measured by the server, and deleting an account invalidates every old session', async () => {
  const deleted: string[] = []; const video: VideoProvider = { start: async () => '', status: async () => ({ status: 'queued' }), deleteUser: async id => { deleted.push(id); } };
  const context = setup({ video }); const user = await context.login(); const otherSession = await context.login();
  await context.request(user, '/api/focus/start', {}); assert.equal((await context.request(user, '/api/focus/finish', { minutes: 1000 })).status, 400); context.advance(125000); await context.request(user, '/api/focus/finish', { minutes: 1000 }); assert.equal((await context.store.get<Profile>('USER#alice'))!.focusMinutes, 2);
  assert.equal((await context.request(user, '/api/account', { confirm: 'DELETE' }, 'DELETE')).status, 200); assert.deepEqual(deleted, ['alice']); await context.login();
  assert.equal((await context.app(new Request(origin + '/api/session', { headers: { cookie: otherSession.cookie } }))).status, 401);
});

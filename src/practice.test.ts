import { test } from 'node:test';
import assert from 'node:assert/strict';
import { practiceRequest } from './practice.ts';

function workspace() {
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => { values.set(k, v); },
    removeItem: (k: string) => { values.delete(k); }
  };
  return async (path: string, data?: unknown, method = data ? 'POST' : 'GET') =>
    practiceRequest('/api/' + path, { method, body: JSON.stringify(data) }, storage).json();
}

test('practice grants one reward per lesson and charges once per creation', async () => {
  const call = workspace();
  const complete = (answer: number) => call('lessons/html-structure/complete', { answer });
  assert.equal((await complete(0)).profile.credits, 0);
  assert.equal((await complete(1)).rewarded, true);
  assert.equal((await complete(1)).rewarded, false);
  const clip = { id: 'test', provider: 'canvas', title: 'Accessible forms', prompt: 'Add a label. Match the id. Test it.' };
  assert.ok((await call('creations', clip)).error);
  const p = (await call('lessons/html-forms/complete', { answer: 0 })).profile;
  assert.equal(p.credits, 4);
  assert.equal(p.xp, 60);
  assert.equal((await call('creations', clip)).credits, 1);
  const replay = await call('creations', clip);
  assert.equal(replay.credits, 1);
  assert.equal(replay.creations.length, 1);
  assert.equal(replay.creations[0].scenes[2].body, 'Test it.');
  assert.ok((await call('creations', { ...clip, provider: 'bedrock' })).error);
});

test('practice isolates browser data and never grants an account or administrator session', async () => {
  const call = workspace();
  assert.equal((await call('session')).isAdmin, false);
  assert.equal((await call('session')).profile.verified, false);
  assert.ok((await call('admin/providers')).error);
  assert.ok((await call('auth/github')).error);
  await call('preferences', { theme: 'forest' });
  assert.equal((await call('session')).profile.theme, 'forest');
  assert.equal((await workspace()('session')).profile.theme, 'daylight');
  await call('account', { confirm: 'DELETE' }, 'DELETE');
  assert.equal((await call('session')).profile.theme, 'daylight');
});

test('study desk supports edits and removal, and rejects unsafe links', async () => {
  const call = workspace();
  assert.ok((await call('study/reading', { title: 'Book', url: 'javascript:void(0)' })).error);
  const task = (await call('study/tasks', { title: 'Read chapter one' })).tasks[0];
  assert.equal((await call('study/tasks/' + task.id, { done: true }, 'PATCH')).tasks[0].done, true);
  assert.equal((await call('study/tasks/' + task.id, undefined, 'DELETE')).tasks.length, 0);
  const book = (await call('study/reading', { title: 'Networks' })).reading[0];
  assert.equal((await call('study/reading/' + book.id, { status: 'reading' }, 'PATCH')).reading[0].status, 'reading');
  assert.equal((await call('session')).profile.credits, 0);
});

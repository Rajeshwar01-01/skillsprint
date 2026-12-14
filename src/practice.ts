import { lessons, publicLessons } from '../shared/curriculum.ts';
import type { Profile, Activity, Theme, ReadingItem, Scene } from '../shared/types.ts';

// The public build never forwards a request or a browser-generated reward to the account service.
const key = 'skillsprint.practice.v1';
const config = { githubReady: false, demoEnabled: false, aiVideoEnabled: false, canvasCost: 3, aiCost: 8 };
const id = () => crypto.randomUUID();
function fresh(): Profile {
  return {
    id: 'practice', epoch: id(), login: 'this-browser', name: 'Student', avatar: '', email: '',
    verified: false, demo: true, createdAt: new Date().toISOString(), theme: 'daylight',
    completed: [], xp: 0, credits: 0, focusMinutes: 0, projects: [], creations: [],
    tasks: [], reading: [], activity: [], revision: 0
  };
}

function safeUrl(raw: string, repository = false) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || raw.length > 500)
    throw new Error('Use a complete HTTPS link without credentials.');
  if (repository && (url.hostname !== 'github.com' || !/^\/[\w.-]+\/[\w.-]+\/?$/.test(url.pathname)))
    throw new Error('Enter a repository link such as https://github.com/owner/project.');
  return url.href;
}

function storyboard(title: string, prompt: string): Scene[] {
  const lines = prompt.split(/\n+|(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
  return [
    { visual: 'orbit', heading: title, body: lines[0] },
    { visual: 'steps', heading: 'Try an example', body: lines[1] || 'Where would you use this idea in your own project?' },
    { visual: 'code', heading: 'Check your work', body: lines.slice(2).join(' ') || 'Explain it to a classmate in your own words.' }
  ];
}

export function practiceRequest(path: string, init: RequestInit = {}, storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage): Response {
  try {
    if (path === '/api/config') return Response.json(config);
    if (path === '/api/lessons') return Response.json(publicLessons);
    const method = init.method || 'GET';
    if (path === '/api/account' && method === 'DELETE' && JSON.parse(String(init.body)).confirm === 'DELETE') {
      storage.removeItem(key);
      return Response.json({ ok: true });
    }
    const saved = storage.getItem(key);
    const p: Profile = saved ? JSON.parse(saved) : fresh();
    if (path === '/api/session') return Response.json({ profile: p, csrf: '', isAdmin: false });
    const data = JSON.parse(String(init.body || '{}'));
    const now = new Date().toISOString();
    const log = (type: Activity['type'], label: string) => {
      p.activity.unshift({ type, label, at: now, id: id() });
      p.activity = p.activity.slice(0, 60);
    };
    const title = String(data.title || '').trim();
    const parts = path.split('/');
    let result: unknown = p;

    if (path === '/api/preferences') {
      if (!['daylight', 'midnight', 'forest', 'violet'].includes(data.theme)) throw new Error('Choose an available theme.');
      p.theme = data.theme as Theme;
    } else if (parts[2] === 'lessons' && parts[4] === 'complete') {
      const lesson = lessons.find(l => l.id === parts[3]);
      if (!lesson) throw new Error('Lesson unavailable.');
      const correct = lesson.answer === data.answer;
      const rewarded = correct && !p.completed.includes(lesson.id);
      if (rewarded) {
        p.completed.push(lesson.id);
        p.xp += lesson.xp;
        p.credits += 2;
        log('lesson', lesson.title);
      }
      result = { correct, rewarded, explanation: lesson.explanation, profile: p };
    } else if (path === '/api/creations') {
      if (data.provider !== 'canvas') throw new Error('Practice mode supports Canvas only.');
      const prompt = String(data.prompt || '').trim();
      if (!data.id || title.length < 3 || title.length > 72 || prompt.length < 15 || prompt.length > 500)
        throw new Error('Add a title and a short explanation.');
      const existing = p.creations.find(c => c.id === data.id);
      if (existing && (existing.prompt !== prompt || existing.title !== title)) throw new Error('This request was already used.');
      if (!existing) {
        if (p.credits < config.canvasCost) throw new Error('Finish another lesson to earn credits.');
        if (p.creations.length >= 40) throw new Error('Studio full.');
        p.credits -= config.canvasCost;
        p.creations.unshift({ id: data.id, provider: 'canvas', title, prompt, scenes: storyboard(title, prompt), createdAt: now, status: 'ready' });
        log('creation', title);
      }
    } else if (path === '/api/projects') {
      if (p.projects.length >= 20 || title.length < 3) throw new Error('Enter a title and keep up to 20 projects.');
      p.projects.unshift({ id: id(), createdAt: now, title, url: safeUrl(data.url, true) });
      log('project', title);
    } else if (path === '/api/focus/start') {
      p.activeFocus ||= now;
    } else if (path === '/api/focus/cancel') {
      delete p.activeFocus;
    } else if (path === '/api/focus/finish') {
      const minutes = Math.min(45, Math.floor((Date.now() - Date.parse(p.activeFocus || '')) / 60000));
      if (!(minutes >= 1)) throw new Error('Study for at least one minute before saving this session.');
      p.focusMinutes += minutes;
      delete p.activeFocus;
      log('focus', minutes + ' minutes of focus');
    } else if (parts[2] === 'study' && ['tasks', 'reading'].includes(parts[3])) {
      const tasks = parts[3] === 'tasks';
      const items = tasks ? (p.tasks ||= []) : (p.reading ||= []);
      const index = items.findIndex(item => item.id === parts[4]);
      if (method === 'POST') {
        if (title.length < 3 || title.length > 120) throw new Error('Enter a title between 3 and 120 characters.');
        if (items.length >= (tasks ? 100 : 50)) throw new Error('Remove an item to make room.');
        const item = { id: id(), title, createdAt: now };
        if (tasks) p.tasks!.unshift({ ...item, due: data.due || undefined, done: false });
        else p.reading!.unshift({ ...item, url: data.url ? safeUrl(data.url) : undefined, status: 'planned' });
      } else if (index === -1) throw new Error('Item no longer available.');
      else if (method === 'DELETE') items.splice(index, 1);
      else if (method !== 'PATCH') throw new Error('Unknown action.');
      else if (tasks) p.tasks![index].done = Boolean(data.done);
      else if (['planned', 'reading', 'finished'].includes(data.status)) p.reading![index].status = data.status as ReadingItem['status'];
      else throw new Error('Choose a reading status.');
    } else return Response.json({ error: 'Unavailable in practice mode.' }, { status: 404 });

    p.revision++;
    storage.setItem(key, JSON.stringify(p));
    return Response.json(result);
  } catch (error) {
    return Response.json({ error: error instanceof DOMException ? 'Check available browser storage and try again.' : (error as Error).message }, { status: 400 });
  }
}

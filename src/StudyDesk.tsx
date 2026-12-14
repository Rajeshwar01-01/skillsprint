import { useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, CalendarDays, CheckCircle2, ExternalLink, ListTodo, Plus, Trash2 } from 'lucide-react';
import type { Profile, ReadingItem } from '../shared/types.ts';
import './study-desk.css';

function today() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
function deadline(value: string) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value + 'T12:00:00'));
}
export function StudySummary({ profile, onOpen }: { profile: Profile; onOpen: () => void }) {
  const tasks = (profile.tasks || []).filter(item => !item.done);
  const due = tasks.filter(item => item.due && item.due <= today()).length;
  return <section className="panel study-summary">
    <div className="section-title"><h2><CalendarDays size={19} />Your study desk</h2></div>
    <p>{tasks.length ? <><strong>{tasks.length}</strong> open {tasks.length === 1 ? 'task' : 'tasks'}{due ? <> · <strong>{due}</strong> due today or overdue</> : ''}.</> : 'Make room for assignments, exam prep, and your next good read.'}</p>
    <button className="text-link" onClick={onOpen}>Open study desk <ArrowRight size={16} /></button>
  </section>;
}

type Props = {
  profile: Profile;
  request: (path: string, input?: unknown, method?: string) => Promise<Profile>;
  onChange: (profile: Profile) => void;
  onError: (message: string) => void;
};
export default function StudyDesk({ profile, request, onChange, onError }: Props) {
  const [taskTitle, setTaskTitle] = useState(''); const [due, setDue] = useState('');
  const [readingTitle, setReadingTitle] = useState(''); const [readingUrl, setReadingUrl] = useState('');
  const [filter, setFilter] = useState('open'); const [pending, setPending] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const tasks = profile.tasks || []; const reading = profile.reading || [];
  const open = tasks.filter(item => !item.done);
  const dueCount = open.filter(item => item.due && item.due <= today()).length;
  const shown = tasks.filter(item => filter === 'all' || (filter === 'open' ? !item.done : item.done)).sort((a, b) => Number(a.done) - Number(b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
  async function save(path: string, input?: unknown, method = 'POST', after?: () => void) {
    if (pending) return; setPending(true); onError('');
    try { onChange(await request(path, input, method)); after?.(); }
    catch (error) { onError((error as Error).message); }
    finally { setPending(false); }
  }
  function submitTask(event: FormEvent) { event.preventDefault(); save('/api/study/tasks', { title: taskTitle, due }, 'POST', () => { setTaskTitle(''); setDue(''); setFilter('open'); }); }
  function submitReading(event: FormEvent) { event.preventDefault(); save('/api/study/reading', { title: readingTitle, url: readingUrl }, 'POST', () => { setReadingTitle(''); setReadingUrl(''); }); }
  function removeControl(collection: 'tasks' | 'reading', id: string, title: string) {
    return removing === id ? <div className="desk-remove-confirm"><span>Remove this item permanently?</span><div className="button-row"><button className="text-link" disabled={pending} onClick={() => setRemoving(undefined)}>Keep it</button><button className="text-link desk-remove" disabled={pending} onClick={() => save('/api/study/' + collection + '/' + id, undefined, 'DELETE', () => setRemoving(undefined))}>Remove permanently</button></div></div> : <button className="icon-button desk-remove" disabled={pending} aria-label={'Remove ' + title} onClick={() => setRemoving(id)}><Trash2 size={16} /></button>;
  }
  return <>
    <div className="page-heading"><div><p className="eyebrow">A LITTLE SPACE FOR COLLEGE LIFE</p><h1>Your study desk.</h1><p className="muted">Keep assignments, deadlines, and the things you want to read together.</p></div></div>
    <div className="desk-stat-grid" aria-label="Study desk statistics">
      <article className="panel desk-stat"><ListTodo size={21} /><strong>{open.length}</strong><span>Open tasks</span></article>
      <article className="panel desk-stat"><CalendarDays size={21} /><strong>{dueCount}</strong><span>Due today or overdue</span></article>
      <article className="panel desk-stat"><BookOpen size={21} /><strong>{reading.filter(item => item.status === 'reading').length}</strong><span>Currently reading</span></article>
    </div>
    <div className="desk-columns">
      <section className="panel desk-panel">
        <div className="section-title"><h2><ListTodo size={19} />Make a little plan</h2><span className="small muted">{tasks.length} / 100</span></div>
        <form onSubmit={submitTask} className="desk-form">
          <label className="field-label" htmlFor="desk-task-title">Assignment or task</label>
          <input id="desk-task-title" required minLength={3} maxLength={120} placeholder="Revise chapter 3 before class" value={taskTitle} onChange={event => setTaskTitle(event.target.value)} />
          <div className="desk-form-row"><div><label className="field-label" htmlFor="desk-task-due">Due date <span className="muted">(optional)</span></label><input id="desk-task-due" type="date" value={due} onChange={event => setDue(event.target.value)} /></div><button className="button" disabled={pending}><Plus size={17} />Add task</button></div>
        </form>
        <div className="desk-list-header"><label className="sr-only" htmlFor="desk-task-filter">Show tasks</label><select id="desk-task-filter" value={filter} onChange={event => setFilter(event.target.value)}><option value="open">Open tasks</option><option value="done">Completed tasks</option><option value="all">All tasks</option></select><span className="small muted">{shown.length} {shown.length === 1 ? 'task' : 'tasks'}</span></div>
        {shown.length ? <ul className="desk-list">{shown.map(item => <li key={item.id} className={item.done ? 'desk-item completed' : 'desk-item'}>
          <label className="desk-task-check"><input type="checkbox" checked={item.done} disabled={pending} aria-label={'Complete ' + item.title} onChange={event => save('/api/study/tasks/' + item.id, { done: event.target.checked }, 'PATCH')} /><span><strong>{item.title}</strong>{item.due && <small className={!item.done && item.due < today() ? 'desk-overdue' : 'muted'}>{!item.done && item.due < today() ? 'Overdue · ' : item.due === today() ? 'Today · ' : 'Due '}{deadline(item.due)}</small>}</span></label>
          {removeControl('tasks', item.id, item.title)}
        </li>)}</ul> : <div className="desk-empty"><CheckCircle2 size={27} /><h3>{filter === 'done' ? 'Small wins will live here.' : 'A little breathing room.'}</h3><p>{filter === 'done' ? 'Tick off a task when you finish it.' : 'Add an assignment, an exam revision session, or a small personal task.'}</p></div>}
      </section>
      <section className="panel desk-panel">
        <div className="section-title"><h2><BookOpen size={19} />Your next good read</h2><span className="small muted">{reading.length} / 50</span></div>
        <form onSubmit={submitReading} className="desk-form">
          <label className="field-label" htmlFor="desk-reading-title">Book, article, or notes</label><input id="desk-reading-title" required minLength={3} maxLength={120} placeholder="A book I want to finish this month" value={readingTitle} onChange={event => setReadingTitle(event.target.value)} />
          <label className="field-label" htmlFor="desk-reading-url">Reading link <span className="muted">(optional)</span></label><input id="desk-reading-url" type="url" maxLength={500} placeholder="https://…" value={readingUrl} onChange={event => setReadingUrl(event.target.value)} />
          <button className="button full-width" disabled={pending}><Plus size={17} />Add to reading list</button>
        </form>
        {reading.length ? <ul className="desk-list reading-list">{reading.map(item => <li key={item.id} className="desk-item"><div className="desk-reading-info"><strong>{item.title}</strong>{item.url && <a className="text-link" href={item.url} target="_blank" rel="noreferrer">Open reading <ExternalLink size={13} /></a>}<label className="sr-only" htmlFor={'reading-status-' + item.id}>Reading status for {item.title}</label><select id={'reading-status-' + item.id} disabled={pending} value={item.status} onChange={event => save('/api/study/reading/' + item.id, { status: event.target.value as ReadingItem['status'] }, 'PATCH')}><option value="planned">Want to read</option><option value="reading">Currently reading</option><option value="finished">Finished</option></select></div>{removeControl('reading', item.id, item.title)}</li>)}</ul> : <div className="desk-empty"><BookOpen size={27} /><h3>Keep a good idea close.</h3><p>Save a book title, a useful article, or a link to your own class notes.</p></div>}
      </section>
    </div>
    <p className="desk-footnote muted small">{import.meta.env.MODE === 'amplify' ? 'Saved on this browser only.' : 'Saved privately to your account.'} Task completion and reading progress do not spend credits or change lesson XP.</p>
  </>;
}

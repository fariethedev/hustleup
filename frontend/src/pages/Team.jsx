import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, MessageSquare, FolderOpen, Users, Plus, Download, Search, ShieldCheck } from 'lucide-react';
import api from '../api/client';
import { MAIN_APP_URL } from '../utils/staffPortal';
import './Team.css';

const STATUSES = { TODO: 'To do', IN_PROGRESS: 'In progress', BLOCKED: 'Blocked', DONE: 'Done' };
const EMPTY_TASK = { title: '', description: '', assigneeId: '', priority: 'NORMAL', dueDate: '' };
const failure = error => error.response?.data?.error || error.response?.data?.message || 'Could not connect. Please try again.';
const dateLabel = value => value ? new Date(value).toLocaleString() : '';
const sizeLabel = bytes => bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export default function Team() {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState('tasks');
  const [members, setMembers] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [messages, setMessages] = useState([]);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [newTask, setNewTask] = useState(false);
  const [draft, setDraft] = useState(EMPTY_TASK);
  const [member, setMember] = useState({ email: '', role: 'EMPLOYEE', sendEmail: true });
  const [inviteUrl, setInviteUrl] = useState('');
  const [invitations, setInvitations] = useState([]);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [mine, setMine] = useState(false);
  const [moreMessages, setMoreMessages] = useState(true);
  const active = useRef(true);
  const manager = me?.role === 'ADMIN' || me?.role === 'MANAGER';
  const refresh = useCallback(async () => {
    const identity = await api.get('/staff/me');
    if (active.current) { setMe(identity.data); setDenied(false); }
    const results = await Promise.all(['members', 'tasks', 'messages', 'files'].map(path => api.get(`/staff/${path}`)));
    if (!active.current) return;
    setMe(identity.data); setDenied(false);
    if (identity.data.role === 'ADMIN') { const { data } = await api.get('/staff/invitations'); if (active.current) setInvitations(data); }
    setMembers(results[0].data); setTasks(results[1].data); setFiles(results[3].data);
    setMessages(previous => [...new Map([...previous, ...results[2].data].map(item => [item.id, item])).values()].sort((a, b) => a.id - b.id));
  }, []);
  const handleFailure = useCallback(error => {
    if (!active.current) return;
    if ([401, 403].includes(error.response?.status)) {
      setDenied(true); setMe(null); setTasks([]); setMessages([]); setFiles([]); setMembers([]);
    }
    setError(failure(error));
  }, []);
  useEffect(() => {
    active.current = true;
    let timer;
    const poll = async () => {
      try { await refresh(); setError(''); }
      catch (error) { handleFailure(error); }
      finally {
        if (active.current) { setLoading(false); timer = setTimeout(poll, 10000); }
      }
    };
    poll();
    return () => { active.current = false; clearTimeout(timer); };
  }, [refresh, handleFailure]);
  const mutate = async (action, success, after) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); after?.(); setNotice(success); await refresh(); }
    catch (error) { handleFailure(error); }
    finally { setBusy(false); }
  };
  const changeTask = (task, changes) => mutate(() => api.patch(`/staff/tasks/${task.id}`, {
    status: task.status, assigneeId: task.assigneeId || null, priority: task.priority,
    dueDate: task.dueDate || null, version: task.version, ...changes,
  }), 'Task updated.');
  const visibleTasks = tasks.filter(task => (!mine || task.assigneeId === me?.id) && `${task.title} ${task.description}`.toLowerCase().includes(query.toLowerCase()));
  const done = tasks.filter(task => task.status === 'DONE').length;
  const progress = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const tabs = [['tasks', ClipboardList, 'Tasks'], ['chat', MessageSquare, 'Team chat'], ['files', FolderOpen, 'Shared files'], ['people', Users, 'People']];

  return <div className="staff-site">
    <aside className="staff-sidebar">
      <Link to="/team" className="staff-brand"><span className="staff-mark">H</span><span>HustleSpace<small>STAFF WORKSPACE</small></span></Link>
      <div className="staff-private"><ShieldCheck size={17} /> Private to your team</div>
      <nav aria-label="Staff workspace">{tabs.map(([id, Icon, label]) => <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => { setTab(id); setQuery(''); setNotice(''); }}><Icon size={20} />{label}{id === 'tasks' && <span>{tasks.length}</span>}</button>)}</nav>
      <div className="staff-back"><a href={MAIN_APP_URL}>Back to main app</a>{me?.role === 'ADMIN' && <Link to="/admin">Admin console</Link>}<small>One team. Everything in one place.</small></div>
    </aside>
    <div className="staff-main">
      <header className="staff-top"><span>HustleSpace / Team workspace</span><span className="staff-role">{me?.role?.toLowerCase() || 'Staff access'}</span></header>
      {loading ? <div className="staff-empty" role="status">Loading your workspace…</div> : denied ? <div className="staff-empty"><ShieldCheck size={36} /><h1>Staff access required</h1><p>{error}</p><a href={MAIN_APP_URL}>Return to HustleSpace</a></div> : !me ? <div className="staff-empty" role="alert"><h1>Workspace unavailable</h1><p>{error}</p><button onClick={() => mutate(refresh, 'Connected.')}>Try again</button></div> : <>
        <section className="staff-heading"><div><p className="staff-eyebrow">YOUR TEAM, CONNECTED</p><h1>{tabs.find(item => item[0] === tab)?.[2]}</h1><p>{({ tasks: 'A clear plan. Shared ownership. Steady progress.', chat: 'Quick questions, updates and conversations with your team.', files: 'The files your team needs, privately shared and easy to find.', people: 'The people behind HustleSpace.' })[tab]}</p></div>{tab === 'tasks' && manager && <button className="staff-primary" onClick={() => setNewTask(!newTask)}><Plus size={18} />{newTask ? 'Close form' : 'New task'}</button>}</section>
        {error && <div className="staff-alert" role="alert">{error}<button onClick={() => mutate(refresh, 'Workspace refreshed.')}>Refresh</button></div>}
        {notice && <p className="staff-notice" role="status">{notice}</p>}
        {tab === 'tasks' && <>
          <section className="staff-stats" aria-label="Team progress"><div><span>Total tasks</span><strong>{tasks.length}</strong></div><div><span>In progress</span><strong>{tasks.filter(task => task.status === 'IN_PROGRESS').length}</strong></div><div><span>Blocked</span><strong>{tasks.filter(task => task.status === 'BLOCKED').length}</strong></div><div><span>Completed · {progress}%</span><strong>{done}<small> / {tasks.length}</small></strong><progress value={done} max={tasks.length || 1} aria-label="Completed tasks" /></div></section>
          {newTask && manager && <form className="staff-panel staff-task-form" onSubmit={event => { event.preventDefault(); mutate(() => api.post('/staff/tasks', { ...draft, assigneeId: draft.assigneeId || null, dueDate: draft.dueDate || null }), 'Task created.', () => { setDraft(EMPTY_TASK); setNewTask(false); }); }}>
            <h2>Assign a new task</h2><label>Task title<input required maxLength={200} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} placeholder="What needs to be done?" /></label>
            <label>Details<textarea maxLength={10000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} placeholder="Add context and what a good result looks like" /></label>
            <div className="staff-fields"><label>Assign to<select value={draft.assigneeId} onChange={event => setDraft({ ...draft, assigneeId: event.target.value })}><option value="">Unassigned</option>{members.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Priority<select value={draft.priority} onChange={event => setDraft({ ...draft, priority: event.target.value })}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></select></label><label>Due date<input type="date" value={draft.dueDate} onChange={event => setDraft({ ...draft, dueDate: event.target.value })} /></label></div>
            <button className="staff-primary" disabled={busy || !draft.title.trim()}>Create task</button>
          </form>}
          <div className="staff-toolbar"><label className="staff-search"><Search size={18} /><input aria-label="Search tasks" placeholder="Search tasks…" value={query} onChange={event => setQuery(event.target.value)} /></label><label className="staff-check"><input type="checkbox" checked={mine} onChange={event => setMine(event.target.checked)} />My tasks only</label><span>Updates every 10 seconds</span></div>
          <div className="staff-board">{Object.entries(STATUSES).map(([status, label]) => <section className={`staff-column staff-${status.toLowerCase()}`} key={status}><h2>{label}<span>{visibleTasks.filter(task => task.status === status).length}</span></h2>{visibleTasks.filter(task => task.status === status).map(task => <article className="staff-task" key={task.id}>
            <span className={`staff-priority staff-${task.priority.toLowerCase()}`}>{task.priority.toLowerCase()} priority</span><h3>{task.title}</h3>{task.description && <p className="staff-description">{task.description}</p>}
            <p className="staff-assignee"><Users size={15} />{members.find(person => person.id === task.assigneeId)?.name || 'Unassigned'}</p>
            {task.dueDate && <p className={task.status !== 'DONE' && task.dueDate < new Date().toLocaleDateString('en-CA') ? 'staff-overdue' : 'staff-due'}>Due {task.dueDate}</p>}
            {(manager || task.assigneeId === me.id) && <label>Status<select aria-label={`Status for ${task.title}`} disabled={busy} value={task.status} onChange={event => changeTask(task, { status: event.target.value })}>{Object.entries(STATUSES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>}
            {manager && <details><summary>Edit assignment</summary><label>Assignee<select disabled={busy} value={task.assigneeId || ''} onChange={event => changeTask(task, { assigneeId: event.target.value || null })}><option value="">Unassigned</option>{members.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Priority<select disabled={busy} value={task.priority} onChange={event => changeTask(task, { priority: event.target.value })}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></select></label><label>Due date<input disabled={busy} type="date" value={task.dueDate || ''} onChange={event => changeTask(task, { dueDate: event.target.value || null })} /></label></details>}
          </article>)}{!visibleTasks.some(task => task.status === status) && <p className="staff-column-empty">No tasks here</p>}</section>)}</div>
        </>}
        {tab === 'chat' && <section className="staff-panel staff-chat"><div className="staff-chat-heading"><h2>Team room</h2><span>Visible to all staff · updates every 10 seconds</span></div>
          {messages.length >= 100 && moreMessages && <button disabled={busy} onClick={() => mutate(async () => { const { data } = await api.get(`/staff/messages?before=${messages[0].id}`); setMoreMessages(data.length === 100); setMessages(previous => [...new Map([...data, ...previous].map(item => [item.id, item])).values()].sort((a, b) => a.id - b.id)); }, 'Older messages loaded.')}>Load earlier messages</button>}
          <div className="staff-messages" role="log" aria-label="Team messages">{messages.length === 0 && <div className="staff-empty"><MessageSquare size={32} /><h2>Start the conversation</h2><p>Share an update or ask the team a question.</p></div>}{messages.map(item => <article key={item.id} className={item.authorId === me.id ? 'staff-message staff-own' : 'staff-message'}><div><strong>{item.author}</strong><time>{dateLabel(item.createdAt)}</time></div><p>{item.body}</p></article>)}</div>
          <form className="staff-compose" onSubmit={event => { event.preventDefault(); mutate(() => api.post('/staff/messages', { body: message }), 'Message sent.', () => setMessage('')); }}><label className="staff-grow">Message the team<textarea required maxLength={4000} value={message} onChange={event => setMessage(event.target.value)} placeholder="Write a message…" /></label><button className="staff-primary" disabled={busy || !message.trim()}>Send message</button></form>
        </section>}
        {tab === 'files' && <section className="staff-panel"><div className="staff-toolbar"><label className="staff-search"><Search size={18} /><input aria-label="Search shared files" placeholder="Find a file…" value={query} onChange={event => setQuery(event.target.value)} /></label><label className="staff-upload">Upload a file<input aria-label="Upload a file" disabled={busy || !me.filesEnabled} type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.epub,.zip,.jpg,.jpeg,.png,.webp,.mp3,.mp4" onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (!file) return; if (file.size === 0 || file.size > 50 * 1024 * 1024) { setError('Choose a nonempty file up to 50 MB.'); return; } const form = new FormData(); form.append('file', file); mutate(() => api.post('/staff/files', form, { headers: { 'Content-Type': 'multipart/form-data' } }), 'File shared with the team.'); }} /></label></div><p className="staff-muted">Documents, spreadsheets, presentations, images, ZIP, MP3 and MP4 · up to 50 MB. Downloads are restricted to current staff.</p>{!me.filesEnabled && <p className="staff-alert">Uploads need private file storage to be configured by your administrator.</p>}
          <div className="staff-file-list">{files.filter(file => file.filename.toLowerCase().includes(query.toLowerCase())).map(file => <article className="staff-file" key={file.id}><FolderOpen size={24} /><div className="staff-grow"><h3>{file.filename}</h3><p>{sizeLabel(file.sizeBytes)} · {file.author} · {dateLabel(file.createdAt)}</p></div><button disabled={busy} aria-label={`Download ${file.filename}`} onClick={() => mutate(async () => { const { data } = await api.get(`/staff/files/${file.id}/download`); const url = new URL(data.url); if (url.protocol !== 'https:') throw new Error('Invalid download URL'); window.location.assign(url.href); }, 'Download started.')}><Download size={18} /><span>Download</span></button>{(manager || file.uploadedBy === me.id) && <button disabled={busy} aria-label={`Remove ${file.filename}`} onClick={() => { if (window.confirm(`Remove ${file.filename} from shared files?`)) mutate(() => api.delete(`/staff/files/${file.id}`), 'File removed from the list.'); }}>Remove</button>}</article>)}</div>{!files.length && <div className="staff-empty"><FolderOpen size={36} /><h2>No shared files yet</h2><p>Upload the first file your team needs.</p></div>}{files.length > 0 && !files.some(file => file.filename.toLowerCase().includes(query.toLowerCase())) && <p className="staff-empty">No files match your search.</p>}
        </section>}
        {tab === 'people' && <section className="staff-panel">{me.role === 'ADMIN' && <>
          <form className="staff-member-form" onSubmit={event => { event.preventDefault(); mutate(async () => { const { data } = await api.post('/staff/invitations', member); setInviteUrl(data.url); }, member.sendEmail ? 'Invitation created. Email delivery requested; you can also copy the link below.' : 'Invitation link created.'); }}>
            <div><h2>Invite an employee</h2><p>Invite by email or create a single-use link. Access starts only when the worker accepts.</p></div>
            <label>Invitation method<select value={member.sendEmail ? 'email' : 'link'} onChange={event => setMember({ ...member, sendEmail: event.target.value === 'email' })}><option value="email">Send email invitation</option><option value="link">Create invite link</option></select></label>
            <label>Staff role<select value={member.role} onChange={event => setMember({ ...member, role: event.target.value })}><option value="EMPLOYEE">Employee</option><option value="MANAGER">Manager</option></select></label>
            <label>{member.sendEmail ? 'Employee email' : 'Restrict to email (optional)'}<input type="email" required={member.sendEmail} value={member.email} maxLength={254} onChange={event => setMember({ ...member, email: event.target.value })} placeholder="worker@example.com" /></label>
            <button className="staff-primary" disabled={busy}>{member.sendEmail ? 'Send invitation' : 'Create invite link'}</button>
          </form>
          {inviteUrl && <div className="staff-panel"><label>Invitation link<input readOnly value={inviteUrl} onFocus={event => event.target.select()} /></label><button onClick={async () => { try { await navigator.clipboard.writeText(inviteUrl); setNotice('Invitation link copied.'); } catch { setNotice('Select and copy the invitation link above.'); } }}>Copy invite link</button><p className="staff-muted">Valid for seven days. Share this single-use link only with the intended worker.</p></div>}
          {invitations.length > 0 && <div className="staff-panel"><h2>Pending invitations</h2>{invitations.map(invite => <div className="staff-file" key={invite.id}><div className="staff-grow"><strong>{invite.email || 'Invite link'}</strong><p>{invite.role.toLowerCase()} · Expires {dateLabel(invite.expiresAt)}</p></div><button disabled={busy} onClick={() => mutate(() => api.delete(`/staff/invitations/${invite.id}`), 'Invitation revoked.')}>Revoke invitation</button></div>)}</div>}
        </>}
          <p className="staff-muted">Managers assign work. Employees update their own tasks. Only admins manage access.</p><div className="staff-people">{members.map(person => <article key={person.id}><span className="staff-avatar">{person.name?.slice(0, 1).toUpperCase()}</span><div className="staff-grow"><h3>{person.name}</h3><p>{person.role.toLowerCase()}{person.id === me.id ? ' · You' : ''}</p></div>{me.role === 'ADMIN' && person.role !== 'ADMIN' && <button disabled={busy} onClick={() => { if (window.confirm(`Remove staff access for ${person.name}? Their tasks will become unassigned.`)) mutate(() => api.delete(`/staff/members/${person.id}`), 'Staff access removed.'); }}>Remove access</button>}</article>)}</div>
        </section>}
      </>}
    </div>
  </div>;
}

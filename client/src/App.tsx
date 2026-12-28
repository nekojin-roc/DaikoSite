import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import i18n, { changeLanguage, supportedLanguage, type Language } from './i18n/config';
import { appearances, useAppearance } from './Appearance';
import GroupManagement, { type Group } from './GroupManagement';
import MemberRequestForm, { type MemberRequestPayload } from './MemberRequestForm';
import RequestEditForm, { type RequestUpdate } from './RequestEditForm';
import { nextJstDay, startOfJstDay } from './event-day';
import { version } from '../package.json';
import { ArrowLeft, ArrowRight, CalendarDays, Check, ChevronRight, ClipboardList, Clock3, History, Image as ImageIcon, Layers3, LogOut, Pencil, Plus, Settings as SettingsIcon, Sparkles, Trash2, UserRound, UsersRound, X } from 'lucide-react';

const daikoLogo = new URL('./assets/daiko-logo.jpg', import.meta.url).href;
const picklesLogo = new URL('./assets/pickles.png', import.meta.url).href;

function BrandLogo({className}: {className: string}) {
  const { appearance } = useAppearance();
  return <img className={className} src={appearance === 'pickles' ? picklesLogo : daikoLogo} alt=""/>;
}

type User = { id: string; name: string; email: string; role: string };
type Event = { id: string; name: string; groupName: string; groupId: string | null; startsAt: string; imageUrl: string | null; requestCount: number; totalRequestCount: number };
type RequestItem = { id: string; type: string; finishedAt?: string | null; memberName?: string | null; offeringName?: string | null; imageUrl?: string | null; amount: number | null; message: string; createdAt: string; user?: {name: string; email: string}; event?: Pick<Event, 'id' | 'name' | 'groupName' | 'groupId' | 'startsAt'> };
type NewEvent = Pick<Event, 'name' | 'startsAt'> & { groupId: string; imageUrl: string };
type View = 'events' | 'requests' | 'admin' | 'past' | 'groups' | 'settings';

class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, { credentials: 'include', ...options, headers: { ...(options.body ? {'Content-Type': 'application/json'} : {}), ...options.headers } });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(data.message || data.error || `Something went wrong (${response.status}).`, response.status);
  }
  return response.status === 204 ? undefined as T : response.json();
}
const post = <T,>(path: string, body: object = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
const date = (value: string, options: Intl.DateTimeFormatOptions) => new Date(value).toLocaleDateString(i18n.resolvedLanguage, options);
const eventDate = (value: string) => date(value, {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Tokyo'});
const time = (value: string) => `${new Date(value).toLocaleString(i18n.resolvedLanguage, {hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Tokyo'})} JST`;
const submitted = (value: string) => new Date(value).toLocaleString(i18n.resolvedLanguage, {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'});
const errorText = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.';

const byEventDate = (a: Event, b: Event) => Date.parse(a.startsAt) - Date.parse(b.startsAt);

function canEditRequest(request: RequestItem, today: number) {
  return !request.finishedAt && !!request.event && new Date(request.event.startsAt).getTime() >= today;
}

function App() {
  const { t } = useTranslation();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState<Event[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [myRequests, setMyRequests] = useState<RequestItem[]>([]);
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [view, setView] = useState<View>('events');
  const [selected, setSelected] = useState<Event | null>(null);
  const [queueEvent, setQueueEvent] = useState<Event | null>(null);
  const [queue, setQueue] = useState<RequestItem[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState('');
  const [completedQueue, setCompletedQueue] = useState<RequestItem[]>([]);
  const [completedLoading, setCompletedLoading] = useState(false);
  const [completedError, setCompletedError] = useState('');
  const queueSequence = useRef(0);
  const activeSequence = useRef(0);
  const completedSequence = useRef(0);
  const openQueueEventId = useRef<string | null>(null);
  const [accountReady, setAccountReady] = useState(() => new URLSearchParams(window.location.search).get('account') === 'ready');
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [finishingId, setFinishingId] = useState<string | null>(null);
  const [today, setToday] = useState(startOfJstDay);
  const admin = user?.role?.toUpperCase() === 'ADMIN';
  const upcomingEvents = events.filter(event => new Date(event.startsAt).getTime() >= today);
  const pastEvents = events.filter(event => new Date(event.startsAt).getTime() < today).reverse();
  const activeEditId = myRequests.some(request => request.id === editingRequestId && canEditRequest(request, today)) ? editingRequestId : null;
  const eventListView = (view === 'events' && !selected) || (admin && ((view === 'admin' && !showCreate && !queueEvent) || (view === 'past' && !queueEvent)));

  const loadEvents = async () => { const result = await api<{events: Event[]}>('/daiko-api/events'); setEvents([...result.events].sort(byEventDate)); };
  const loadGroups = async () => { const result = await api<{groups: Group[]}>('/daiko-api/groups'); setGroups(result.groups); };
  const loadMyRequests = async () => { const result = await api<{requests: RequestItem[]}>('/daiko-api/my-requests'); setMyRequests(result.requests); };
  const initialize = async () => { const result = await api<{user: User | null}>('/daiko-api/session'); setUser(result.user); if (result.user) { const isAdmin = result.user.role?.toUpperCase() === 'ADMIN'; setView(isAdmin ? 'admin' : 'events'); await Promise.all([loadEvents(), loadGroups(), ...(isAdmin ? [] : [loadMyRequests()])]); } };
  useEffect(() => { initialize().catch(e => setError(errorText(e))).finally(() => setLoading(false)); }, []);
  useEffect(() => {
    if (!accountReady) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('account');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    } catch { /* The sign-in notice still works if browser history is unavailable. */ }
  }, [accountReady]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refreshDay = () => {
      clearTimeout(timer);
      const now = Date.now();
      setToday(startOfJstDay(now));
      timer = setTimeout(refreshDay, nextJstDay(now) - now + 50);
    };
    const onVisibility = () => { if (document.visibilityState === 'visible') refreshDay(); };
    refreshDay();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  const signIn = async (email: string, password: string) => { setBusy(true); setError(''); try { await post('/api/auth/sign-in/email', {email, password}); await initialize(); setAccountReady(false); } catch(e) { setError(errorText(e)); } finally {setBusy(false);} };
  const closeQueue = () => { queueSequence.current += 1; activeSequence.current += 1; completedSequence.current += 1; openQueueEventId.current = null; setQueueEvent(null); setQueue([]); setQueueLoading(false); setQueueError(''); setCompletedQueue([]); setCompletedLoading(false); setCompletedError(''); };
  const signOut = async () => { setBusy(true); try { await post('/api/auth/sign-out'); setUser(null); setView('events'); setSelected(null); closeQueue(); setEvents([]); setGroups([]); setMyRequests([]); setEditingRequestId(null); setShowCreate(false); setNotice(''); setAccountReady(false); } catch(e) {setError(errorText(e));} finally {setBusy(false);} };
  const navigate = (next: View) => {setView(next); setSelected(null); closeQueue(); setEditingRequestId(null); setShowCreate(false); setError(''); setNotice('');};
  const loadCompleted = async (eventId: string, queueVersion: number) => {
    const version = ++completedSequence.current;
    setCompletedLoading(true);
    setCompletedError('');
    try {
      const result = await api<{requests: RequestItem[]}>(`/daiko-api/events/${encodeURIComponent(eventId)}/requests/completed`);
      if (queueSequence.current === queueVersion && completedSequence.current === version) setCompletedQueue(result.requests);
    } catch (e) {
      if (queueSequence.current === queueVersion && completedSequence.current === version) setCompletedError(errorText(e));
    } finally {
      if (queueSequence.current === queueVersion && completedSequence.current === version) setCompletedLoading(false);
    }
  };
  const loadActiveQueue = async (eventId: string, version: number) => {
    const activeVersion = ++activeSequence.current;
    setQueueLoading(true);
    setQueueError('');
    try {
      const result = await api<{requests: RequestItem[]}>(`/daiko-api/events/${encodeURIComponent(eventId)}/requests`);
      if (queueSequence.current === version && activeSequence.current === activeVersion) setQueue(result.requests);
    } catch(e) { if (queueSequence.current === version && activeSequence.current === activeVersion) setQueueError(errorText(e)); }
    finally { if (queueSequence.current === version && activeSequence.current === activeVersion) setQueueLoading(false); }
  };
  const selectQueue = (event: Event) => {
    const version = ++queueSequence.current;
    openQueueEventId.current = event.id;
    setQueueEvent(event); setQueue([]); setCompletedQueue([]); setError('');
    void loadActiveQueue(event.id, version);
    void loadCompleted(event.id, version);
  };
  const submitRequests = async (event: Event, requests: MemberRequestPayload[]) => {
    setBusy(true);
    setError('');
    try {
      const result = await post<{ requests: RequestItem[] }>(
        `/daiko-api/events/${encodeURIComponent(event.id)}/requests/batch`, { requests }
      );
      setMyRequests(current => [...current, ...result.requests.map(item => ({...item, event}))]);
      setEvents(current => current.map(item => item.id === event.id
        ? {
            ...item,
            requestCount: item.requestCount + result.requests.length,
            totalRequestCount: item.totalRequestCount + result.requests.length,
          }
        : item));
      setSelected(null);
      setNotice(result.requests.length === 1
        ? 'Your request has been submitted. You can find it in My requests.'
        : 'Your requests have been submitted. You can find them in My requests.');
    } finally {
      setBusy(false);
    }
  };
  const saveRequest = async (id: string, update: RequestUpdate) => {
    setBusy(true);
    setError('');
    try {
      const saved = await api<RequestItem>(`/daiko-api/requests/${encodeURIComponent(id)}`, {
        method: 'PATCH', body: JSON.stringify(update),
      });
      setMyRequests(current => current.map(item => item.id === id ? saved : item));
      setNotice('Request updated.');
    } catch (cause) {
      if (!(cause instanceof ApiError) || (cause.status !== 404 && cause.status !== 409)) throw cause;
      setError(cause.message);
      await loadMyRequests().catch(() => {});
    } finally {
      setBusy(false);
    }
    setEditingRequestId(current => current === id ? null : current);
  };
  const finishRequest = async (id: string) => {
    if (finishingId) return;
    const eventId = queueEvent?.id;
    setFinishingId(id);
    setError('');
    try {
      await post(`/daiko-api/requests/${encodeURIComponent(id)}/finish`);
      if (eventId) setEvents(current => current.map(item => item.id === eventId ? {...item, requestCount: Math.max(0, item.requestCount - 1)} : item));
      if (eventId && openQueueEventId.current === eventId) {
        const version = queueSequence.current;
        setQueue(current => current.filter(item => item.id !== id));
        setNotice('Request finished.');
        void loadActiveQueue(eventId, version);
        void loadCompleted(eventId, version);
      }
    } catch(e) { if (openQueueEventId.current === eventId) setError(errorText(e)); } finally { setFinishingId(null); }
  };
  const createEvent = async (values: NewEvent) => {
    setBusy(true);
    setError('');
    try {
      const created = await post<Event>('/daiko-api/events', values);
      setEvents(current => [...current, created].sort(byEventDate));
      setShowCreate(false);
      setNotice('Event added successfully.');
    } catch(e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const deleteEvent = async (event: Event) => {
    if (busy || queueLoading || completedLoading || queueError || completedError || finishingId) return;
    const expectedCount = new Set([...queue, ...completedQueue].map(item => item.id)).size;
    if (!window.confirm(t('Delete {{name}} and all associated requests ({{total}} pending and completed in total)? This cannot be undone.', {name: event.name, total: expectedCount}))) return;
    setBusy(true);
    setError('');
    try {
      await api<void>(`/daiko-api/events/${encodeURIComponent(event.id)}?expectedRequestCount=${expectedCount}`, {method: 'DELETE'});
      setEvents(current => current.filter(item => item.id !== event.id));
      if (openQueueEventId.current === event.id) closeQueue();
      setNotice('Event deleted successfully.');
    } catch(e) {
      if (openQueueEventId.current !== event.id) return;
      setError(errorText(e));
      if (e instanceof ApiError && e.status === 409) {
        const version = queueSequence.current;
        await Promise.all([loadActiveQueue(event.id, version), loadCompleted(event.id, version)]);
      }
    } finally { setBusy(false); }
  };

  if (loading) return <div className="loading"><span className="spinner"/> {t("Loading Daiko…")}</div>;
  if (!user) return <Login onSubmit={signIn} busy={busy} error={error} accountReady={accountReady}/>;
  return <div className={eventListView ? 'app-shell event-list-screen' : 'app-shell'}>
    <aside className="sidebar">
      <div className="brand"><BrandLogo className="brand-mark"/><span>Daiko</span></div>
      <div className="nav-label">{admin ? t('MANAGE') : t('YOUR SPACE')}</div>
      <nav className="navigation" aria-label={t("Main navigation")}>
        {admin ? <><button className={view === 'admin' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('admin')}><Layers3 size={17}/> {t("Event management")}</button><button className={view === 'past' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('past')}><History size={17}/> {t("Past events")}</button></> : <><button className={view === 'events' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('events')}><CalendarDays size={17}/> {t("Events")}</button><button className={view === 'requests' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('requests')}><ClipboardList size={17}/> {t("My requests")}</button></>}
        <button className={view === 'settings' || view === 'groups' ? 'nav-item active' : 'nav-item'} onClick={() => navigate('settings')}><SettingsIcon size={17}/> {t('Settings')}</button>
      </nav>
      <div className="sidebar-bottom"><div className="profile"><span className="avatar">{(user.name || user.email).slice(0,1).toUpperCase()}</span><span className="profile-text"><strong>{user.name}</strong><small>{user.email}</small></span></div><button className="signout" onClick={signOut} disabled={busy}><LogOut size={16}/> {t("Sign out")}</button></div>
    </aside>
    <div className={eventListView ? "main-wrap event-list-layout" : "main-wrap"}>
      <header className="mobile-header"><div className="brand"><BrandLogo className="brand-mark"/>Daiko</div><button className="icon-button" aria-label={t("Sign out")} title={t("Sign out")} onClick={signOut} disabled={busy}><LogOut size={18}/></button></header>
      <div className="mobile-nav">{admin ? <><button className={view === 'admin' ? 'active' : ''} onClick={() => navigate('admin')}>{t("Manage")}</button><button className={view === 'past' ? 'active' : ''} onClick={() => navigate('past')}>{t("Past events")}</button></> : <><button className={view === 'events' ? 'active' : ''} onClick={() => navigate('events')}>{t("Events")}</button><button className={view === 'requests' ? 'active' : ''} onClick={() => navigate('requests')}>{t("My requests")}</button></>}<button className={view === 'settings' || view === 'groups' ? 'active' : ''} onClick={() => navigate('settings')}>{t('Settings')}</button></div>
      <main className="content">
        {error && <div className="alert error" role="alert">{t(error, {defaultValue: error})}<button aria-label={t("Dismiss")} onClick={() => setError('')}><X size={16}/></button></div>}
        {notice && <div className="alert success" role="status"><Check size={17}/>{t(notice, {defaultValue: notice})}<button aria-label={t("Dismiss")} onClick={() => setNotice('')}><X size={16}/></button></div>}
        {view === 'events' && !selected && <><div className="page-heading"><div><h1>{t("Find your next event")}</h1></div></div><div className="section-heading"><div><h2>{t("Events")}</h2></div></div><div className="event-list" role="region" aria-label={t("Events")} tabIndex={0}>{upcomingEvents.length ? upcomingEvents.map(event => <EventCard key={event.id} event={event} onClick={() => {setError(''); setNotice(''); setSelected(event);}}/>) : <Empty icon={<CalendarDays size={22}/>} title={t("No events yet")} text={t("Events will appear here once they’ve been added.")}/>}</div></>}
        {view === 'events' && selected && <MemberRequestForm key={selected.id} event={selected} closed={new Date(selected.startsAt).getTime() < today} group={groups.find(group => group.id === selected.groupId)} busy={busy} onBack={() => setSelected(null)} onSubmit={requests => submitRequests(selected, requests)}/>}
        {view === 'requests' && <>
          <div className="page-heading"><div><h1>{t('My requests')}</h1></div><button className="button primary" onClick={() => navigate('events')}><Plus size={16}/> {t('New request')}</button></div>
          <div className="section-heading"><div><h2>{t('Request history')}</h2></div><span className="count">{t('totalCount', {count: myRequests.length})}</span></div>
          <div className="request-list">
            {myRequests.length ? myRequests.map(request => <RequestCard
              key={request.id}
              request={request}
              onEdit={canEditRequest(request, today) ? () => {setEditingRequestId(request.id); setError(''); setNotice('');} : undefined}
              editDisabled={busy || activeEditId !== null}
              editor={activeEditId === request.id ? <RequestEditForm
                request={request}
                group={groups.find(group => group.id === request.event?.groupId)}
                onSave={update => saveRequest(request.id, update)}
                onCancel={() => setEditingRequestId(null)}
              /> : undefined}
            />) : <Empty icon={<ClipboardList size={22}/>} title={t('Nothing here yet')} text={t('Once you submit a request, you’ll see it here.')}/>}
          </div>
        </>}
        {admin && view === 'admin' && !showCreate && !queueEvent && <><div className="page-heading admin-event-heading"><div><h1>{t("Event management")}</h1></div><button className="button primary" onClick={() => setShowCreate(true)}><Plus size={16}/> {t("Add event")}</button></div><div className="event-list" role="region" aria-label={t("Events")} tabIndex={0}>{upcomingEvents.length ? upcomingEvents.map(event => <EventCard key={event.id} event={event} admin onClick={() => selectQueue(event)}/>) : <Empty icon={<CalendarDays size={22}/>} title={t("No upcoming events")} text={t("Add an event to start receiving requests.")}/>}</div></>}
        {admin && view === 'past' && !queueEvent && <><div className="page-heading"><div><h1>{t("Past events")}</h1></div></div><div className="section-heading"><div><h2>{t("Event history")}</h2></div></div><div className="event-list" role="region" aria-label={t("Events")} tabIndex={0}>{pastEvents.length ? pastEvents.map(event => <EventCard key={event.id} event={event} admin countTotal onClick={() => selectQueue(event)}/>) : <Empty icon={<History size={22}/>} title={t("No past events")} text={t("Past events will appear here.")}/>}</div></>}
        {admin && view === 'admin' && showCreate && <CreateEvent groups={groups} busy={busy} onBack={() => setShowCreate(false)} onSubmit={createEvent}/>}
        {admin && (view === 'admin' || view === 'past') && queueEvent && <>
          <button className="back" onClick={closeQueue}><ArrowLeft size={16}/> {view === 'past' ? t('Past events') : t('Upcoming events')}</button>
          <div className="page-heading"><div><h1>{queueEvent.name}</h1></div><div className="queue-actions">{!queueLoading && !queueError && <span className="count">{t('requestCount', {count: queue.length})}</span>}<button type="button" className="button danger" onClick={() => deleteEvent(queueEvent)} disabled={busy || queueLoading || completedLoading || !!queueError || !!completedError || !!finishingId}><Trash2 size={16}/> {t('Delete event')}</button></div></div>
          <div className="section-heading"><div><h2>{t("Request queue")}</h2></div></div>
          {queueLoading ? <div className="loading-inline" role="status">{t("Loading queue…")}</div> : queueError ? <div className="alert error" role="alert"><span>{t('Could not load the request queue.')}</span><button type="button" className="text-button" onClick={() => void loadActiveQueue(queueEvent.id, queueSequence.current)}>{t('Retry')}</button></div> : <div className="request-list">{queue.length ? queue.map((request, index) => <RequestCard key={request.id} request={request} position={index + 1} onFinish={() => finishRequest(request.id)} finishing={finishingId === request.id} finishDisabled={busy || !!finishingId}/>) : <Empty icon={<ClipboardList size={22}/>} title={t("The queue is empty")} text={t("Requests for this event will appear here as they come in.")}/>}</div>}
          <section className="completed-requests" aria-labelledby="completed-requests-heading">
            <div className="section-heading"><h2 id="completed-requests-heading">{t('Completed requests')}</h2>{!completedLoading && !completedError && <span className="count">{t('requestCount', {count: completedQueue.length})}</span>}</div>
            {completedLoading ? <div className="loading-inline" role="status">{t('Loading completed requests…')}</div> : completedError ? <div className="alert error" role="alert"><span>{t('Could not load completed requests.')}</span><button type="button" className="text-button" onClick={() => void loadCompleted(queueEvent.id, queueSequence.current)}>{t('Retry')}</button></div> : <div className="request-list">{completedQueue.length ? completedQueue.map(request => <RequestCard key={request.id} request={request}/>) : <Empty icon={<Check size={22}/>} title={t('No completed requests yet')} text={t('Finished requests for this event will appear here.')}/>}</div>}
          </section>
        </>}
        {admin && view === 'groups' && <GroupManagement groups={groups} onBack={() => navigate('settings')} onReload={async () => {await Promise.all([loadGroups(), loadEvents()]);}}/>}
        {view === 'settings' && <Settings onManageGroups={admin ? () => navigate('groups') : undefined}/>}
      </main>
    </div>
  </div>;
}


function Settings({onManageGroups}: {onManageGroups?: () => void}) {
  const { t, i18n: currentI18n } = useTranslation();
  const { appearance, setAppearance } = useAppearance();
  const [build, setBuild] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<{build: number}>('/daiko-api/build', {signal: controller.signal, cache: 'no-store'})
      .then(result => {
        if (Number.isSafeInteger(result.build) && result.build >= 0) setBuild(result.build);
      })
      .catch(() => { /* Keep the build number unavailable if the API cannot be reached. */ });
    return () => controller.abort();
  }, []);
  const labels = {auto: 'Auto', dark: 'Dark', bright: 'Bright', pickles: 'Pickles'} as const;
  return <><div className="page-heading"><h1>{t('Settings')}</h1></div><section className="panel settings-panel" aria-labelledby="preferences-title">
    <div className="panel-title"><h2 id="preferences-title">{t('Preferences')}</h2></div>
    <div className="settings-field"><div><label htmlFor="preferred-language">{t('Language')}</label></div>
      <div className="language-select">
        <select id="preferred-language" value={supportedLanguage(currentI18n.resolvedLanguage ?? currentI18n.language)} onChange={event => void changeLanguage(event.target.value as Language)}>
          <option value="en" lang="en">English</option><option value="zh" lang="zh">中文</option><option value="ja" lang="ja">日本語</option>
        </select>
      </div>
    </div>
    <div className="settings-field"><div><span id="appearance-label" className="settings-label">{t('Appearance')}</span></div>
      <div className="appearance-toggle" role="group" aria-labelledby="appearance-label">{appearances.map(value => <button type="button" key={value} aria-pressed={appearance === value} className={appearance === value ? 'selected' : ''} onClick={() => setAppearance(value)}>{t(labels[value])}</button>)}</div>
    </div>
  </section>{onManageGroups && <section className="panel settings-panel about-panel" aria-labelledby="groups-title"><div className="panel-title"><h2 id="groups-title">{t('Groups')}</h2></div><button type="button" className="button secondary" onClick={onManageGroups}><UsersRound size={16}/> {t('Manage groups')}</button></section>}<section className="panel settings-panel about-panel" aria-labelledby="about-title">
    <div className="panel-title"><h2 id="about-title">{t('About')}</h2></div>
    <div className="settings-field"><span className="settings-label">{t('Version')}</span><span className="about-version">{version} ({t('Build')} {build ?? '—'})</span></div>
    <p className="about-copyright">{t('copyrightNotice', {year: new Date().getFullYear()})}</p>
  </section></>;
}

function Login({onSubmit, busy, error, accountReady}: {onSubmit: (email: string, password: string) => void; busy: boolean; error: string; accountReady: boolean}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const localHostname = window.location.hostname;
  const parcelHubOrigin = localHostname === 'localhost' || localHostname === '127.0.0.1'
    ? `http://${localHostname}:5173`
    : 'https://parcelhub.nekoj.in';
  return <main className="login-page"><div className="login-card"><BrandLogo className="login-icon"/><h1>{t("Login")}</h1>{accountReady && <div className="alert success" role="status">{t('Your ParcelHub account is ready. Sign in to Daiko to continue.')}</div>}{error && <div className="alert error" role="alert">{t(error, {defaultValue: error})}</div>}<form onSubmit={e => {e.preventDefault(); onSubmit(email, password);}}><label>{t("Email")}<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="you@example.com"/></label><label>{t("Password")}<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required placeholder={t("Enter your password")}/></label><button className="button primary full" disabled={busy}>{busy ? t('Signing in…') : t('Sign in')} <ArrowRight size={16}/></button></form><div className="login-divider"/><p className="login-help">{t("Use your ParcelHub account to sign in.")}<br/><a href={`${parcelHubOrigin}/auth?from=daiko`}>{t('Create an account')} <ArrowRight size={13}/></a><br/><a href={`${parcelHubOrigin}/forgot-password`}>{t('Forgot your password?')} <ArrowRight size={13}/></a></p></div></main>;
}
function EventCard({event, onClick, admin = false, countTotal = false}: {event: Event; onClick: () => void; admin?: boolean; countTotal?: boolean}) {
  const { t } = useTranslation();
  const [broken, setBroken] = useState(false);
  return <button className="event-card" onClick={onClick}><div className="event-image">{event.imageUrl && !broken ? <img src={event.imageUrl} alt="" onError={() => setBroken(true)}/> : <div className="image-placeholder"><Sparkles size={23}/><span>DAIKO EVENT</span></div>}</div><div className="event-info"><div className="event-date"><CalendarDays size={14}/>{eventDate(event.startsAt)} <span>·</span> {time(event.startsAt)}</div><h3>{event.name}</h3><p>{event.groupName}</p>{admin && <span className="queue-count">{t('requestCount', {count: (countTotal ? event.totalRequestCount : event.requestCount) ?? 0})}</span>}</div><div className="event-action"><span>{admin ? t('View queue') : t('Make a request')}</span><ChevronRight size={18}/></div></button>;
}
function CreateEvent({onBack, onSubmit, busy, groups}: {onBack: () => void; onSubmit: (values: NewEvent) => void; busy: boolean; groups: Group[]}) {
  const { t } = useTranslation();
 const [name, setName] = useState('');
 const [groupId, setGroupId] = useState('');
 const [startsAt, setStartsAt] = useState('');
 const [eventUrl, setEventUrl] = useState('');
 const [manualImageUrl, setManualImageUrl] = useState('');
 const [importedImageUrl, setImportedImageUrl] = useState('');
 const [imageFailed, setImageFailed] = useState(false);
 const [importStatus, setImportStatus] = useState<'idle' | 'waiting' | 'loading' | 'success' | 'error'>('idle');
 const [importMessage, setImportMessage] = useState('');
 const importTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
 const importController = useRef<AbortController | null>(null);
 const importSequence = useRef(0);
 const lastAttempt = useRef('');
 const nameEdited = useRef(false);
 const imageEdited = useRef(false);
 const startsAtEdited = useRef(false);
 const nameRevision = useRef(0);
 const imageRevision = useRef(0);
 const sourceUrl = eventImportUrl(eventUrl);
 const importing = importStatus === 'waiting' || importStatus === 'loading';
 const imageUrl = manualImageUrl.trim() || importedImageUrl;

 const fetchEvent = useCallback(async (url: string, retry = false) => {
   if (importTimer.current) clearTimeout(importTimer.current);
   if (!url || (!retry && lastAttempt.current === url)) return;
   importController.current?.abort();
   const controller = new AbortController();
   importController.current = controller;
   const sequence = ++importSequence.current;
   const startingNameRevision = nameRevision.current;
   const startingImageRevision = imageRevision.current;
   lastAttempt.current = url;
   setImportStatus('loading');
   setImportMessage('Fetching event details…');
   try {
     const result = await api<{name: string; imageUrl: string; startsAt?: string}>('/daiko-api/events/import', {
       method: 'POST', body: JSON.stringify({url}), signal: controller.signal,
     });
     if (controller.signal.aborted || sequence !== importSequence.current) return;
     const updateName = !nameEdited.current && nameRevision.current === startingNameRevision;
     const updateImage = !imageEdited.current && imageRevision.current === startingImageRevision;
     if (updateName) setName(result.name);
     if (result.startsAt && !startsAtEdited.current) setStartsAt(result.startsAt);
     if (updateImage) {
       setImportedImageUrl(result.imageUrl);
       setImageFailed(false);
     }
     setImportStatus('success');
     if (!updateName || !updateImage || startsAtEdited.current) {
       setImportMessage('Event details fetched. Your manual changes were kept; review the details below.');
     } else {
       setImportMessage(result.startsAt
         ? 'Event details fetched. Select a group below.'
         : 'Event title and main image fetched. Add the group, date and time below.');
     }
   } catch (error) {
     if (controller.signal.aborted || sequence !== importSequence.current) return;
     setImportStatus('error');
     setImportMessage(errorText(error));
   } finally {
     if (sequence === importSequence.current) importController.current = null;
   }
 }, []);

 useEffect(() => {
   if (!sourceUrl) return;
   setImportStatus('waiting');
   setImportMessage('Preparing to fetch the event…');
   importTimer.current = setTimeout(() => void fetchEvent(sourceUrl), 500);
   return () => {
     if (importTimer.current) clearTimeout(importTimer.current);
     importController.current?.abort();
     importSequence.current += 1;
   };
 }, [sourceUrl, fetchEvent]);

 useEffect(() => setImageFailed(false), [imageUrl]);

 const changeEventUrl = (value: string) => {
   setEventUrl(value);
   if ((eventImportUrl(value) || value.trim()) === (sourceUrl || eventUrl.trim())) return;
   if (importTimer.current) clearTimeout(importTimer.current);
   importController.current?.abort();
   importSequence.current += 1;
   lastAttempt.current = '';
   setImportStatus('idle');
   setImportMessage('');
   if (!nameEdited.current) setName('');
   if (!startsAtEdited.current) setStartsAt('');
   setImportedImageUrl('');
 };

 return <>
   <button className="back" onClick={onBack}><ArrowLeft size={16}/> {t("Event management")}</button>
   <div className="page-heading"><div><h1>{t("Add an event")}</h1></div></div>
   <form className="panel create-form" onSubmit={e => {
     e.preventDefault();
     if (busy || importing) return;
     const dateValue = new Date(`${String(new FormData(e.currentTarget).get('startsAt') || '')}+09:00`);
     if (!Number.isFinite(dateValue.getTime())) return;
     onSubmit({name: name.trim(), groupId, startsAt: dateValue.toISOString(), imageUrl});
   }}>
     <div className="event-import">
       <label htmlFor="event-source-url">{t("TicketDive, LivePocket, or TIGET event URL")}</label>
       <div className="event-import-row">
         <input id="event-source-url" type="text" inputMode="url" autoComplete="off" value={eventUrl} disabled={busy} placeholder="https://ticketdive.com/event/…" aria-describedby="event-import-help" onChange={e => changeEventUrl(e.target.value)} onBlur={() => {
           if (eventUrl.trim() && !sourceUrl) {
             setImportStatus('error');
             setImportMessage('Use an HTTPS TicketDive /event/, LivePocket /e/, or TIGET /events/ URL.');
           }
         }} onKeyDown={e => {
           if (e.key === 'Enter') {
             e.preventDefault();
             if (sourceUrl && !importing && !busy) void fetchEvent(sourceUrl, true);
           }
         }}/>
         <button type="button" className="button secondary" disabled={busy || importing || !sourceUrl} onClick={() => void fetchEvent(sourceUrl, true)}>{importing ? <><span className="spinner" aria-hidden="true"/> {t("Fetching…")}</> : importStatus === 'error' ? t('Retry fetch') : t('Fetch details')}</button>
       </div>
       <p id="event-import-help" className="field-help">{t("Imports the event title, original main image and performance start time when available.")}</p>
       {importMessage && <div className={`import-status ${importStatus}`} role={importStatus === 'error' ? 'alert' : 'status'}>{importStatus === 'success' && <Check size={15} aria-hidden="true"/>}<span>{t(importMessage, {defaultValue: importMessage})}{importStatus === 'error' && <> {sourceUrl ? t('You can retry or enter the details manually.') : t('You can also enter the details manually.')}</>}</span></div>}
     </div>
     <div className="panel-title"><h2>{t("Event details")}</h2></div>
     <label>{t("Event name")} <span className="required">*</span><input required maxLength={200} value={name} onChange={e => {nameEdited.current = true; nameRevision.current += 1; setName(e.target.value);}} placeholder={t("e.g. Spring Live 2026")}/></label>
     <label>{t("Group name")} <span className="required">*</span><select required value={groupId} onChange={e => setGroupId(e.target.value)}><option value="">{t("Select a group")}</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select>{groups.length === 0 && <small>{t("Add a group in Manage groups first.")}</small>}</label>
     <label>{t("Date and time")} <span className="required">*</span><input required type="datetime-local" name="startsAt" value={startsAt} onInput={e => {startsAtEdited.current = true; setStartsAt(e.currentTarget.value);}}/><small>{t("Use Japan Standard Time (JST).")}</small></label>
     <label>{t("Main visual URL")}<input type="url" value={manualImageUrl} onChange={e => {imageEdited.current = true; imageRevision.current += 1; setImportedImageUrl(''); setManualImageUrl(e.target.value);}} placeholder="https://example.com/event-image.jpg"/><small>{importedImageUrl ? t('Main image imported. Enter a direct image URL to replace it.') : t('Optional. Use a direct image link if you want to add your own visual.')}</small></label>
     {imageUrl && <div className="event-image-preview">
       {imageFailed ? <p className="preview"><ImageIcon size={16} aria-hidden="true"/> {t("Unable to preview this image. Check the URL or try fetching again.")}</p> : <img src={imageUrl} alt={name ? t('imageAlt', {name}) : t('Event main visual preview')} onError={() => setImageFailed(true)}/>}
       <div className="preview-caption"><span>{importedImageUrl ? t('Imported main visual') : t('Main visual preview')}</span><button type="button" className="text-button" onClick={() => {imageEdited.current = true; imageRevision.current += 1; setImportedImageUrl(''); setManualImageUrl('');}}>{t("Remove image")}</button></div>
     </div>}
     <div className="form-actions"><button type="button" className="button secondary" onClick={onBack}>{t("Cancel")}</button><button className="button primary" disabled={busy || importing || !name.trim() || !groupId}>{busy ? t('Adding…') : t('Add event')} <ArrowRight size={16}/></button></div>
   </form>
 </>;
}

function eventImportUrl(value: string): string {
 try {
   const url = new URL(value.trim());
   if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
   const ticketDive = ['ticketdive.com', 'www.ticketdive.com'].includes(url.hostname) && /^\/event\/[a-z\d_-]+\/?$/i.test(url.pathname);
   const livePocket = ['livepocket.jp', 't.livepocket.jp'].includes(url.hostname) && /^\/e\/[a-z\d_-]+\/?$/i.test(url.pathname);
   const tiget = url.hostname === 'tiget.net' && /^\/events\/\d+\/?$/.test(url.pathname);
   return ticketDive || livePocket || tiget ? `${url.origin}${url.pathname.replace(/\/$/, '')}` : '';
 } catch { return ''; }
}
type RequestCardProps = {
  request: RequestItem;
  position?: number;
  onFinish?: () => void;
  finishing?: boolean;
  finishDisabled?: boolean;
  onEdit?: () => void;
  editDisabled?: boolean;
  editor?: React.ReactNode;
};

function RequestCard({request, position, onFinish, finishing, finishDisabled, onEdit, editDisabled, editor}: RequestCardProps) {
  const { t } = useTranslation();
  return <article className="request-card">
    <div className="request-top">
      <div className="request-meta">
        {position && <span className="position">{String(position).padStart(2, '0')}</span>}
        <span className="badge">{request.offeringName || (request.type === 'CHEKI' ? t('Cheki') : t('Goods'))}</span>
        {request.amount != null && <span className="amount">× {request.amount}</span>}
        {request.finishedAt && <span className="badge finished-badge">{t('Finished')}</span>}
      </div>
      <time dateTime={request.createdAt}><Clock3 size={14}/>{submitted(request.createdAt)}</time>
    </div>
    {request.event && <><h3>{request.event.name}</h3><p className="request-subtitle">{request.event.groupName} · {eventDate(request.event.startsAt)}</p></>}
    {request.user && <div className="request-user"><UserRound size={15}/><strong>{request.user.name}</strong><span>{request.user.email}</span></div>}
    {request.memberName && <div className="request-member">{t('Member')}: <strong>{request.memberName}</strong></div>}
    {editor ?? <>
      <p className="request-message">{request.message}</p>
      {request.imageUrl && <a className="request-attachment" href={request.imageUrl} target="_blank" rel="noopener noreferrer"><img src={request.imageUrl} alt={t('Attached image')}/></a>}
      {onEdit && <div className="request-actions"><button type="button" className="button secondary" onClick={onEdit} disabled={editDisabled}><Pencil size={15} aria-hidden="true"/> {t('Edit request')}</button></div>}
    </>}
    {request.finishedAt && <p className="request-finished-at">{t('Finished on {{date}}', {date: submitted(request.finishedAt)})}</p>}
    {onFinish && <div className="request-actions"><button type="button" className="button secondary" onClick={onFinish} disabled={finishDisabled}><Check size={15}/> {finishing ? t('Finishing…') : t('Finish')}</button></div>}
  </article>;
}
function Empty({icon, title, text}: {icon: React.ReactNode; title: string; text: string}) {return <div className="empty"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p></div>;}
export default App;



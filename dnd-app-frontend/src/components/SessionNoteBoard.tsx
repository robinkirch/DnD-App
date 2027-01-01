'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { queryKeys, useInvalidate, useSessions } from '@/lib/queries';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { Session, SessionLog, SessionNote, SessionWithLogs } from '@/lib/types';
import { deleteSession, saveSession, updateSessionNote } from '@/lib/data-service';
import { Button } from './ui/button';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { PageHead } from './character/sheet-art';
import { Feather, History, PanelLeft, PlusCircle, ScrollText, Trash2 } from 'lucide-react';
import { SessionFormDialog } from './dialogs/session-form-dialog';
import { LogMessage, RefMarkdown } from './refs/ref-text';
import { RefEditor } from './refs/ref-editor';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { thumbnailUrl } from '@/lib/image-url';
import { useQueryClient } from '@tanstack/react-query';
import { markdownSearchText } from '@tavern/shared';
import { ListToolbar, useList } from './list/list-view';
import { cn } from '@/lib/utils';

interface SessionNoteBoardProps {
    campaignId: string;
    /** Kampagne hat ein Grimoire (ohne Grimoire gibt es keine Inhalte-DB). */
    hasGrimoire: boolean;
    /** DM der Kampagne (darf Sessions und Notizen bearbeiten). */
    isDm: boolean;
    /** Im Reiter „Chronik“: ohne eigenen Seitenkopf (den hat die Chronik), „Session anlegen“ als Zeile. */
    embedded?: boolean;
}

type TimelineItem =
  | { type: 'session'; data: SessionWithLogs; logs: SessionLog[]; timestamp: Date }
  | { type: 'orphaned_logs'; data: SessionLog[]; timestamp: Date };

/** Durchsuchbarer Eintrag: eine Session (mit Notiz) oder ein einzelnes Ereignis. */
type Entry =
  | { type: 'session'; id: string; time: Date; session: SessionWithLogs }
  | { type: 'log'; id: string; time: Date; session: SessionWithLogs | null; log: SessionLog };

const NO_SESSION = 'none';
const sessionLabel = (session: SessionWithLogs) => session.number == null ? session.name : `${session.number}: ${session.name}`;

export function SessionNoteBoard ({ hasGrimoire, campaignId, isDm, embedded = false }: SessionNoteBoardProps) {
  const { user } = useAuth();
  // DM der Kampagne (nicht die globale Rolle)
  const isDM = isDm;
  const { t } = useI18n();
  const { toast } = useToast();

  const [isFormOpen, setFormOpen] = useState(false);
  /** Geöffneter Eintrag der Listenansicht (Session-ID oder `NO_SESSION`). */
  const [opened, setOpened] = useState<string | null>(null);

  // Ohne Grimoire gibt es keine Inhalte-DB (Backend: 404).
  const sessionsQuery = useSessions(campaignId, hasGrimoire && !!campaignId);
  const isLoading = sessionsQuery.isPending && sessionsQuery.fetchStatus !== 'idle';
  const error = sessionsQuery.error?.message ?? null;
  const invalidate = useInvalidate();
  const reloadSessions = () => invalidate(queryKeys.sessions(campaignId));

  // Einzelne Ereignisse sieht nur der DM; Spieler sehen die Sessions mit ihren Notizen
  const entries = useMemo<Entry[]>(() => {
    if (!sessionsQuery.data) return [];
    const { sessions, unassignedLogs } = sessionsQuery.data;
    const logEntry = (log: SessionLog, session: SessionWithLogs | null): Entry => ({ type: 'log', id: `log-${log.id}`, time: new Date(log.time), session, log });
    return [
      ...sessions.map((session): Entry => ({ type: 'session', id: `session-${session.id}`, time: new Date(session.date), session })),
      ...(isDM ? [...sessions.flatMap(session => session.logs.map(log => logEntry(log, session))), ...unassignedLogs.map(log => logEntry(log, null))] : []),
    ].sort((a, b) => b.time.getTime() - a.time.getTime());
  }, [sessionsQuery.data, isDM]);

  const list = useList<Entry>({
    id: 'log',
    items: entries,
    defaultOrder: t('Newest first'),
    matcher: term => entry => entry.type === 'session'
      ? `${t('Single session')} ${sessionLabel(entry.session)}`.toLowerCase().includes(term) || markdownSearchText(entry.session.note.note).includes(term)
      : entry.log.message.toLowerCase().includes(term) || !!entry.log.creator?.name.toLowerCase().includes(term),
    filters: [
      { key: 'type', label: t('Type'), options: [{ value: 'session', label: t('Single session') }, { value: 'log', label: t('Event') }], values: e => [e.type] },
      {
        key: 'session', label: t('Single session'), values: e => [e.session?.id ?? NO_SESSION],
        options: [...(sessionsQuery.data?.sessions ?? []).map(s => ({ value: s.id!, label: sessionLabel(s) })), { value: NO_SESSION, label: t('Without session') }],
      },
      { key: 'person', label: t('Person'), values: e => [e.type === 'log' ? e.log.creator?.name ?? '' : ''] },
    ],
    columns: [],
  });

  /** Chronik aus den Treffern: Sessions (auch wenn nur eines ihrer Ereignisse passt) und Ereignisse ohne Session, nach Tag gruppiert. */
  const timeline = useMemo<TimelineItem[]>(() => {
    const sessions = new Map<SessionWithLogs, SessionLog[]>();
    const days = new Map<string, SessionLog[]>();
    for (const entry of list.visible) {
      if (entry.session && !sessions.has(entry.session)) sessions.set(entry.session, []);
      if (entry.type !== 'log') continue;
      if (entry.session) sessions.get(entry.session)!.push(entry.log);
      else {
        const day = entry.time.toDateString();
        if (!days.has(day)) days.set(day, []);
        days.get(day)!.push(entry.log);
      }
    }
    return [
      ...[...sessions].map(([data, logs]): TimelineItem => ({ type: 'session', data, logs, timestamp: new Date(data.date) })),
      ...[...days].map(([day, data]): TimelineItem => ({ type: 'orphaned_logs', data, timestamp: new Date(day) })),
    ].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }, [list.visible]);

  const queryClient = useQueryClient();

  const handleUpdateNote = async (sessionId: string, newMarkdown: string, noteId?: string) => {
    if (!hasGrimoire) return;
    // Sofort in den Cache: Suche und Ansichtswechsel hängen den Editor neu ein, er soll den neuen Text zeigen
    queryClient.setQueryData<typeof sessionsQuery.data>(queryKeys.sessions(campaignId), data => data && {
      ...data, sessions: data.sessions.map(s => s.id === sessionId ? { ...s, note: { ...s.note, note: newMarkdown } } : s),
    });
    try {
     await updateSessionNote(campaignId, sessionId, newMarkdown);
      
      toast({ 
        title: t('Note Saved'), 
        description: t('Changes have been synchronized.'),
      });
    } catch (error) {
      toast({ 
        title: t('Error'), 
        variant: 'destructive' 
      });
    }
  };

  const handleSaveSession = async (sessionData: Omit<Session, 'id' | 'campaignId' | 'note' | 'logs'>) => {
    if (!user || !hasGrimoire) return;

    try {
      const SessionToSave: Session = 
      { 
        id: null, 
        campaignId: campaignId,
        ...sessionData 
      } as Session;

      await saveSession(campaignId, SessionToSave);
      setFormOpen(false);
      await reloadSessions();
      toast({ title: t('Session Added') });
    } catch (error) {
        toast({ title: t('Error'), variant: 'destructive' });
    }
  };

  const { showConfirm, confirmDialog } = useConfirmDialog();

  const handleDeleteSession = async (sessionId: string) => {
    if (!user || !hasGrimoire) return;
    showConfirm(
      t('Delete Session'),
      t('Are you sure you want to remove this session and unparent all Logs?'),
      t('Session deleted'),
      async () => {
        await deleteSession(campaignId, sessionId);
        await reloadSessions();
      }
    );
  }

  /** Listenansicht: je Session ein Eintrag, Ereignisse ohne Session gesammelt am Ende. */
  const between = timeline.filter(item => item.type === 'orphaned_logs');
  const listed = [
    ...timeline.flatMap(item => item.type === 'session' ? [{ id: item.data.id!, label: sessionLabel(item.data), date: item.timestamp.toLocaleDateString(), items: [item] }] : []),
    ...(between.length > 0 ? [{ id: NO_SESSION, label: t('Without session'), date: '', items: between }] : []),
  ];
  const selected = listed.find(entry => entry.id === opened) ?? listed[0];

  const byTime = (logs: SessionLog[]) => logs.slice().sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime()).map(log => <SessionLogDisplay key={log.id} log={log} />);

  const renderItem = (item: TimelineItem) => {
    if (item.type === 'session') {
      const session = item.data;
      return (
        <section key={`session-${session.id}`} className="session-block cr-pan cr-story"><div className="cr-in">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="cr-rib"><Feather />{t('Single session')} {session.number}</p>
            {isDM && <Button variant="outline" size="icon" aria-label={t('Delete Session')} title={t('Delete Session')} onClick={() => handleDeleteSession(session.id!)}><Trash2 className="h-4 w-4" /></Button>}
          </div>
          <h2>{session.name}</h2>
          <p className="cr-soft">{t("Session on")} {session.date.toLocaleDateString()}</p>
          <div className="cr-orn" aria-hidden="true">✦</div>
          {isDM ? <SessionEditorBlock key={session.id} initialNote={session.note} onSave={handleUpdateNote} />
            : session.note.note ? <div className="cr-text"><RefMarkdown markdown={session.note.note} refs={session.note.refs} /></div>
            : <p className="italic">{t("Currently there are no session notes")}</p>}
          {isDM && item.logs.length > 0 && <>
            <h3>{t("Event Log")}</h3>
            <div className="max-h-[32rem] overflow-y-auto pr-2">{byTime(item.logs)}</div>
          </>}
        </div></section>
      );
    }
    if (!isDM) return null;
    return (
      <section key={`orphaned-${item.timestamp.getTime()}`} className="orphaned-block cr-pan"><div className="cr-in">
        <h3 className="font-bold">{t("Between-Logs:")} {item.timestamp.toLocaleDateString()}</h3>
        <div className="max-h-[32rem] overflow-y-auto pr-2">{byTime(item.data)}</div>
      </div></section>
    );
  };

  if (isLoading) return <div className="cr-plain animate-pulse">{t("Loading data...")}</div>;
  if (error) return <div className="cr-plain text-destructive">{error}</div>;

  
return (
    <div>
      <SessionFormDialog 
          isOpen={isFormOpen}
          onOpenChange={setFormOpen}
          onSave={handleSaveSession}
      />

      {confirmDialog}

      {embedded
        ? isDM && <div className="mb-3 flex justify-end"><Button className="cr-btn" onClick={() => setFormOpen(true)}><PlusCircle className="h-4 w-4"/>{t("Create Session")}</Button></div>
        : <PageHead icon={ScrollText} title={t("DM's Campaign Log")}>
            {isDM && <Button className="cr-btn" onClick={() => setFormOpen(true)}><PlusCircle className="h-4 w-4"/>{t("Create Session")}</Button>}
          </PageHead>}
      <ListToolbar
        list={list}
        placeholder={t('Search sessions, notes and events...')}
        views={[{ mode: 'table', label: t('List'), Icon: PanelLeft }, { mode: 'grid', label: t('Timeline'), Icon: History }]}
        sortable={false}
      />

      {list.visible.length === 0 &&
        <div className="cr-plain text-center py-16">
          <p className="text-muted-foreground">
            {list.isFiltered ? t('No entries match your search.') : isDM ? t('No sessions have been added yet.') : t('The Dungeon Master has not recorded any sessions yet.')}
          </p>
        </div>
      }
      {list.view === 'table' && selected && (
        <div className="cr-split">
          <nav aria-label={t('Session')} className="cr-frame cr-scroll" data-testid="session-list">
            {listed.map(entry => (
              <button key={entry.id} type="button" onClick={() => setOpened(entry.id)} aria-current={entry.id === selected.id || undefined} data-testid="session-list-item" className="cr-item">
                {entry.id === NO_SESSION ? <History /> : <Feather />}
                <span className="min-w-0"><b className="block leading-tight">{entry.label}</b>{entry.date && <span className="text-sm">{entry.date}</span>}</span>
              </button>
            ))}
          </nav>
          <div className="min-w-0 space-y-3" data-testid="session-detail">{selected.items.map(renderItem)}</div>
        </div>
      )}
      {list.view === 'grid' && <div className="sessions-container cr-timeline">
        {timeline.map(renderItem)}
      </div>}
    </div>
  );
};

export default SessionNoteBoard;


interface SessionEditorBlockProps {
  initialNote: SessionNote;
  onSave: (sessionId: string, markdown: string, noteId?: string) => Promise<void>
}

function SessionEditorBlock({initialNote, onSave }: SessionEditorBlockProps) {
  const { t } = useI18n();
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null);

  const change = (markdown: string) => {
    if (pending.current) clearTimeout(pending.current.timer);
    const save = () => { pending.current = null; onSave(initialNote.sessionId, markdown, initialNote.id); };
    pending.current = { save, timer: setTimeout(save, 7000) };
  };
  // Beim Ausblenden (Suche, Tabelle, anderer Reiter) Ungespeichertes sofort sichern
  useEffect(() => () => {
    if (!pending.current) return;
    clearTimeout(pending.current.timer);
    pending.current.save();
  }, []);

  return <RefEditor initial={initialNote.note} refs={initialNote.refs} onChange={change} emptyText={t('Currently there are no session notes')} label={t('Session Notes')} />;
}

const LEVEL_COLOR: Record<string, string> = { Critical: 'border-red-700', Error: 'border-orange-600', Warning: 'border-yellow-600', Information: 'border-emerald-700', Success: 'border-emerald-700' };

function SessionLogDisplay({ log }: { log: SessionLog }) {
  return (
    <div data-testid="log-entry" className={cn('my-1 flex items-center gap-3 border-l-4 bg-card/60 px-3 py-2', LEVEL_COLOR[log.logLevel] ?? 'border-input')} title={log.logLevel}>
      {log.creator && (
        <Avatar className="h-8 w-8 shrink-0" title={log.creator.name}>
          <AvatarImage src={thumbnailUrl(log.creator.image) ?? undefined} alt={log.creator.name} />
          <AvatarFallback className="text-xs">{log.creator.name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
      )}
      <div className="min-w-0 flex-1">
        {log.creator && <b className="text-sm" data-testid="log-creator">{log.creator.name}</b>}
        <p className="break-words" data-testid="log-message"><LogMessage log={log} /></p>
      </div>
      <span className="cr-soft tabular-nums">{new Date(log.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
    </div>
  );
}

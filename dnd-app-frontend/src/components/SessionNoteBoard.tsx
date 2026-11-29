'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { queryKeys, useInvalidate, useSessions } from '@/lib/queries';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { ForwardRefEditor } from './editor/ForwardRefEditor';
import { Session, SessionLog, SessionNote, SessionWithLogs } from '@/lib/types';
import { deleteSession, saveSession, updateSessionNote } from '@/lib/data-service';
import { Button } from './ui/button';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { AtSign, Eye, PlusCircle, SquarePen, XCircle } from 'lucide-react';
import { SessionFormDialog } from './dialogs/session-form-dialog';
import type { MDXEditorMethods } from '@mdxeditor/editor';
import { refMarkdown } from '@tavern/shared';
import { LogMessage, RefMarkdown } from './refs/ref-text';
import { RefPickerDialog } from './refs/ref-picker-dialog';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { thumbnailUrl } from '@/lib/image-url';

interface SessionNoteBoardProps {
    campaignId: string;
    /** Kampagne hat ein Grimoire (ohne Grimoire gibt es keine Inhalte-DB). */
    hasGrimoire: boolean;
    /** DM der Kampagne (darf Sessions und Notizen bearbeiten). */
    isDm: boolean;
}

type TimelineItem = 
  | { type: 'session'; data: SessionWithLogs; timestamp: Date }
  | { type: 'orphaned_logs'; data: SessionLog[]; timestamp: Date };

export function SessionNoteBoard ({ hasGrimoire, campaignId, isDm }: SessionNoteBoardProps) {
  const { user } = useAuth();
  // DM der Kampagne (nicht die globale Rolle)
  const isDM = isDm;
  const { t } = useI18n();
  const { toast } = useToast();

  const [isFormOpen, setFormOpen] = useState(false);

  // Ohne Grimoire gibt es keine Inhalte-DB (Backend: 404).
  const sessionsQuery = useSessions(campaignId, hasGrimoire && !!campaignId);
  const isLoading = sessionsQuery.isPending && sessionsQuery.fetchStatus !== 'idle';
  const error = sessionsQuery.error?.message ?? null;
  const invalidate = useInvalidate();
  const reloadSessions = () => invalidate(queryKeys.sessions(campaignId));

  /** Sessions und Logs ohne Session (nach Tag gruppiert), neueste zuerst. */
  const timeline = useMemo<TimelineItem[]>(() => {
    if (!sessionsQuery.data) return [];
    const { sessions, unassignedLogs } = sessionsQuery.data;
    const combined: TimelineItem[] = sessions.map(s => ({ type: 'session' as const, data: s, timestamp: new Date(s.date) }));

    // Logs nach Tag gruppieren, damit nicht jeder Eintrag ein eigenes Timeline-Item wird
    const logsByDate = unassignedLogs.reduce((acc, log) => {
      const dateStr = new Date(log.time).toDateString();
      (acc[dateStr] ??= []).push(log);
      return acc;
    }, {} as Record<string, SessionLog[]>);
    for (const [dateStr, logs] of Object.entries(logsByDate)) {
      combined.push({ type: 'orphaned_logs', data: logs, timestamp: new Date(dateStr) });
    }

    return combined.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
  }, [sessionsQuery.data]);

  // Logs ohne Session sieht nur der DM; Spieler sehen nur Sessions (sonst bliebe die Seite ohne Hinweis leer)
  const visibleTimeline = isDM ? timeline : timeline.filter(item => item.type === 'session');

  const handleUpdateNote = async (sessionId: string, newMarkdown: string, noteId?: string) => {
    if (!hasGrimoire) return;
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

  if (isLoading) return <div className="p-10 text-white animate-pulse">{t("Loading data...")}</div>;
  if (error) return <div className="p-10 text-red-500">{error}</div>;

  
return (
    <div>
      <SessionFormDialog 
          isOpen={isFormOpen}
          onOpenChange={setFormOpen}
          onSave={handleSaveSession}
      />

      {confirmDialog}

      {isDM && <div className="flex flex-col gap-4 mb-6">
        <div className="flex justify-between items-center">
            <h3 className="font-headline text-2xl">{t("Session")}</h3>
            <Button onClick={() => setFormOpen(true)}>
                <PlusCircle className="mr-2 h-4 w-4"/> {t("Create Session")}
            </Button>
        </div>
      </div> }

      <div className="sessions-container space-y-12">
        {visibleTimeline.length === 0 &&
          <div className="text-center py-16 border-2 border-dashed rounded-lg">
            <p className="text-muted-foreground">
              {isDM ? t('No sessions have been added yet.') : t('The Dungeon Master has not recorded any sessions yet.')}
            </p>
          </div>
        }
        {visibleTimeline.map((item, index) => {
          if (item.type === 'session') {
            const session = item.data;
            return (
              <div key={`session-${session.id}`} className="session-block border-b border-white/10 pb-12">
                <div className="flex justify-between items-center">
                  <div className="mb-6">
                    <h2 className="text-3xl font-bold text-white tracking-tight">
                      {t("Session")} {session.number}: {session.name}
                    </h2>
                    <p className="text-white/40 text-sm italic">{t("Session on")} {session.date.toLocaleDateString()}</p>
                  </div>
                  {isDM && 
                    <Button variant="destructive" onClick={() => handleDeleteSession(session.id!)}>
                      <XCircle className="mr-2 h-4 w-4"/> {t("Delete Session")}
                    </Button>
                  }
                </div>
                
                <div className={`flex flex-col ${isDM ? 'lg:flex-row' : ''} gap-8`}>
                <div className={`${isDM ? 'lg:w-1/2' : 'w-full'}`}>
                  <h3 className="text-xs uppercase text-white/30 font-bold mb-3 tracking-widest">
                    {t("Session Notes")}
                  </h3>
                  
                  {isDM ? (
                    <div className="glass-container rounded-xl overflow-hidden border border-white/10">
                      <SessionEditorBlock
                        key={session.id}
                        initialNote={session.note}
                        onSave={handleUpdateNote}
                      />
                    </div>
                  ) : (
                    <div className="prose prose-invert max-w-none p-6 bg-white/5 rounded-xl border border-white/5 shadow-inner">
                      {session.note.note ? (
                        <RefMarkdown markdown={session.note.note} refs={session.note.refs} />
                      ) : (
                        <p className="text-white/20 italic">
                          {t("Currently there are no session notes")}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {isDM && (
                  <div className="lg:w-1/2">
                    <h3 className="text-xs uppercase text-white/30 font-bold mb-3 tracking-widest">
                      {t("Event Log")}
                    </h3>
                    <div className="max-h-[500px] overflow-y-auto custom-scrollbar space-y-2 pr-2">
                      {session.logs.slice().sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime()).map((log) => (
                          <SessionLogDisplay key={log.id} log={log} />
                        ))
                      }
                    </div>
                  </div>
                )}
                </div>
              </div>
            );
          } else {
            if (!isDM) return null; 

            return (
              <div key={`orphaned-${item.timestamp.getTime()}`} className="orphaned-block ml-auto w-full lg:w-1/2 pl-8 border-l border-dashed border-white/20 py-4">
                <div className="flex items-center gap-2 mb-4">
                  <div className="h-px flex-1 bg-white/5"></div>
                  <span className="text-[10px] uppercase tracking-[0.2em] text-white/30 font-bold">
                    {t("Between-Logs:")} {item.timestamp.toLocaleDateString()}
                  </span>
                  <div className="h-px flex-1 bg-white/5"></div>
                </div>
                
                <div className="space-y-2">
                  {item.data.slice().sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime()).map((log) => (
                      <SessionLogDisplay key={log.id} log={log} />
                    ))
                  }
                </div>
              </div>
            );
          }
        })}
      </div>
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
  const [localMarkdown, setLocalMarkdown] = useState(initialNote.note);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [pickerOpen, setPickerOpen] = useState(false);
  const editorRef = useRef<MDXEditorMethods>(null);
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (localMarkdown === initialNote.note) return;

    const timer = setTimeout(() => {
      onSave(initialNote.sessionId, localMarkdown, initialNote.id);
    }, 7000);

    return () => clearTimeout(timer);
  }, [localMarkdown]);

  return (
    <div className="glass-container rounded-xl overflow-hidden border border-white/10">
      <div className="flex flex-wrap items-center gap-1 p-1 border-b border-white/10">
        <Button size="sm" variant="outline" onClick={() => setPickerOpen(true)} disabled={mode !== 'edit'}
          title={t('Insert reference')} data-testid="insert-ref">
          <AtSign className="mr-1 h-3.5 w-3.5" />{t('Insert reference')}
        </Button>
        <div className="flex-1" />
        <Button size="sm" variant={mode === 'edit' ? 'secondary' : 'ghost'} onClick={() => setMode('edit')} data-testid="note-mode-edit">
          <SquarePen className="mr-1 h-3.5 w-3.5" />{t('Edit')}
        </Button>
        <Button size="sm" variant={mode === 'preview' ? 'secondary' : 'ghost'} onClick={() => setMode('preview')} data-testid="note-mode-preview">
          <Eye className="mr-1 h-3.5 w-3.5" />{t('Preview')}
        </Button>
      </div>
      {mode === 'edit' ? (
        <ForwardRefEditor
          ref={editorRef}
          markdown={localMarkdown}
          onChange={setLocalMarkdown}
        />
      ) : (
        <div className="prose prose-invert max-w-none p-6" data-testid="note-preview">
          {localMarkdown.trim()
            ? <RefMarkdown markdown={localMarkdown} refs={initialNote.refs} assumeAccess />
            : <p className="text-white/20 italic">{t('Currently there are no session notes')}</p>}
        </div>
      )}
      <RefPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onPick={entry => editorRef.current?.insertMarkdown(refMarkdown(entry.type, entry.id, entry.name))}
      />
    </div>
  );
}

function SessionLogDisplay({ log }: { log: SessionLog }) {

  const levelStyles: Record<string, string> = {
    Critical: "text-red-400 border-red-500/50",
    Error: "text-orange-400 border-orange-500/50",
    Warning: "text-yellow-400 border-yellow-500/50",
    Information: "text-green-400 border-green-500/50",
    Success: "text-green-400 border-green-500/50",
  };

  const currentStyle = levelStyles[log.logLevel] || "bg-white/10 text-white/60 border-white/10";

  return (
    <div className={`text-sm p-3 rounded bg-white/5 border-l-4 ${currentStyle} flex flex-col transition-all hover:bg-white/[0.07]`}>
      <div className="flex justify-between mb-1">
        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider bg-black/20">
          {log.logLevel}
        </span>
        <span className="text-[10px] text-white/20 font-mono">
          {new Date(log.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
      <div className="flex items-start gap-3">
        {log.creator && (
          <Avatar className="h-7 w-7 shrink-0" title={log.creator.name}>
            <AvatarImage src={thumbnailUrl(log.creator.image) ?? undefined} alt={log.creator.name} />
            <AvatarFallback className="text-[10px]">{log.creator.name.charAt(0).toUpperCase()}</AvatarFallback>
          </Avatar>
        )}
        <p className="text-white/80 leading-relaxed" data-testid="log-message"><LogMessage log={log} /></p>
      </div>
      {log.creator && <span className="text-[10px] text-white/30 mt-1 self-end" data-testid="log-creator">— {log.creator.name}</span>}
    </div>
  );
}
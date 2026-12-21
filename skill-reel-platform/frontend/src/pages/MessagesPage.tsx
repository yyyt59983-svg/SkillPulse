import {
  ArrowLeft,
  Download,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Paperclip,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Avatar, EmptyState, Modal, Notice, ProviderBlueBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useRealtime, useRealtimeEvent } from '../context/RealtimeContext';
import { api, mediaUrl } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { cx, timeAgo } from '../lib/format';
import type { Conversation, Message, RealtimeEvent } from '../types';

function formatBytes(size: number): string {
  if (!size) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function previewText(message: Message | null): string {
  if (!message) return 'Start the conversation';
  if (message.body) return message.body;
  if (message.attachment_type === 'image') return 'Photo';
  if (message.attachment_type === 'video') return 'Video';
  return message.attachment_name || 'File';
}

function AttachmentIcon({ type }: { type: string }) {
  if (type === 'image') return <ImageIcon className="h-5 w-5" />;
  if (type === 'archive') return <FileArchive className="h-5 w-5" />;
  if (type === 'audio') return <FileAudio className="h-5 w-5" />;
  if (type === 'text' || type === 'csv') return <FileSpreadsheet className="h-5 w-5" />;
  return <FileText className="h-5 w-5" />;
}

function attachmentLabel(message: Message): string {
  if (message.attachment_type === 'pdf') return 'Open PDF';
  if (message.attachment_type === 'document') return 'Open document';
  if (message.attachment_type === 'video') return 'Open video';
  if (message.attachment_type === 'audio') return 'Open audio';
  return 'Download file';
}

function MessageAttachment({ message, mine }: { message: Message; mine: boolean }) {
  const url = mediaUrl(message.attachment_url);
  if (!url) return null;
  if (message.attachment_type === 'image') {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-black/5">
        <img src={url} alt={message.attachment_name || 'Shared image'} className="max-h-64 w-full max-w-xs object-cover" loading="lazy" />
      </a>
    );
  }
  if (message.attachment_type === 'video') {
    return <video src={url} controls preload="metadata" className="max-h-64 w-full max-w-xs rounded-xl bg-black" />;
  }
  if (message.attachment_type === 'audio') {
    return <audio src={url} controls className="w-full max-w-xs" />;
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      download={message.attachment_name || undefined}
      className={cx(
        'flex w-full max-w-xs items-center gap-3 rounded-xl border px-3 py-2.5 transition',
        mine ? 'border-white/20 bg-white/10 hover:bg-white/20' : 'border-slate-200 bg-slate-50 hover:bg-slate-100',
      )}
    >
      <span className={cx('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', mine ? 'bg-white/15' : 'bg-ink/[0.06]')}>
        <AttachmentIcon type={message.attachment_type} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-semibold">{message.attachment_name || 'Attachment'}</span>
        <span className={cx('mt-0.5 block text-[11px]', mine ? 'opacity-75' : 'text-ink-soft')}>
          {attachmentLabel(message)}
          {message.attachment_size ? ` · ${formatBytes(message.attachment_size)}` : ''}
        </span>
      </span>
      <Download className="h-4 w-4 shrink-0 opacity-70" />
    </a>
  );
}

function MessageBody({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, index) =>
        /^https?:\/\//.test(part) ? (
          <a key={index} href={part} target="_blank" rel="noreferrer" className="break-all underline decoration-current/40 underline-offset-2">
            {part}
          </a>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

export default function MessagesPage() {
  const { user } = useAuth();
  const { refreshUnread } = useRealtime();
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const activeId = conversationId ? Number(conversationId) : null;

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingThread, setLoadingThread] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionMsg, setActionMsg] = useState<Message | null>(null);
  const [deletingMsg, setDeletingMsg] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const activeConversation = useMemo(
    () => conversations.find((item) => item.id === activeId) ?? null,
    [conversations, activeId],
  );

  const loadConversations = useCallback(async () => {
    try {
      const result = await api.messages.conversations();
      setConversations(result.items);
    } catch (err) {
      setError(errorMessage(err, 'Could not load conversations.'));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
    const timer = window.setInterval(() => void loadConversations(), 5000);
    return () => window.clearInterval(timer);
  }, [loadConversations]);

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingThread(true);
    setError('');
    setNotice('');
    setFile(null);
    api.messages
      .thread(activeId)
      .then((result) => {
        if (cancelled) return;
        setMessages(result.items);
        setConversations((current) => current.map((item) => (item.id === activeId ? result.conversation : item)));
        void refreshUnread();
        void loadConversations();
      })
      .catch((err) => {
        if (cancelled) return;
        setMessages([]);
        setError(errorMessage(err, 'Could not open this conversation.'));
      })
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeId, refreshUnread, loadConversations]);

  // Live refresh for open thread & deletions across devices
  useEffect(() => {
    if (!activeId) return;
    const syncThread = () => {
      if (document.visibilityState !== 'visible') return;
      api.messages
        .thread(activeId)
        .then((result) => {
          setMessages(result.items);
          setConversations((current) => current.map((item) => (item.id === activeId ? result.conversation : item)));
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(syncThread, 3500);
    window.addEventListener('focus', syncThread);
    document.addEventListener('visibilitychange', syncThread);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncThread);
      document.removeEventListener('visibilitychange', syncThread);
    };
  }, [activeId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, activeId]);

  useRealtimeEvent((event: RealtimeEvent) => {
    if (event.type === 'message.new') {
      const convId = Number(event.conversation_id);
      const incoming = event.message as Message | undefined;
      if (incoming && convId === activeId) {
        setMessages((current) => (current.some((item) => item.id === incoming.id) ? current : [...current, incoming]));
        if (incoming.sender_id !== user?.id) {
          void api.messages
            .read(convId)
            .then(() => refreshUnread())
            .catch(() => undefined);
        }
      }
      void loadConversations();
      void refreshUnread();
    } else if (event.type === 'message.deleted') {
      const convId = Number(event.conversation_id);
      const msgId = Number(event.message_id);
      if (convId === activeId) {
        setMessages((current) => current.filter((item) => item.id !== msgId));
      }
      void loadConversations();
    } else if (event.type === 'message.read') {
      void loadConversations();
    }
  });

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  const confirmDeleteMessage = async () => {
    if (!actionMsg) return;
    setDeletingMsg(true);
    setError('');
    try {
      await api.messages.delete(actionMsg.id);
      setMessages((current) => current.filter((item) => item.id !== actionMsg.id));
      setActionMsg(null);
      setNotice('Message deleted.');
      void loadConversations();
    } catch (err) {
      setError(errorMessage(err, 'Could not delete that message.'));
    } finally {
      setDeletingMsg(false);
    }
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeId) return;
    const body = text.trim();
    if (!body && !file) return;
    setSending(true);
    setError('');
    try {
      const form = new FormData();
      form.append('body', body);
      if (file) form.append('file', file);
      const sent = await api.messages.send(activeId, form);
      setMessages((current) => (current.some((item) => item.id === sent.id) ? current : [...current, sent]));
      setText('');
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      void loadConversations();
    } catch (err) {
      setError(errorMessage(err, 'Could not send your message.'));
    } finally {
      setSending(false);
    }
  };

  const openConversation = (conversationIdValue: number) => {
    setError('');
    navigate(`/app/messages/${conversationIdValue}`);
  };

  const threadTitle = activeConversation?.peer
    ? activeConversation.peer.company_name || activeConversation.peer.name
    : activeConversation?.peer?.name || 'Conversation';

  return (
    <div className="space-y-4">
      {notice && (
        <Notice tone="info" onClose={() => setNotice('')}>
          {notice}
        </Notice>
      )}
      {error && (
        <Notice tone="error" onClose={() => setError('')}>
          {error}
        </Notice>
      )}

      <div className="grid gap-4 md:grid-cols-[300px_minmax(0,1fr)]">
        {/* Conversation list */}
        <aside
          className={cx(
            'card flex h-[calc(100dvh-13rem)] min-h-[420px] flex-col overflow-hidden md:h-[calc(100dvh-11rem)] lg:h-[calc(100vh-8.5rem)]',
            activeId ? 'hidden md:flex' : 'flex',
          )}
        >
          <div className="border-b border-slate-200 px-4 py-3">
            <p className="font-display text-sm font-bold text-ink">Inbox</p>
            <p className="mt-0.5 text-[11px] text-ink-soft">{conversations.length} conversation{conversations.length === 1 ? '' : 's'}</p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingList ? (
              <div className="space-y-3 p-4">
                {[0, 1, 2].map((item) => (
                  <div key={item} className="flex items-center gap-3">
                    <div className="skeleton h-10 w-10 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <div className="skeleton h-3.5 w-2/3" />
                      <div className="skeleton h-3 w-full" />
                    </div>
                  </div>
                ))}
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={MessageSquare}
                  title="No messages yet"
                  text="Find a person or company in the directory and press Message to start chatting."
                  className="!border-0 !bg-transparent !px-2 !py-6"
                  action={
                    <Link to={user?.role === 'job_seeker' ? '/app/directory' : '/app/search'} className="btn-primary btn-sm">
                      <Users className="h-3.5 w-3.5" /> Find people
                    </Link>
                  }
                />
              </div>
            ) : (
              conversations.map((conversation) => {
                const peer = conversation.peer;
                const active = conversation.id === activeId;
                const last = conversation.last_message;
                return (
                  <button
                    key={conversation.id}
                    type="button"
                    onClick={() => openConversation(conversation.id)}
                    className={cx(
                      'flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left transition',
                      active ? 'bg-ink/[0.04]' : 'hover:bg-slate-50',
                    )}
                  >
                    <Avatar
                      name={peer?.company_name || peer?.name || 'Member'}
                      src={peer?.avatar_url ? mediaUrl(peer.avatar_url) : undefined}
                      size="sm"
                      className="rounded-xl"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold text-ink">{peer?.company_name || peer?.name || 'Member'}</span>
                        <span className="shrink-0 text-[10px] text-ink-soft">{last ? timeAgo(last.created_at) : ''}</span>
                      </span>
                      <span className="mt-0.5 flex items-center justify-between gap-2">
                        <span className={cx('truncate text-xs', conversation.unread_count > 0 ? 'font-semibold text-ink' : 'text-ink-soft')}>
                          {last?.sender_id === user?.id ? 'You: ' : ''}
                          {previewText(last)}
                        </span>
                        {conversation.unread_count > 0 && (
                          <span className="inline-flex min-w-[18px] shrink-0 items-center justify-center rounded-full bg-coral px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                            {conversation.unread_count}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Thread */}
        <section
          className={cx(
            'card flex h-[calc(100dvh-13rem)] min-h-[420px] flex-col overflow-hidden md:h-[calc(100dvh-11rem)] lg:h-[calc(100vh-8.5rem)]',
            activeId ? 'flex' : 'hidden md:flex',
          )}
        >
          {activeId && activeConversation?.peer ? (
            <>
              <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
                <button
                  type="button"
                  onClick={() => navigate('/app/messages')}
                  className="rounded-lg p-2 text-ink-soft transition hover:bg-slate-100 hover:text-ink md:hidden"
                  aria-label="Back to conversations"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <Avatar
                  name={activeConversation.peer.company_name || activeConversation.peer.name}
                  src={activeConversation.peer.avatar_url ? mediaUrl(activeConversation.peer.avatar_url) : undefined}
                  size="sm"
                  className="rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-ink">{threadTitle}</p>
                    {activeConversation.peer.role === 'job_provider' && (
                      <ProviderBlueBadge size="sm" title="Company · Job Provider" />
                    )}
                  </div>
                  <p className="truncate text-[11px] text-ink-soft">
                    {activeConversation.peer.role === 'job_provider'
                      ? activeConversation.peer.name
                      : activeConversation.peer.headline || 'SkillPulse Member'}
                  </p>
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto bg-cloud/40 px-4 py-4">
                {loadingThread ? (
                  <div className="space-y-3">
                    {[0, 1, 2].map((item) => (
                      <div key={item} className={cx('flex', item % 2 ? 'justify-end' : 'justify-start')}>
                        <div className="skeleton h-10 w-2/3 rounded-2xl" />
                      </div>
                    ))}
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-ink-soft">
                    <MessageSquare className="h-7 w-7 opacity-40" />
                    <p className="text-sm font-semibold text-ink">Say hello to {threadTitle}</p>
                    <p className="max-w-xs text-xs leading-relaxed">Send a text, a link or attach a file. Everything stays in this chat on every device.</p>
                  </div>
                ) : (
                  messages.map((message, index) => {
                    const mine = message.sender_id === user?.id;
                    const showTime = index === 0 || new Date(message.created_at).getTime() - new Date(messages[index - 1].created_at).getTime() > 5 * 60_000;
                    const peerLast = messages.slice(index + 1).every((item) => item.sender_id === user?.id);
                    return (
                      <div key={message.id}>
                        {showTime && (
                          <p className="mb-2 text-center text-[10px] font-medium uppercase tracking-wide text-ink-soft/70">
                            {new Date(message.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </p>
                        )}
                        <div className={cx('flex', mine ? 'justify-end' : 'justify-start')}>
                          <div
                            onPointerDown={(ev) => {
                              if (!mine) return;
                              cancelLongPress();
                              pressOriginRef.current = { x: ev.clientX, y: ev.clientY };
                              longPressTimerRef.current = window.setTimeout(() => {
                                setActionMsg(message);
                                longPressTimerRef.current = null;
                              }, 460);
                            }}
                            onPointerMove={(ev) => {
                              if (!pressOriginRef.current) return;
                              const dx = Math.abs(ev.clientX - pressOriginRef.current.x);
                              const dy = Math.abs(ev.clientY - pressOriginRef.current.y);
                              if (dx > 8 || dy > 8) cancelLongPress();
                            }}
                            onPointerUp={cancelLongPress}
                            onPointerCancel={cancelLongPress}
                            onContextMenu={(ev) => {
                              if (!mine) return;
                              ev.preventDefault();
                              cancelLongPress();
                              setActionMsg(message);
                            }}
                            title={mine ? 'Long-press or right-click to delete message' : undefined}
                            className={cx(
                              'max-w-[85%] select-none space-y-2 rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm sm:max-w-[72%]',
                              mine ? 'cursor-pointer rounded-br-md bg-ink text-white active:scale-[0.98]' : 'rounded-bl-md border border-slate-200 bg-white text-ink',
                            )}
                          >
                            {message.attachment_url && <MessageAttachment message={message} mine={mine} />}
                            {message.body && (
                              <p className="whitespace-pre-wrap break-words">
                                <MessageBody text={message.body} />
                              </p>
                            )}
                            <div className={cx('flex items-center justify-end gap-1 text-[10px]', mine ? 'text-white/60' : 'text-ink-soft/70')}>
                              {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              {mine && peerLast && (message.read_at ? ' · Read' : ' · Sent')}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form onSubmit={send} className="border-t border-slate-200 bg-white px-3 py-3 sm:px-4">
                {file && (
                  <div className="mb-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-ink">
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{file.name}</span>
                    <span className="shrink-0 text-ink-soft">{formatBytes(file.size)}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setFile(null);
                        if (fileRef.current) fileRef.current.value = '';
                      }}
                      className="rounded-full p-1 text-ink-soft hover:bg-slate-200 hover:text-ink"
                      aria-label="Remove attachment"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    className="hidden"
                    onChange={(event) => {
                      const next = event.target.files?.[0] ?? null;
                      setFile(next);
                      if (next) setNotice(`Attached ${next.name}. Press send to share it.`);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-ink-soft transition hover:border-slate-300 hover:text-ink"
                    aria-label="Attach a file"
                    title="Attach image, video, PDF, DOCX or any file"
                  >
                    <Paperclip className="h-[18px] w-[18px]" />
                  </button>
                  <input
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    placeholder="Write a message or paste a link…"
                    className="input min-w-0 flex-1"
                    aria-label="Message text"
                    maxLength={4000}
                  />
                  <button type="submit" className="btn-coral h-10 shrink-0 !px-3 sm:!px-4" disabled={sending || (!text.trim() && !file)} aria-label="Send message">
                    <Send className="h-4 w-4" />
                    <span className="hidden sm:inline">{sending ? 'Sending…' : 'Send'}</span>
                  </button>
                </div>
                <p className="mt-2 px-1 text-[10px] text-ink-soft/80">
                  Tip: Long-press (or right-click) any message you sent to delete it.
                </p>
              </form>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-ink/[0.05] text-ink-soft">
                <MessageSquare className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-display text-lg font-bold text-ink">Select a conversation</h3>
                <p className="mt-1 max-w-sm text-sm leading-relaxed text-ink-soft">
                  Choose a chat on the left to read and reply. Open the directory to start a new chat with any person or company.
                </p>
              </div>
              <Link to={user?.role === 'job_seeker' ? '/app/directory' : '/app/search'} className="btn-secondary btn-sm">
                <Users className="h-3.5 w-3.5" /> Open directory
              </Link>
            </div>
          )}
        </section>
      </div>

      <Modal
        open={Boolean(actionMsg)}
        onClose={() => {
          if (!deletingMsg) setActionMsg(null);
        }}
        title="Message options"
        subtitle="Long-pressed message actions"
        size="sm"
      >
        {actionMsg && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-ink-soft">
              {actionMsg.body ? (
                <p className="line-clamp-3 font-medium text-ink">“{actionMsg.body}”</p>
              ) : (
                <p className="font-medium text-ink">Attachment: {actionMsg.attachment_name || 'Media file'}</p>
              )}
              <p className="mt-1 text-[11px]">{new Date(actionMsg.created_at).toLocaleString()}</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={deletingMsg}
                onClick={() => setActionMsg(null)}
                className="btn-secondary btn-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingMsg}
                onClick={() => void confirmDeleteMessage()}
                className="btn-danger btn-sm"
              >
                <Trash2 className="h-3.5 w-3.5" /> {deletingMsg ? 'Deleting…' : 'Delete message'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

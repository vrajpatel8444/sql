import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Code2,
  CornerDownLeft,
  FileCode2,
  Gauge,
  HelpCircle,
  Play,
  Send,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { DatabaseMeta } from '../types/sql';

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  sql?: string;
  title?: string;
  tips?: string[];
}

export interface AgentActionRequest {
  message: string;
  action: 'chat' | 'fix' | 'explain' | 'optimize';
  id: number;
}

interface AiAgentDrawerProps {
  activeDatabase: string;
  activeDbMeta?: DatabaseMeta;
  currentSql: string;
  lastError?: string;
  pendingRequest?: AgentActionRequest | null;
  onClearPendingRequest?: () => void;
  onClose: () => void;
  onRunSql: (sql: string, title?: string) => void;
  onInsertSql: (sql: string) => void;
  onOpenSqlInTab: (sql: string, title?: string) => void;
}

function buildSchemaSummary(db?: DatabaseMeta): string {
  if (!db) return 'No active database schema loaded.';
  const parts: string[] = [];
  if (db.tables.length > 0) {
    parts.push('Tables:');
    for (const tbl of db.tables) {
      const cols = tbl.columns
        .map((c) => {
          const flags = [
            c.isPrimaryKey ? 'PK' : '',
            c.isForeignKey ? `FK->${c.references}` : '',
            c.notNull ? 'NOT NULL' : 'NULL',
          ]
            .filter(Boolean)
            .join(' ');
          return `${c.name} ${c.type}${flags ? ` [${flags}]` : ''}`;
        })
        .join(', ');
      parts.push(`- dbo.${tbl.name} (${tbl.rowCount} rows): ${cols}`);
    }
  } else {
    parts.push('Tables: (none)');
  }
  if (db.views.length > 0) {
    parts.push('Views: ' + db.views.map((v) => `dbo.${v.name}`).join(', '));
  }
  if (db.procedures.length > 0) {
    parts.push(
      'Stored Procedures: ' +
        db.procedures.map((p) => `dbo.${p.name}(${p.parameters.join(', ')})`).join(', ')
    );
  }
  return parts.join('\n');
}

function isDestructiveSql(sql: string): boolean {
  return /^\s*(?:DROP|DELETE|TRUNCATE|ALTER)\b/im.test(sql);
}

const STARTER_PROMPTS = [
  'Show top 5 customers by total spending',
  'Find employees earning above their department average',
  'List orders that have not been shipped yet',
  'Create a Projects table linked to Departments',
];

export const AiAgentDrawer: React.FC<AiAgentDrawerProps> = ({
  activeDatabase,
  activeDbMeta,
  currentSql,
  lastError,
  pendingRequest,
  onClearPendingRequest,
  onClose,
  onRunSql,
  onInsertSql,
  onOpenSqlInTab,
}) => {
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [autoRun, setAutoRun] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const handledReqIdRef = useRef<number | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, loading]);

  const sendToAgent = async (
    text: string,
    action: 'chat' | 'fix' | 'explain' | 'optimize' = 'chat'
  ) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: AgentMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45000);

    try {
      const resp = await fetch('/api/ai-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          action,
          database: activeDatabase,
          schemaSummary: buildSchemaSummary(activeDbMeta),
          currentSql,
          lastError,
          history: messages
            .filter((m) => m.role !== 'error')
            .slice(-6)
            .map((m) => ({
              role: m.role === 'user' ? 'user' : 'assistant',
              text: m.text,
              sql: m.sql,
            })),
        }),
      });

      const contentType = resp.headers.get('content-type') || '';
      const rawBody = await resp.text();
      let data: any = {};
      if (contentType.includes('application/json') || rawBody.trim().startsWith('{')) {
        try {
          data = JSON.parse(rawBody);
        } catch {
          data = { error: rawBody.slice(0, 240) };
        }
      } else if (!resp.ok) {
        data = { error: `Server returned HTTP ${resp.status}. Please retry in a moment.` };
      }

      if (!resp.ok) {
        throw new Error(data?.error || `Request failed (${resp.status})`);
      }

      const aiMsg: AgentMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: data.explanation || '',
        sql: data.sql || '',
        title: data.title || 'AI Query',
        tips: Array.isArray(data.tips) ? data.tips : [],
      };
      setMessages((prev) => [...prev, aiMsg]);

      if (autoRun && aiMsg.sql && !isDestructiveSql(aiMsg.sql)) {
        onRunSql(aiMsg.sql, `${aiMsg.title?.replace(/[^a-zA-Z0-9]+/g, '_') || 'AI_Query'}.sql`);
      }
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError';
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'error',
          text: isTimeout
            ? 'The AI request timed out after 45 seconds. Please try again.'
            : String(err?.message || 'Could not reach the AI Agent.'),
        },
      ]);
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  // Trigger quick requests sent from outside (e.g. "Fix with AI" inside Messages pane)
  useEffect(() => {
    if (pendingRequest && pendingRequest.id !== handledReqIdRef.current) {
      handledReqIdRef.current = pendingRequest.id;
      sendToAgent(pendingRequest.message, pendingRequest.action);
      onClearPendingRequest?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingRequest]);

  return (
    <aside className="flex flex-col h-full bg-[var(--ssms-chrome)] border-l border-[var(--ssms-border)] w-80 lg:w-[400px] shrink-0 min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between px-3 h-8 border-b border-[var(--ssms-border-subtle)] shrink-0">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ssms-text)] truncate">
          <Bot className="w-3.5 h-3.5 text-[var(--ssms-accent)] shrink-0" />
          <span className="truncate">SQL AI Agent</span>
          <span className="text-[11px] font-normal text-[var(--ssms-text-subtle)] font-code">
            · {activeDatabase}
          </span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {messages.length > 0 && (
            <button
              onClick={() => setMessages([])}
              title="Clear conversation"
              className="p-1 rounded hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClose}
            title="Close AI Agent"
            className="p-1 rounded hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Actions Strip */}
      <div className="flex items-center gap-1 px-2.5 py-2 border-b border-[var(--ssms-border-subtle)] bg-[var(--ssms-surface-alt)] overflow-x-auto shrink-0">
        {lastError && (
          <button
            onClick={() =>
              sendToAgent('Fix the error in my current SQL query.', 'fix')
            }
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium rounded-sm bg-red-600/15 text-[var(--ssms-error)] hover:bg-red-600/25 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Wrench className="w-3 h-3" />
            <span>Fix Error</span>
          </button>
        )}
        <button
          onClick={() =>
            sendToAgent('Explain what my current SQL query does step by step.', 'explain')
          }
          disabled={loading || !currentSql.trim()}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] rounded-sm border border-[var(--ssms-border)] text-[var(--ssms-text)] hover:bg-[var(--ssms-surface-hover)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <HelpCircle className="w-3 h-3" />
          <span>Explain</span>
        </button>
        <button
          onClick={() =>
            sendToAgent('Optimize my current SQL query and explain the improvements.', 'optimize')
          }
          disabled={loading || !currentSql.trim()}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] rounded-sm border border-[var(--ssms-border)] text-[var(--ssms-text)] hover:bg-[var(--ssms-surface-hover)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <Gauge className="w-3 h-3" />
          <span>Optimize</span>
        </button>
        <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-[var(--ssms-text-muted)] cursor-pointer whitespace-nowrap shrink-0 pl-1">
          <input
            type="checkbox"
            checked={autoRun}
            onChange={(e) => setAutoRun(e.target.checked)}
            className="accent-[var(--ssms-execute)] cursor-pointer"
          />
          <span>Auto-run SELECT</span>
        </label>
      </div>

      {/* Messages Area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3 select-text">
        {messages.length === 0 ? (
          <div className="py-4 space-y-4">
            <div className="space-y-1">
              <div className="text-[13px] font-semibold text-[var(--ssms-text)]">
                Ask in plain English
              </div>
              <p className="text-[12px] text-[var(--ssms-text-muted)] leading-relaxed">
                I know every table, column, and relationship in{' '}
                <span className="font-code text-[var(--ssms-text)]">{activeDatabase}</span>. Ask me to write T-SQL queries, fix errors, or explain concepts.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[var(--ssms-text-subtle)]">
                Try an example
              </div>
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => sendToAgent(prompt, 'chat')}
                  className="w-full text-left px-3 py-2 text-[12px] text-[var(--ssms-text)] bg-[var(--ssms-surface-alt)] hover:bg-[var(--ssms-surface-hover)] border border-[var(--ssms-border-subtle)] rounded-sm transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[88%] px-3 py-2 rounded-sm bg-[var(--ssms-accent)] text-white text-[12.5px] leading-relaxed whitespace-pre-wrap">
                    {msg.text}
                  </div>
                </div>
              );
            }

            if (msg.role === 'error') {
              return (
                <div
                  key={msg.id}
                  className="flex items-start gap-2 px-3 py-2.5 rounded-sm bg-red-500/10 border border-red-500/30 text-[var(--ssms-error)] text-[12px] leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="break-words">{msg.text}</div>
                </div>
              );
            }

            return (
              <div
                key={msg.id}
                className="space-y-2.5 p-3 rounded-sm bg-[var(--ssms-surface-alt)] border border-[var(--ssms-border)]"
              >
                <div className="text-[12.5px] text-[var(--ssms-text)] leading-relaxed whitespace-pre-wrap">
                  {msg.text}
                </div>

                {msg.sql && (
                  <div className="border border-[var(--ssms-border)] rounded-sm overflow-hidden bg-[var(--ssms-surface)]">
                    <div className="flex items-center justify-between px-2.5 py-1 bg-[var(--ssms-grid-header)] border-b border-[var(--ssms-border-subtle)] text-[11px] text-[var(--ssms-text-muted)]">
                      <span className="font-medium truncate">{msg.title || 'Generated T-SQL'}</span>
                      <span className="font-code opacity-75">T-SQL</span>
                    </div>
                    <pre className="p-2.5 font-code text-[11.5px] leading-relaxed text-[var(--ssms-text)] overflow-x-auto max-h-56">
                      {msg.sql}
                    </pre>
                    <div className="flex items-center gap-1.5 px-2 py-1.5 border-t border-[var(--ssms-border-subtle)] bg-[var(--ssms-surface-alt)]">
                      <button
                        onClick={() =>
                          onRunSql(
                            msg.sql!,
                            `${msg.title?.replace(/[^a-zA-Z0-9]+/g, '_') || 'AI_Query'}.sql`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium text-white bg-[var(--ssms-execute)] hover:bg-[var(--ssms-execute-hover)] rounded-sm transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Run</span>
                      </button>
                      <button
                        onClick={() => onInsertSql(msg.sql!)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] border border-[var(--ssms-border)] text-[var(--ssms-text)] hover:bg-[var(--ssms-surface-hover)] rounded-sm transition-colors whitespace-nowrap"
                      >
                        <Code2 className="w-3 h-3" />
                        <span>Insert</span>
                      </button>
                      <button
                        onClick={() =>
                          onOpenSqlInTab(
                            msg.sql!,
                            `${msg.title?.replace(/[^a-zA-Z0-9]+/g, '_') || 'AI_Query'}.sql`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11.5px] border border-[var(--ssms-border)] text-[var(--ssms-text)] hover:bg-[var(--ssms-surface-hover)] rounded-sm transition-colors whitespace-nowrap"
                      >
                        <FileCode2 className="w-3 h-3" />
                        <span>New Tab</span>
                      </button>
                    </div>
                  </div>
                )}

                {msg.tips && msg.tips.length > 0 && (
                  <ul className="space-y-1 pt-1 border-t border-[var(--ssms-border-subtle)] text-[11.5px] text-[var(--ssms-text-muted)] list-disc pl-4">
                    {msg.tips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })
        )}

        {loading && (
          <div className="flex items-center gap-2 px-3 py-2 text-[12px] text-[var(--ssms-text-muted)]">
            <span className="w-3.5 h-3.5 border-2 border-[var(--ssms-accent)] border-t-transparent rounded-full animate-spin" />
            <span>Thinking about {activeDatabase}...</span>
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendToAgent(input, 'chat');
        }}
        className="p-2.5 border-t border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)] shrink-0"
      >
        <div className="flex flex-col gap-1.5 border border-[var(--ssms-border)] rounded-sm bg-[var(--ssms-surface)] focus-within:border-[var(--ssms-accent)] p-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendToAgent(input, 'chat');
              }
            }}
            placeholder={`Ask AI about ${activeDatabase} or T-SQL...`}
            className="w-full resize-none bg-transparent text-[12.5px] text-[var(--ssms-text)] placeholder:text-[var(--ssms-text-subtle)] focus:outline-none leading-snug"
          />
          <div className="flex items-center justify-between pt-1">
            <span className="inline-flex items-center gap-1 text-[10.5px] text-[var(--ssms-text-subtle)]">
              <CornerDownLeft className="w-3 h-3" />
              <span>Enter to send</span>
            </span>
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium text-white bg-[var(--ssms-accent)] hover:bg-[var(--ssms-accent-hover)] rounded-sm disabled:opacity-45 transition-colors whitespace-nowrap"
            >
              <Send className="w-3 h-3" />
              <span>Send</span>
            </button>
          </div>
        </div>
      </form>
    </aside>
  );
};

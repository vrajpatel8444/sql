import React, { useMemo, useState } from 'react';
import { BookOpen, Clock, FileCode2, Play, Search, Trash2, X } from 'lucide-react';
import { QUERY_LIBRARY, QUERY_LIBRARY_CATEGORIES } from '../sql/queryLibrary';
import { HistoryItem, SavedScript } from '../types/sql';

interface QueryLibraryDrawerProps {
  onClose: () => void;
  onLoadQuery: (sql: string, title: string, db: string, autoRun: boolean) => void;
  savedScripts: SavedScript[];
  onDeleteSavedScript: (id: string) => void;
  history: HistoryItem[];
  onClearHistory: () => void;
}

export const QueryLibraryDrawer: React.FC<QueryLibraryDrawerProps> = ({
  onClose,
  onLoadQuery,
  savedScripts,
  onDeleteSavedScript,
  history,
  onClearHistory,
}) => {
  const [section, setSection] = useState<'library' | 'saved' | 'history'>('library');
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');

  const filteredLibrary = useMemo(() => {
    const q = search.trim().toLowerCase();
    return QUERY_LIBRARY.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.sql.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  return (
    <aside className="flex flex-col h-full bg-[var(--ssms-chrome)] border-l border-[var(--ssms-border)] w-80 lg:w-96 shrink-0 min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between px-3 h-8 border-b border-[var(--ssms-border-subtle)] shrink-0">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--ssms-text)]">
          <BookOpen className="w-3.5 h-3.5 text-[var(--ssms-accent)]" />
          <span>T-SQL Practice & History</span>
        </div>
        <button
          onClick={onClose}
          title="Close panel"
          className="p-1 rounded hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Section Tabs */}
      <div className="flex items-center border-b border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)] px-2 gap-1 shrink-0">
        {(['library', 'saved', 'history'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setSection(tab)}
            className={`px-2.5 py-2 text-[12px] border-b-2 transition-colors whitespace-nowrap ${
              section === tab
                ? 'border-[var(--ssms-accent)] text-[var(--ssms-text)] font-medium'
                : 'border-transparent text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]'
            }`}
          >
            {tab === 'library'
              ? 'Query Library'
              : tab === 'saved'
              ? `Saved (${savedScripts.length})`
              : `History (${history.length})`}
          </button>
        ))}
      </div>

      {section === 'library' && (
        <>
          <div className="p-2.5 space-y-2 border-b border-[var(--ssms-border-subtle)] shrink-0">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 absolute left-2 text-[var(--ssms-text-subtle)] pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search T-SQL examples..."
                className="w-full h-7 pl-7 pr-2 text-[12px] bg-[var(--ssms-surface)] text-[var(--ssms-text)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
              />
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full h-7 px-2 text-[12px] bg-[var(--ssms-surface)] text-[var(--ssms-text)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
            >
              {QUERY_LIBRARY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--ssms-border-subtle)]">
            {filteredLibrary.map((item) => (
              <div key={item.id} className="p-3 hover:bg-[var(--ssms-surface-hover)]/60 transition-colors">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--ssms-text-subtle)] mb-1">
                  <span>{item.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-code">{item.database}</span>
                </div>
                <div className="text-[12.5px] font-semibold text-[var(--ssms-text)] mb-1">
                  {item.title}
                </div>
                <p className="text-[11.5px] text-[var(--ssms-text-muted)] leading-snug mb-2">
                  {item.description}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onLoadQuery(item.sql, `${item.id}.sql`, item.database, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] font-medium text-white bg-[var(--ssms-execute)] hover:bg-[var(--ssms-execute-hover)] rounded-sm transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>Run</span>
                  </button>
                  <button
                    onClick={() => onLoadQuery(item.sql, `${item.id}.sql`, item.database, false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] border border-[var(--ssms-border)] text-[var(--ssms-text)] hover:bg-[var(--ssms-surface)] rounded-sm transition-colors whitespace-nowrap"
                  >
                    <FileCode2 className="w-3 h-3" />
                    <span>Open in Tab</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {section === 'saved' && (
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--ssms-border-subtle)]">
          {savedScripts.length === 0 ? (
            <div className="p-6 text-center text-[12px] text-[var(--ssms-text-subtle)]">
              No saved scripts yet. Use <span className="font-medium text-[var(--ssms-text)]">File → Save Script</span> (Ctrl+S) to keep queries for later.
            </div>
          ) : (
            savedScripts.map((sc) => (
              <div key={sc.id} className="p-3 hover:bg-[var(--ssms-surface-hover)]/60">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[12.5px] font-semibold text-[var(--ssms-text)] truncate">
                    {sc.name}
                  </span>
                  <button
                    onClick={() => onDeleteSavedScript(sc.id)}
                    className="p-1 text-[var(--ssms-text-subtle)] hover:text-[var(--ssms-error)]"
                    title="Delete saved script"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-[11px] text-[var(--ssms-text-subtle)] mb-2 font-code">
                  {sc.database} · {sc.updatedAt}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onLoadQuery(sc.content, sc.name, sc.database, false)}
                    className="px-2.5 py-1 text-[11.5px] border border-[var(--ssms-border)] rounded-sm hover:bg-[var(--ssms-surface)]"
                  >
                    Open
                  </button>
                  <button
                    onClick={() => onLoadQuery(sc.content, sc.name, sc.database, true)}
                    className="px-2.5 py-1 text-[11.5px] text-white bg-[var(--ssms-execute)] hover:bg-[var(--ssms-execute-hover)] rounded-sm"
                  >
                    Run
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'history' && (
        <div className="flex-1 flex flex-col min-h-0">
          {history.length > 0 && (
            <div className="flex justify-end px-3 py-1.5 border-b border-[var(--ssms-border-subtle)] shrink-0">
              <button
                onClick={onClearHistory}
                className="text-[11.5px] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-error)]"
              >
                Clear History
              </button>
            </div>
          )}
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--ssms-border-subtle)]">
            {history.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[var(--ssms-text-subtle)]">
                Executed queries appear here automatically.
              </div>
            ) : (
              history.map((h) => (
                <div
                  key={h.id}
                  onClick={() => onLoadQuery(h.sql, 'HistoryQuery.sql', h.database, false)}
                  className="p-3 hover:bg-[var(--ssms-surface-hover)]/70 cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="inline-flex items-center gap-1 text-[var(--ssms-text-subtle)] font-code">
                      <Clock className="w-3 h-3" />
                      {h.executedAt}
                    </span>
                    <span className={h.success ? 'text-[var(--ssms-success)]' : 'text-[var(--ssms-error)]'}>
                      {h.success ? `${h.rowCount} rows · ${h.durationMs.toFixed(1)}ms` : 'Error'}
                    </span>
                  </div>
                  <pre className="font-code text-[11px] text-[var(--ssms-text)] line-clamp-3 whitespace-pre-wrap break-all">
                    {h.sql}
                  </pre>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};

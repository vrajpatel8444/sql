import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Code2,
  Database,
  Download,
  FileCode2,
  FolderOpen,
  GitBranch,
  MessageSquare,
  Moon,
  PanelLeft,
  Play,
  Plus,
  RotateCcw,
  Save,
  Server,
  Sun,
  Table2,
  X,
} from 'lucide-react';
import {
  ContextMenuState,
  DatabaseMeta,
  EditorTab,
  HistoryItem,
  ResultsBottomTab,
  ResultsViewMode,
  SavedScript,
  ThemeMode,
} from './types/sql';
import { formatTSql, sqlEngine } from './sql/tsqlEngine';
import { INITIAL_WELCOME_SQL } from './sql/seedData';
import {
  loadQueryHistory,
  loadSavedScripts,
  loadWorkspace,
  saveQueryHistory,
  saveSavedScripts,
  saveWorkspace,
} from './sql/persistence';
import { SqlEditor, SqlEditorHandle } from './components/SqlEditor';
import { ObjectExplorer } from './components/ObjectExplorer';
import { ResultsPane } from './components/ResultsPane';
import { TableDesigner } from './components/TableDesigner';
import { QueryLibraryDrawer } from './components/QueryLibraryDrawer';
import { AiAgentDrawer, AgentActionRequest } from './components/AiAgentDrawer';
import {
  ConfirmResetModal,
  NewDatabaseModal,
  SaveScriptModal,
  ShortcutsModal,
} from './components/Modals';

function makeTabId() {
  return `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function formatDuration(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  const frac = String(Math.round(ms % 1000)).padStart(3, '0');
  return `${h}:${m}:${s}.${frac}`;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      return (localStorage.getItem('ssms22_theme') as ThemeMode) || 'dark';
    } catch {
      return 'dark';
    }
  });

  const [databases, setDatabases] = useState<DatabaseMeta[]>([]);
  const [activeDatabase, setActiveDatabase] = useState('PracticeDB');
  const [tabs, setTabs] = useState<EditorTab[]>([]);
  const [activeTabId, setActiveTabId] = useState('');
  const [queryCounter, setQueryCounter] = useState(2);

  // Panel layout state
  const [showExplorer, setShowExplorer] = useState(true);
  const [explorerWidth, setExplorerWidth] = useState(268);
  const [resultsHeight, setResultsHeight] = useState(290);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showAiAgent, setShowAiAgent] = useState(true);
  const [pendingAiRequest, setPendingAiRequest] = useState<AgentActionRequest | null>(null);
  const [resultsTab, setResultsTab] = useState<ResultsBottomTab>('results');
  const [resultsViewMode, setResultsViewMode] = useState<ResultsViewMode>('grid');
  const [includePlan, setIncludePlan] = useState(true);
  const [isExecuting, setIsExecuting] = useState(false);

  // Persistence & menus
  const [savedScripts, setSavedScripts] = useState<SavedScript[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [modal, setModal] = useState<'new-db' | 'save-script' | 'shortcuts' | 'reset-confirm' | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const editorRef = useRef<SqlEditorHandle>(null);
  const sqlFileInputRef = useRef<HTMLInputElement>(null);
  const dbFileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Sync Tailwind dark class
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('ssms22_theme', theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  const refreshSchema = useCallback(() => {
    setDatabases(sqlEngine.getAllDatabasesMeta());
    setActiveDatabase(sqlEngine.getActiveDatabase());
  }, []);

  // Boot SQLite WebAssembly engine
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await sqlEngine.init();
        if (cancelled) return;

        const [ws, scripts, hist] = await Promise.all([
          loadWorkspace(),
          loadSavedScripts(),
          loadQueryHistory(),
        ]);

        setSavedScripts(scripts);
        setHistory(hist);
        setDatabases(sqlEngine.getAllDatabasesMeta());

        if (ws && ws.tabs && ws.tabs.length > 0) {
          const validDb = sqlEngine.getDatabaseNames().includes(ws.activeDatabase)
            ? ws.activeDatabase
            : 'PracticeDB';
          sqlEngine.setActiveDatabase(validDb);
          setActiveDatabase(validDb);
          setTabs(ws.tabs as EditorTab[]);
          setActiveTabId(ws.activeTabId || ws.tabs[0].id);
        } else {
          const firstTab: EditorTab = {
            id: makeTabId(),
            title: 'SQLQuery1.sql',
            kind: 'query',
            content: INITIAL_WELCOME_SQL,
            database: 'PracticeDB',
            isDirty: false,
            cursorLine: 1,
            cursorCol: 1,
          };
          setTabs([firstTab]);
          setActiveTabId(firstTab.id);
          setActiveDatabase('PracticeDB');

          // Auto-run the initial welcome query so the user sees live SQL results immediately
          const res = await sqlEngine.executeScript(INITIAL_WELCOME_SQL, 'PracticeDB', {
            includePlan: true,
          });
          if (!cancelled) {
            setTabs((prev) =>
              prev.map((t) => (t.id === firstTab.id ? { ...t, lastResult: res } : t))
            );
          }
        }
        setBooting(false);
      } catch (err: any) {
        if (!cancelled) {
          setBootError(String(err?.message || err));
          setBooting(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Save workspace tabs whenever they change
  useEffect(() => {
    if (booting || tabs.length === 0) return;
    const stripped = tabs.map(({ lastResult: _lr, ...rest }) => rest);
    saveWorkspace({ tabs: stripped, activeTabId, activeDatabase });
  }, [tabs, activeTabId, activeDatabase, booting]);

  // Dismiss menus on outside click
  useEffect(() => {
    const close = () => {
      setOpenMenu(null);
      setContextMenu(null);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const activeDbMeta = useMemo(
    () => databases.find((d) => d.name.toLowerCase() === (activeTab?.database || activeDatabase).toLowerCase()),
    [databases, activeTab, activeDatabase]
  );

  const executeQuery = useCallback(
    async (sqlText?: string, targetTabId?: string, dbOverride?: string) => {
      const tabId = targetTabId || activeTabId;
      const tabObj = tabs.find((t) => t.id === tabId);
      const rawSql = sqlText !== undefined ? sqlText : editorRef.current?.getSelectedOrAllText().text ?? tabObj?.content ?? '';
      const dbToUse = dbOverride || tabObj?.database || activeDatabase;

      if (!rawSql.trim()) {
        notify('Nothing to execute.');
        return;
      }

      setIsExecuting(true);
      try {
        const res = await sqlEngine.executeScript(rawSql, dbToUse, { includePlan });

        setTabs((prev) =>
          prev.map((t) =>
            t.id === tabId
              ? {
                  ...t,
                  lastResult: res,
                  database: res.activeDatabase,
                }
              : t
          )
        );

        if (res.activeDatabase !== activeDatabase) {
          setActiveDatabase(res.activeDatabase);
        }
        if (res.schemaChanged || res.activeDatabase !== dbToUse) {
          setDatabases(sqlEngine.getAllDatabasesMeta());
        }

        if (res.hasError) {
          setResultsTab('messages');
        } else if (res.resultSets.length > 0) {
          setResultsTab('results');
        } else {
          setResultsTab('messages');
        }

        const histEntry: HistoryItem = {
          id: `h_${Date.now()}`,
          sql: rawSql.trim(),
          database: res.activeDatabase,
          executedAt: new Date().toLocaleTimeString(),
          durationMs: res.totalMs,
          rowCount: res.totalRows,
          success: !res.hasError,
        };
        setHistory((prev) => {
          const next = [histEntry, ...prev].slice(0, 100);
          saveQueryHistory(next);
          return next;
        });
      } finally {
        setIsExecuting(false);
      }
    },
    [activeTabId, tabs, activeDatabase, includePlan, notify]
  );

  const openNewQueryTab = useCallback(
    async (dbName?: string, initialSql = '', customTitle?: string, autoRun = false) => {
      const db = dbName || activeDatabase;
      const newId = makeTabId();
      const title = customTitle || `SQLQuery${queryCounter}.sql`;
      if (!customTitle) setQueryCounter((n) => n + 1);

      const newTab: EditorTab = {
        id: newId,
        title,
        kind: 'query',
        content: initialSql,
        database: db,
        isDirty: false,
        cursorLine: 1,
        cursorCol: 1,
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newId);
      setActiveDatabase(db);
      sqlEngine.setActiveDatabase(db);

      if (autoRun && initialSql.trim()) {
        setIsExecuting(true);
        const res = await sqlEngine.executeScript(initialSql, db, { includePlan });
        setTabs((prev) =>
          prev.map((t) =>
            t.id === newId ? { ...t, lastResult: res, database: res.activeDatabase } : t
          )
        );
        if (res.schemaChanged) setDatabases(sqlEngine.getAllDatabasesMeta());
        setActiveDatabase(res.activeDatabase);
        setResultsTab(res.hasError || res.resultSets.length === 0 ? 'messages' : 'results');
        setIsExecuting(false);
      }
    },
    [activeDatabase, queryCounter, includePlan]
  );

  const openTableDesignerTab = useCallback(
    (dbName: string) => {
      const newId = makeTabId();
      const newTab: EditorTab = {
        id: newId,
        title: `Design Table (${dbName})`,
        kind: 'designer',
        content: '',
        database: dbName,
        isDirty: false,
        cursorLine: 1,
        cursorCol: 1,
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newId);
    },
    []
  );

  const closeTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        if (prev.length === 1) {
          const fresh: EditorTab = {
            id: makeTabId(),
            title: 'SQLQuery1.sql',
            kind: 'query',
            content: '',
            database: activeDatabase,
            isDirty: false,
            cursorLine: 1,
            cursorCol: 1,
          };
          setActiveTabId(fresh.id);
          return [fresh];
        }
        const idx = prev.findIndex((t) => t.id === tabId);
        const next = prev.filter((t) => t.id !== tabId);
        if (tabId === activeTabId) {
          const fallback = next[Math.max(0, idx - 1)] || next[0];
          setActiveTabId(fallback.id);
        }
        return next;
      });
    },
    [activeTabId, activeDatabase]
  );

  const handleParse = useCallback(() => {
    if (!activeTab || activeTab.kind !== 'query') return;
    const text = editorRef.current?.getSelectedOrAllText().text ?? activeTab.content;
    const parsed = sqlEngine.parseOnly(text, activeTab.database);
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? {
              ...t,
              lastResult: {
                resultSets: t.lastResult?.resultSets || [],
                plans: t.lastResult?.plans || [],
                totalMs: 0,
                totalRows: 0,
                hasError: !parsed.ok,
                activeDatabase: activeTab.database,
                schemaChanged: false,
                completedAt: new Date().toISOString(),
                messages: [
                  {
                    id: `parse_${Date.now()}`,
                    severity: parsed.ok ? 'success' : 'error',
                    text: parsed.message,
                    timestamp: new Date().toISOString().replace('T', ' ').slice(0, 23),
                  },
                ],
              },
            }
          : t
      )
    );
    setResultsTab('messages');
    notify(parsed.ok ? 'Syntax check passed' : 'Syntax error found');
  }, [activeTab, notify]);

  const handleFormat = useCallback(() => {
    if (!activeTab || activeTab.kind !== 'query') return;
    const formatted = formatTSql(activeTab.content);
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, content: formatted, isDirty: true } : t))
    );
    notify('Formatted SQL query');
  }, [activeTab, notify]);

  const handleSaveScript = useCallback(
    (name: string) => {
      if (!activeTab) return;
      const entry: SavedScript = {
        id: `sc_${Date.now()}`,
        name,
        database: activeTab.database,
        content: activeTab.content,
        updatedAt: new Date().toLocaleDateString(),
      };
      setSavedScripts((prev) => {
        const next = [entry, ...prev.filter((s) => s.name !== name)];
        saveSavedScripts(next);
        return next;
      });
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? { ...t, title: name, isDirty: false } : t))
      );
      notify(`Saved ${name}`);
    },
    [activeTab, notify]
  );

  const handleDownloadSqlFile = useCallback(() => {
    if (!activeTab) return;
    const blob = new Blob([activeTab.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeTab.title.endsWith('.sql') ? activeTab.title : `${activeTab.title}.sql`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${a.download}`);
  }, [activeTab, notify]);

  const handleExportDatabase = useCallback(() => {
    const bytes = sqlEngine.exportDatabase(activeDatabase);
    if (!bytes) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDatabase}.db`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${activeDatabase}.db`);
  }, [activeDatabase, notify]);

  const handleOpenSqlFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      openNewQueryTab(activeDatabase, String(reader.result || ''), file.name, false);
      notify(`Opened ${file.name}`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportDbFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const dbName = await sqlEngine.importSqliteFile(file.name, buf);
      refreshSchema();
      setActiveDatabase(dbName);
      notify(`Imported database '${dbName}'`);
    } catch (err: any) {
      notify(`Failed to import database: ${err?.message || err}`);
    }
    e.target.value = '';
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openNewQueryTab();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setModal('save-script');
      } else if (e.key === 'F8') {
        e.preventDefault();
        setShowExplorer((v) => !v);
      } else if (e.key === 'F5') {
        e.preventDefault();
        executeQuery();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openNewQueryTab, executeQuery]);

  // Resizable splitters
  const startExplorerResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = explorerWidth;
    const onMove = (ev: MouseEvent) => {
      setExplorerWidth(Math.min(480, Math.max(190, startW + (ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startResultsResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = resultsHeight;
    const onMove = (ev: MouseEvent) => {
      setResultsHeight(Math.min(window.innerHeight - 220, Math.max(120, startH + (startY - ev.clientY))));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleDbSwitch = (dbName: string) => {
    sqlEngine.setActiveDatabase(dbName);
    setActiveDatabase(dbName);
    if (activeTab) {
      setTabs((prev) =>
        prev.map((t) => (t.id === activeTab.id ? { ...t, database: dbName } : t))
      );
    }
  };

  if (booting) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[var(--ssms-bg)] text-[var(--ssms-text)] gap-3">
        <Database className="w-8 h-8 text-[var(--ssms-accent)]" />
        <div className="text-[15px] font-semibold">SQL Server Management Studio 22</div>
        <div className="text-[12.5px] text-[var(--ssms-text-muted)]">
          Initializing local T-SQL database engine...
        </div>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-[var(--ssms-bg)] text-[var(--ssms-text)] p-6 text-center gap-3">
        <div className="text-[16px] font-semibold text-[var(--ssms-error)]">
          Could not initialize SQL engine
        </div>
        <div className="text-[12.5px] font-code text-[var(--ssms-text-muted)] max-w-lg">
          {bootError}
        </div>
      </div>
    );
  }

  const lastResult = activeTab?.lastResult;

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--ssms-bg)] text-[var(--ssms-text)] overflow-hidden">
      {/* Hidden file inputs for .sql and .db import */}
      <input
        ref={sqlFileInputRef}
        type="file"
        accept=".sql,.txt"
        className="hidden"
        onChange={handleOpenSqlFile}
      />
      <input
        ref={dbFileInputRef}
        type="file"
        accept=".db,.sqlite,.sqlite3"
        className="hidden"
        onChange={handleImportDbFile}
      />

      {/* Top Header / Menu Bar — clean 3-zone structure */}
      <header className="flex items-center justify-between gap-8 px-3 h-10 bg-[var(--ssms-chrome)] border-b border-[var(--ssms-border)] shrink-0 z-30">
        {/* Zone 1: Single-line brand */}
        <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
          <Database className="w-4 h-4 text-[var(--ssms-accent)] shrink-0" />
          <span className="text-[13px] font-semibold tracking-tight text-[var(--ssms-text)] whitespace-nowrap shrink-0">
            SQL Server Management Studio 22
          </span>
        </div>

        {/* Zone 2: Compact IDE menus */}
        <nav className="hidden md:flex items-center gap-1 text-[12px] text-[var(--ssms-text-muted)] relative">
          {[
            {
              key: 'file',
              label: 'File',
              items: [
                { label: 'New Query', shortcut: 'Ctrl+N', onClick: () => openNewQueryTab() },
                { label: 'Open .sql File...', onClick: () => sqlFileInputRef.current?.click() },
                { label: 'Save Script', shortcut: 'Ctrl+S', onClick: () => setModal('save-script') },
                { label: 'Download .sql File', onClick: handleDownloadSqlFile },
                { label: 'Import SQLite / .db File...', onClick: () => dbFileInputRef.current?.click() },
                { label: `Export ${activeDatabase}.db`, onClick: handleExportDatabase },
              ],
            },
            {
              key: 'edit',
              label: 'Edit',
              items: [
                { label: 'Find / Replace', shortcut: 'Ctrl+F', onClick: () => editorRef.current?.openSearch() },
                { label: 'Toggle Line Comment', shortcut: 'Ctrl+/', onClick: () => editorRef.current?.toggleComment() },
                { label: 'Format SQL', shortcut: 'Ctrl+Shift+F', onClick: handleFormat },
              ],
            },
            {
              key: 'view',
              label: 'View',
              items: [
                { label: showExplorer ? 'Hide Object Explorer' : 'Show Object Explorer', shortcut: 'F8', onClick: () => setShowExplorer((v) => !v) },
                {
                  label: showAiAgent ? 'Hide SQL AI Agent' : 'Show SQL AI Agent',
                  onClick: () => {
                    setShowAiAgent((v) => {
                      if (!v) setShowLibrary(false);
                      return !v;
                    });
                  },
                },
                {
                  label: showLibrary ? 'Hide Practice Library' : 'Show Practice Library',
                  onClick: () => {
                    setShowLibrary((v) => {
                      if (!v) setShowAiAgent(false);
                      return !v;
                    });
                  },
                },
                { label: 'Results Pane', onClick: () => setResultsTab('results') },
                { label: 'Messages Pane', onClick: () => setResultsTab('messages') },
                { label: 'Execution Plan Pane', onClick: () => setResultsTab('plan') },
              ],
            },
            {
              key: 'query',
              label: 'Query',
              items: [
                { label: 'Execute', shortcut: 'F5', onClick: () => executeQuery() },
                { label: 'Parse Syntax', onClick: handleParse },
                { label: 'New Database...', onClick: () => setModal('new-db') },
                { label: 'New Table Designer...', onClick: () => openTableDesignerTab(activeDatabase) },
                { label: 'Reset Sample Databases...', onClick: () => setModal('reset-confirm') },
              ],
            },
            {
              key: 'help',
              label: 'Help',
              items: [
                { label: 'Keyboard Shortcuts', onClick: () => setModal('shortcuts') },
                { label: 'Open T-SQL Examples', onClick: () => setShowLibrary(true) },
              ],
            },
          ].map((menu) => (
            <div key={menu.key} className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                onClick={() => setOpenMenu(openMenu === menu.key ? null : menu.key)}
                className={`px-2.5 py-1 rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                  openMenu === menu.key
                    ? 'bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]'
                    : 'hover:bg-[var(--ssms-surface-hover)] hover:text-[var(--ssms-text)]'
                }`}
              >
                {menu.label}
              </button>
              {openMenu === menu.key && (
                <div className="absolute left-0 top-full mt-1 w-60 py-1 bg-[var(--ssms-chrome)] border border-[var(--ssms-border)] rounded shadow-xl z-50">
                  {menu.items.map((item) => (
                    <button
                      key={item.label}
                      onClick={() => {
                        setOpenMenu(null);
                        item.onClick();
                      }}
                      className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[12px] text-[var(--ssms-text)] hover:bg-[var(--ssms-accent)] hover:text-white transition-colors"
                    >
                      <span>{item.label}</span>
                      {'shortcut' in item && item.shortcut && (
                        <span className="text-[11px] opacity-70 font-code">{item.shortcut}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>

        {/* Zone 3: Single primary action + theme */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? 'Switch to SSMS Light Theme' : 'Switch to SSMS Dark Theme'}
            className="p-1.5 rounded-sm text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] hover:bg-[var(--ssms-surface-hover)] transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => {
              setShowLibrary((v) => {
                if (!v) setShowAiAgent(false);
                return !v;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              showLibrary
                ? 'bg-[var(--ssms-accent-soft)] text-[var(--ssms-accent)]'
                : 'text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] hover:bg-[var(--ssms-surface-hover)]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Library</span>
          </button>
          <button
            onClick={() => {
              setShowAiAgent((v) => {
                if (!v) setShowLibrary(false);
                return !v;
              });
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              showAiAgent
                ? 'bg-[var(--ssms-accent)] text-white'
                : 'bg-[var(--ssms-accent-soft)] text-[var(--ssms-accent)] hover:bg-[var(--ssms-accent)] hover:text-white'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>AI Agent</span>
          </button>
        </div>
      </header>

      {/* Standard SSMS Query Toolbar */}
      <div className="flex items-center gap-1.5 px-3 h-10 bg-[var(--ssms-surface-alt)] border-b border-[var(--ssms-border)] overflow-x-auto shrink-0">
        <button
          onClick={() => setShowExplorer((v) => !v)}
          title="Toggle Object Explorer (F8)"
          className={`p-1.5 rounded-sm transition-colors shrink-0 ${
            showExplorer
              ? 'bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]'
              : 'text-[var(--ssms-text-muted)] hover:bg-[var(--ssms-surface-hover)]'
          }`}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-[var(--ssms-border)] mx-0.5 shrink-0" />

        <button
          onClick={() => openNewQueryTab()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)] transition-colors whitespace-nowrap shrink-0"
        >
          <FileCode2 className="w-3.5 h-3.5 text-[var(--ssms-accent)]" />
          <span>New Query</span>
        </button>

        <button
          onClick={() => sqlFileInputRef.current?.click()}
          title="Open .sql file"
          className="p-1.5 rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors shrink-0"
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => setModal('save-script')}
          title="Save Script (Ctrl+S)"
          className="p-1.5 rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors shrink-0"
        >
          <Save className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-5 bg-[var(--ssms-border)] mx-0.5 shrink-0" />

        {/* Available Databases Selector */}
        <select
          value={activeTab?.database || activeDatabase}
          onChange={(e) => handleDbSwitch(e.target.value)}
          aria-label="Active database"
          className="h-7 px-2 min-w-[140px] max-w-[200px] font-code text-[12px] bg-[var(--ssms-surface)] text-[var(--ssms-text)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)] shrink-0"
        >
          {databases.map((db) => (
            <option key={db.name} value={db.name}>
              {db.name}
            </option>
          ))}
        </select>

        {/* Execute Button (Authentic SSMS Green Play Triangle) */}
        <button
          onClick={() => executeQuery()}
          disabled={isExecuting}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-[12px] font-semibold rounded-sm bg-[var(--ssms-execute)] hover:bg-[var(--ssms-execute-hover)] text-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Execute</span>
        </button>

        <button
          onClick={handleParse}
          title="Parse syntax without executing"
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[12px] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)] transition-colors whitespace-nowrap shrink-0"
        >
          <Check className="w-3.5 h-3.5 text-[var(--ssms-accent)]" />
          <span>Parse</span>
        </button>

        <div className="w-px h-5 bg-[var(--ssms-border)] mx-0.5 shrink-0" />

        <button
          onClick={() => editorRef.current?.toggleComment()}
          title="Toggle Comment (Ctrl+/)"
          className="inline-flex items-center gap-1 px-2 py-1 text-[12px] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors whitespace-nowrap shrink-0"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Comment</span>
        </button>

        <button
          onClick={handleFormat}
          title="Format SQL (Ctrl+Shift+F)"
          className="inline-flex items-center gap-1 px-2 py-1 text-[12px] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors whitespace-nowrap shrink-0"
        >
          <Code2 className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">Format</span>
        </button>

        <button
          onClick={() => {
            setIncludePlan((v) => !v);
            notify(!includePlan ? 'Execution Plan capture enabled' : 'Execution Plan capture disabled');
          }}
          title="Include Actual Execution Plan"
          className={`inline-flex items-center gap-1 px-2 py-1 text-[12px] rounded-sm transition-colors whitespace-nowrap shrink-0 ${
            includePlan
              ? 'bg-[var(--ssms-accent-soft)] text-[var(--ssms-accent)] font-medium'
              : 'text-[var(--ssms-text-muted)] hover:bg-[var(--ssms-surface-hover)]'
          }`}
        >
          <GitBranch className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Plan</span>
        </button>

        <button
          onClick={() => openTableDesignerTab(activeDatabase)}
          title="Visual Table Designer"
          className="inline-flex items-center gap-1 px-2 py-1 text-[12px] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors whitespace-nowrap shrink-0"
        >
          <Table2 className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">New Table</span>
        </button>

        <div className="ml-auto flex items-center gap-1 shrink-0">
          <button
            onClick={handleExportDatabase}
            title={`Download ${activeDatabase}.db`}
            className="inline-flex items-center gap-1 px-2 py-1 text-[12px] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Export DB</span>
          </button>
          <button
            onClick={() => setModal('reset-confirm')}
            title="Reset sample databases"
            className="p-1.5 rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main IDE Workbench */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left: Object Explorer */}
        {showExplorer && (
          <>
            <div style={{ width: `${explorerWidth}px` }} className="shrink-0 h-full min-w-0">
              <ObjectExplorer
                databases={databases}
                activeDatabase={activeDatabase}
                onSelectDatabase={handleDbSwitch}
                onRefresh={() => {
                  refreshSchema();
                  notify('Refreshed Object Explorer');
                }}
                onNewQuery={openNewQueryTab}
                onOpenTableDesigner={openTableDesignerTab}
                onNewDatabaseModal={() => setModal('new-db')}
                onDropDatabase={async (name) => {
                  try {
                    await sqlEngine.dropDatabase(name);
                    refreshSchema();
                    notify(`Dropped database '${name}'`);
                  } catch (err: any) {
                    notify(String(err?.message || err));
                  }
                }}
                onDropTable={async (dbName, tblName) => {
                  await sqlEngine.executeScript(`DROP TABLE [dbo].[${tblName}];`, dbName);
                  refreshSchema();
                  notify(`Dropped table dbo.${tblName}`);
                }}
                onDropView={async (dbName, vwName) => {
                  await sqlEngine.executeScript(`DROP VIEW [dbo].[${vwName}];`, dbName);
                  refreshSchema();
                  notify(`Dropped view dbo.${vwName}`);
                }}
                onContextMenu={setContextMenu}
                onClose={() => setShowExplorer(false)}
              />
            </div>
            <div
              onMouseDown={startExplorerResize}
              className="w-1 bg-transparent hover:bg-[var(--ssms-accent)]/70 cursor-col-resize shrink-0 transition-colors"
            />
          </>
        )}

        {/* Center: Editor Tabs + Results Pane */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* Document Tab Strip */}
          <div className="flex items-center bg-[var(--ssms-chrome)] border-b border-[var(--ssms-border)] h-8 overflow-x-auto shrink-0">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTab?.id;
              return (
                <div
                  key={tab.id}
                  onClick={() => {
                    setActiveTabId(tab.id);
                    if (tab.database && tab.database !== activeDatabase) {
                      sqlEngine.setActiveDatabase(tab.database);
                      setActiveDatabase(tab.database);
                    }
                  }}
                  className={`group flex items-center gap-1.5 px-3 h-full text-[12px] border-r border-[var(--ssms-border)] cursor-pointer transition-colors shrink-0 max-w-[220px] ${
                    isActive
                      ? 'bg-[var(--ssms-surface)] text-[var(--ssms-text)] font-medium border-t-2 border-t-[var(--ssms-accent)]'
                      : 'bg-[var(--ssms-chrome)] text-[var(--ssms-text-muted)] hover:bg-[var(--ssms-surface-hover)] border-t-2 border-t-transparent'
                  }`}
                >
                  {tab.kind === 'designer' ? (
                    <Table2 className="w-3.5 h-3.5 shrink-0 text-sky-500" />
                  ) : (
                    <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--ssms-accent)]" />
                  )}
                  <span className="truncate">
                    {tab.title}
                    {tab.isDirty ? ' *' : ''}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(tab.id);
                    }}
                    title="Close tab"
                    className="ml-1 p-0.5 rounded-sm opacity-60 hover:opacity-100 hover:bg-black/15 dark:hover:bg-white/15"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
            <button
              onClick={() => openNewQueryTab()}
              title="New Query Tab (Ctrl+N)"
              className="flex items-center justify-center w-8 h-full text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] hover:bg-[var(--ssms-surface-hover)] shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Active Tab Content */}
          <div className="flex-1 min-h-0 overflow-hidden">
            {activeTab?.kind === 'designer' ? (
              <TableDesigner
                database={activeTab.database}
                onExecuteSql={async (sql) => {
                  const res = await sqlEngine.executeScript(sql, activeTab.database);
                  refreshSchema();
                  setTabs((prev) =>
                    prev.map((t) => (t.id === activeTab.id ? { ...t, lastResult: res } : t))
                  );
                  setResultsTab('messages');
                  notify(res.hasError ? 'Failed to create table' : 'Table created successfully');
                }}
                onOpenScript={(sql, title) => openNewQueryTab(activeTab.database, sql, title, false)}
              />
            ) : (
              <SqlEditor
                ref={editorRef}
                value={activeTab?.content || ''}
                onChange={(val) =>
                  setTabs((prev) =>
                    prev.map((t) =>
                      t.id === activeTab?.id ? { ...t, content: val, isDirty: true } : t
                    )
                  )
                }
                onExecute={(sqlText) => executeQuery(sqlText)}
                onFormat={handleFormat}
                onCursorChange={(line, col) =>
                  setTabs((prev) =>
                    prev.map((t) =>
                      t.id === activeTab?.id ? { ...t, cursorLine: line, cursorCol: col } : t
                    )
                  )
                }
                theme={theme}
                activeDbMeta={activeDbMeta}
                allDatabases={databases}
              />
            )}
          </div>

          {/* Horizontal Splitter */}
          <div
            onMouseDown={startResultsResize}
            className="h-1 bg-transparent hover:bg-[var(--ssms-accent)]/70 cursor-row-resize shrink-0 transition-colors"
          />

          {/* Bottom: Results / Messages / Execution Plan */}
          <div style={{ height: `${resultsHeight}px` }} className="shrink-0 min-h-0">
            <ResultsPane
              result={lastResult}
              activeTab={resultsTab}
              onTabChange={setResultsTab}
              viewMode={resultsViewMode}
              onViewModeChange={setResultsViewMode}
              onJumpToLine={(line) => editorRef.current?.goToLine(line)}
              onFixWithAi={(errorText) => {
                setShowLibrary(false);
                setShowAiAgent(true);
                setPendingAiRequest({
                  id: Date.now(),
                  action: 'fix',
                  message: `Fix this SQL error: ${errorText.split('\n').slice(0, 2).join(' ')}`,
                });
              }}
              onNotify={notify}
              isExecuting={isExecuting}
            />
          </div>
        </main>

        {/* Right: SQL AI Agent Drawer */}
        {showAiAgent && (
          <AiAgentDrawer
            activeDatabase={activeTab?.database || activeDatabase}
            activeDbMeta={activeDbMeta}
            currentSql={activeTab?.content || ''}
            lastError={lastResult?.messages.find((m) => m.severity === 'error')?.text}
            pendingRequest={pendingAiRequest}
            onClearPendingRequest={() => setPendingAiRequest(null)}
            onClose={() => setShowAiAgent(false)}
            onRunSql={(sql, title) =>
              openNewQueryTab(activeTab?.database || activeDatabase, sql, title, true)
            }
            onInsertSql={(sql) => {
              if (activeTab?.kind === 'query') {
                editorRef.current?.insertText(sql);
                notify('Inserted AI query into editor');
              } else {
                openNewQueryTab(activeTab?.database || activeDatabase, sql, 'AI_Query.sql', false);
              }
            }}
            onOpenSqlInTab={(sql, title) =>
              openNewQueryTab(activeTab?.database || activeDatabase, sql, title, false)
            }
          />
        )}

        {/* Right: Practice Query Library Drawer */}
        {showLibrary && (
          <QueryLibraryDrawer
            onClose={() => setShowLibrary(false)}
            onLoadQuery={(sql, title, db, autoRun) => openNewQueryTab(db, sql, title, autoRun)}
            savedScripts={savedScripts}
            onDeleteSavedScript={(id) => {
              setSavedScripts((prev) => {
                const next = prev.filter((s) => s.id !== id);
                saveSavedScripts(next);
                return next;
              });
              notify('Deleted saved script');
            }}
            history={history}
            onClearHistory={() => {
              setHistory([]);
              saveQueryHistory([]);
              notify('Cleared query history');
            }}
          />
        )}
      </div>

      {/* Bottom SSMS Status Bar — displays real active connection/editor values */}
      <footer
        className="flex items-center justify-between px-3 h-6 text-[11.5px] font-code shrink-0"
        style={{
          backgroundColor: lastResult?.hasError ? '#a1260d' : 'var(--ssms-status-bg)',
          color: 'var(--ssms-status-text)',
        }}
      >
        <div className="flex items-center gap-4 truncate">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <Server className="w-3 h-3" />
            <span>localhost\SQLEXPRESS</span>
          </span>
          <span className="whitespace-nowrap hidden sm:inline">sa</span>
          <span className="whitespace-nowrap">{activeTab?.database || activeDatabase}</span>
        </div>

        <div className="flex items-center gap-4 tabular-nums shrink-0">
          <span>
            Ln {activeTab?.cursorLine || 1}, Col {activeTab?.cursorCol || 1}
          </span>
          {lastResult && (
            <>
              <span>{formatDuration(lastResult.totalMs)}</span>
              <span>
                {lastResult.totalRows} {lastResult.totalRows === 1 ? 'row' : 'rows'}
              </span>
            </>
          )}
        </div>
      </footer>

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          className="fixed z-50 min-w-[210px] py-1 bg-[var(--ssms-chrome)] border border-[var(--ssms-border)] rounded shadow-2xl"
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 220),
            top: Math.min(contextMenu.y, window.innerHeight - 280),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {contextMenu.title && (
            <div className="px-3 py-1 text-[11px] font-semibold text-[var(--ssms-text-subtle)] border-b border-[var(--ssms-border-subtle)] mb-1 font-code">
              {contextMenu.title}
            </div>
          )}
          {contextMenu.actions.map((action) => (
            <React.Fragment key={action.id}>
              <button
                onClick={() => {
                  setContextMenu(null);
                  action.onClick();
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 text-left text-[12px] transition-colors ${
                  action.danger
                    ? 'text-[var(--ssms-error)] hover:bg-red-600 hover:text-white'
                    : 'text-[var(--ssms-text)] hover:bg-[var(--ssms-accent)] hover:text-white'
                }`}
              >
                <span>{action.label}</span>
                {action.shortcut && (
                  <span className="text-[11px] opacity-70 font-code ml-4">{action.shortcut}</span>
                )}
              </button>
              {action.separator && (
                <div className="my-1 border-b border-[var(--ssms-border-subtle)]" />
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* Dialog Modals */}
      {modal === 'new-db' && (
        <NewDatabaseModal
          onClose={() => setModal(null)}
          onCreate={async (name) => {
            try {
              await sqlEngine.createDatabase(name);
              sqlEngine.setActiveDatabase(name);
              refreshSchema();
              setActiveDatabase(name);
              notify(`Created database '${name}'`);
            } catch (err: any) {
              notify(String(err?.message || err));
            }
          }}
        />
      )}

      {modal === 'save-script' && (
        <SaveScriptModal
          defaultName={activeTab?.title || 'SQLQuery.sql'}
          onClose={() => setModal(null)}
          onSave={handleSaveScript}
        />
      )}

      {modal === 'shortcuts' && <ShortcutsModal onClose={() => setModal(null)} />}

      {modal === 'reset-confirm' && (
        <ConfirmResetModal
          onClose={() => setModal(null)}
          onConfirm={async () => {
            await sqlEngine.resetAllDatabases();
            refreshSchema();
            setActiveDatabase('PracticeDB');
            notify('Sample databases restored');
          }}
        />
      )}

      {/* Non-blocking Toast Notification */}
      {toast && (
        <div className="fixed bottom-9 right-4 z-50 px-3.5 py-2 text-[12px] font-medium bg-[var(--ssms-chrome)] text-[var(--ssms-text)] border border-[var(--ssms-border)] rounded shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

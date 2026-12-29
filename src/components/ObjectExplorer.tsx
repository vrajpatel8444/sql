import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Columns3,
  Database,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  KeyRound,
  Link2,
  ListTree,
  Plus,
  RefreshCw,
  Search,
  Server,
  Table2,
  X,
  Zap,
} from 'lucide-react';
import { ContextMenuState, DatabaseMeta, TableMeta, ViewMeta } from '../types/sql';

interface ObjectExplorerProps {
  databases: DatabaseMeta[];
  activeDatabase: string;
  onSelectDatabase: (dbName: string) => void;
  onRefresh: () => void;
  onNewQuery: (dbName: string, sql?: string, title?: string, autoRun?: boolean) => void;
  onOpenTableDesigner: (dbName: string) => void;
  onNewDatabaseModal: () => void;
  onDropDatabase: (dbName: string) => void;
  onDropTable: (dbName: string, tableName: string) => void;
  onDropView: (dbName: string, viewName: string) => void;
  onContextMenu: (menu: ContextMenuState) => void;
  onClose?: () => void;
}

export const ObjectExplorer: React.FC<ObjectExplorerProps> = ({
  databases,
  activeDatabase,
  onSelectDatabase,
  onRefresh,
  onNewQuery,
  onOpenTableDesigner,
  onNewDatabaseModal,
  onDropDatabase,
  onDropTable,
  onDropView,
  onContextMenu,
  onClose,
}) => {
  const [filterText, setFilterText] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    server: true,
    databases: true,
    'db:PracticeDB': true,
    'db:PracticeDB:tables': true,
    'db:PracticeDB:views': false,
    'db:PracticeDB:prog': false,
    'db:UniversityDB': false,
    'db:sys': false,
  });

  const toggle = (key: string) => {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const { userDbs, sysDbs } = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const matchDb = (db: DatabaseMeta) => {
      if (!q) return true;
      if (db.name.toLowerCase().includes(q)) return true;
      if (db.tables.some((t) => t.name.toLowerCase().includes(q))) return true;
      if (db.views.some((v) => v.name.toLowerCase().includes(q))) return true;
      if (db.procedures.some((p) => p.name.toLowerCase().includes(q))) return true;
      return false;
    };
    return {
      userDbs: databases.filter((d) => !d.isSystem && matchDb(d)),
      sysDbs: databases.filter((d) => d.isSystem && matchDb(d)),
    };
  }, [databases, filterText]);

  const filterQuery = filterText.trim().toLowerCase();

  const openDbMenu = (e: React.MouseEvent, db: DatabaseMeta) => {
    e.preventDefault();
    e.stopPropagation();
    const actions = [
      {
        id: 'new-query',
        label: 'New Query',
        shortcut: 'Ctrl+N',
        onClick: () => onNewQuery(db.name),
      },
      {
        id: 'new-table',
        label: 'New Table Designer...',
        onClick: () => onOpenTableDesigner(db.name),
      },
      {
        id: 'list-tables',
        label: 'Show Tables (sp_tables)',
        onClick: () => onNewQuery(db.name, `USE [${db.name}];\nGO\nEXEC sp_tables;`, `${db.name}_tables.sql`, true),
      },
      {
        id: 'refresh',
        label: 'Refresh',
        separator: !db.isSystem,
        onClick: onRefresh,
      },
    ];
    if (!db.isSystem) {
      actions.push({
        id: 'drop-db',
        label: `Delete Database '${db.name}'`,
        danger: true,
        onClick: () => onDropDatabase(db.name),
      } as any);
    }
    onContextMenu({ x: e.clientX, y: e.clientY, title: db.name, actions });
  };

  const openTableMenu = (e: React.MouseEvent, dbName: string, tbl: TableMeta) => {
    e.preventDefault();
    e.stopPropagation();
    const colList = tbl.columns.map((c) => `    [${c.name}]`).join(',\n');
    const insertCols = tbl.columns.filter((c) => !c.isAutoIncrement).map((c) => `[${c.name}]`).join(', ');
    const insertVals = tbl.columns.filter((c) => !c.isAutoIncrement).map((c) => `<${c.name}, ${c.type}>`).join(', ');
    const createScript =
      `USE [${dbName}];\nGO\n\n` +
      `CREATE TABLE [dbo].[${tbl.name}] (\n` +
      tbl.columns
        .map(
          (c) =>
            `    [${c.name}] ${c.type}${c.isAutoIncrement ? ' IDENTITY(1,1)' : ''}${c.notNull ? ' NOT NULL' : ' NULL'}${c.isPrimaryKey ? ' PRIMARY KEY' : ''}`
        )
        .join(',\n') +
      `\n);`;

    onContextMenu({
      x: e.clientX,
      y: e.clientY,
      title: `dbo.${tbl.name}`,
      actions: [
        {
          id: 'select-top',
          label: 'Select Top 1000 Rows',
          onClick: () =>
            onNewQuery(
              dbName,
              `-- Script for SelectTopNRows\nUSE [${dbName}];\nGO\n\nSELECT TOP (1000)\n${colList}\nFROM [dbo].[${tbl.name}];`,
              `${tbl.name}_Top1000.sql`,
              true
            ),
        },
        {
          id: 'sp-help',
          label: 'Inspect Table (sp_help)',
          separator: true,
          onClick: () =>
            onNewQuery(
              dbName,
              `USE [${dbName}];\nGO\n\nEXEC sp_help '${tbl.name}';`,
              `${tbl.name}_Schema.sql`,
              true
            ),
        },
        {
          id: 'script-create',
          label: 'Script Table as CREATE',
          onClick: () => onNewQuery(dbName, createScript, `CREATE_${tbl.name}.sql`, false),
        },
        {
          id: 'script-select',
          label: 'Script Table as SELECT',
          onClick: () =>
            onNewQuery(
              dbName,
              `USE [${dbName}];\nGO\n\nSELECT\n${colList}\nFROM [dbo].[${tbl.name}];`,
              `SELECT_${tbl.name}.sql`,
              false
            ),
        },
        {
          id: 'script-insert',
          label: 'Script Table as INSERT',
          onClick: () =>
            onNewQuery(
              dbName,
              `USE [${dbName}];\nGO\n\nINSERT INTO [dbo].[${tbl.name}] (${insertCols})\nVALUES (${insertVals});`,
              `INSERT_${tbl.name}.sql`,
              false
            ),
        },
        {
          id: 'script-update',
          label: 'Script Table as UPDATE',
          separator: true,
          onClick: () =>
            onNewQuery(
              dbName,
              `USE [${dbName}];\nGO\n\nUPDATE [dbo].[${tbl.name}]\nSET ${tbl.columns.filter((c) => !c.isPrimaryKey).slice(0, 1).map((c) => `[${c.name}] = <value>`).join(', ') || '[col] = <value>'}\nWHERE <Search Conditions>;`,
              `UPDATE_${tbl.name}.sql`,
              false
            ),
        },
        {
          id: 'drop-table',
          label: 'Delete (DROP TABLE)',
          danger: true,
          onClick: () => onDropTable(dbName, tbl.name),
        },
      ],
    });
  };

  const openViewMenu = (e: React.MouseEvent, dbName: string, vw: ViewMeta) => {
    e.preventDefault();
    e.stopPropagation();
    onContextMenu({
      x: e.clientX,
      y: e.clientY,
      title: `dbo.${vw.name}`,
      actions: [
        {
          id: 'select-view',
          label: 'Select Top 1000 Rows',
          onClick: () =>
            onNewQuery(
              dbName,
              `USE [${dbName}];\nGO\n\nSELECT TOP (1000) *\nFROM [dbo].[${vw.name}];`,
              `${vw.name}.sql`,
              true
            ),
        },
        {
          id: 'script-view',
          label: 'Script View as CREATE',
          separator: true,
          onClick: () =>
            onNewQuery(dbName, `USE [${dbName}];\nGO\n\n${vw.createSql};`, `VIEW_${vw.name}.sql`, false),
        },
        {
          id: 'drop-view',
          label: 'Delete (DROP VIEW)',
          danger: true,
          onClick: () => onDropView(dbName, vw.name),
        },
      ],
    });
  };

  const renderDatabaseNode = (db: DatabaseMeta) => {
    const dbKey = `db:${db.name}`;
    const isDbOpen = !!expanded[dbKey] || (!!filterQuery && !db.isSystem);
    const isActive = activeDatabase.toLowerCase() === db.name.toLowerCase();
    const tblsKey = `${dbKey}:tables`;
    const vwsKey = `${dbKey}:views`;
    const progKey = `${dbKey}:prog`;

    const visibleTables = filterQuery
      ? db.tables.filter((t) => t.name.toLowerCase().includes(filterQuery) || db.name.toLowerCase().includes(filterQuery))
      : db.tables;
    const visibleViews = filterQuery
      ? db.views.filter((v) => v.name.toLowerCase().includes(filterQuery) || db.name.toLowerCase().includes(filterQuery))
      : db.views;
    const visibleProcs = filterQuery
      ? db.procedures.filter((p) => p.name.toLowerCase().includes(filterQuery) || db.name.toLowerCase().includes(filterQuery))
      : db.procedures;

    return (
      <div key={db.name}>
        <div
          className={`group flex items-center gap-1.5 px-2 py-1 text-[12.5px] cursor-pointer rounded-sm transition-colors ${
            isActive
              ? 'bg-[var(--ssms-accent-soft)] text-[var(--ssms-text)] font-medium'
              : 'hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]'
          }`}
          style={{ paddingLeft: db.isSystem ? '36px' : '24px' }}
          onClick={() => {
            onSelectDatabase(db.name);
            toggle(dbKey);
          }}
          onContextMenu={(e) => openDbMenu(e, db)}
        >
          <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[var(--ssms-text-muted)]">
            {isDbOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </span>
          <Database className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[var(--ssms-accent)]' : 'text-amber-500'}`} />
          <span className="truncate flex-1">{db.name}</span>
          <button
            title={`New query in ${db.name}`}
            className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-black/15 dark:hover:bg-white/10 transition-opacity"
            onClick={(e) => {
              e.stopPropagation();
              onNewQuery(db.name);
            }}
          >
            <FileCode2 className="w-3 h-3 text-[var(--ssms-text-muted)]" />
          </button>
        </div>

        {isDbOpen && (
          <div>
            {/* Tables Folder */}
            <div
              className="group flex items-center gap-1.5 py-1 pr-2 text-[12px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
              style={{ paddingLeft: db.isSystem ? '52px' : '40px' }}
              onClick={() => toggle(tblsKey)}
              onContextMenu={(e) => {
                e.preventDefault();
                onContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  title: `${db.name} / Tables`,
                  actions: [
                    { id: 'new-tbl', label: 'New Table...', onClick: () => onOpenTableDesigner(db.name) },
                    { id: 'refresh', label: 'Refresh', onClick: onRefresh },
                  ],
                });
              }}
            >
              <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                {expanded[tblsKey] || filterQuery ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </span>
              {expanded[tblsKey] || filterQuery ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-amber-500/90" />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500/90" />
              )}
              <span className="flex-1 truncate">Tables ({visibleTables.length})</span>
              <button
                title="Create new table"
                className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-black/15 dark:hover:bg-white/10"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenTableDesigner(db.name);
                }}
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            {(expanded[tblsKey] || !!filterQuery) && (
              <div>
                {visibleTables.length === 0 ? (
                  <div
                    className="py-1 text-[11.5px] italic text-[var(--ssms-text-subtle)]"
                    style={{ paddingLeft: db.isSystem ? '72px' : '60px' }}
                  >
                    No tables
                  </div>
                ) : (
                  visibleTables.map((tbl) => {
                    const tblKey = `${dbKey}:tbl:${tbl.name}`;
                    const colsKey = `${tblKey}:cols`;
                    const idxKey = `${tblKey}:idx`;
                    return (
                      <div key={tbl.name}>
                        <div
                          className="group flex items-center gap-1.5 py-1 pr-2 text-[12px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
                          style={{ paddingLeft: db.isSystem ? '68px' : '56px' }}
                          onClick={() => toggle(tblKey)}
                          onDoubleClick={() =>
                            onNewQuery(
                              db.name,
                              `SELECT TOP (1000) *\nFROM [dbo].[${tbl.name}];`,
                              `${tbl.name}_Top1000.sql`,
                              true
                            )
                          }
                          onContextMenu={(e) => openTableMenu(e, db.name, tbl)}
                        >
                          <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[var(--ssms-text-muted)]">
                            {expanded[tblKey] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </span>
                          <Table2 className="w-3.5 h-3.5 shrink-0 text-sky-500" />
                          <span className="truncate flex-1">
                            <span className="text-[var(--ssms-text-subtle)]">dbo.</span>
                            {tbl.name}
                          </span>
                          <span className="text-[11px] tabular-nums text-[var(--ssms-text-subtle)] group-hover:hidden">
                            {tbl.rowCount}
                          </span>
                          <button
                            title="Select Top 1000 Rows"
                            className="hidden group-hover:inline-flex p-0.5 rounded hover:bg-black/15 dark:hover:bg-white/10"
                            onClick={(e) => {
                              e.stopPropagation();
                              onNewQuery(
                                db.name,
                                `SELECT TOP (1000) *\nFROM [dbo].[${tbl.name}];`,
                                `${tbl.name}_Top1000.sql`,
                                true
                              );
                            }}
                          >
                            <Zap className="w-3 h-3 text-[var(--ssms-execute)]" />
                          </button>
                        </div>

                        {expanded[tblKey] && (
                          <div>
                            {/* Columns */}
                            <div
                              className="flex items-center gap-1.5 py-0.5 pr-2 text-[11.5px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
                              style={{ paddingLeft: db.isSystem ? '84px' : '72px' }}
                              onClick={() => toggle(colsKey)}
                            >
                              {expanded[colsKey] !== false ? (
                                <ChevronDown className="w-3 h-3 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3 h-3 shrink-0" />
                              )}
                              <Columns3 className="w-3 h-3 shrink-0" />
                              <span>Columns ({tbl.columns.length})</span>
                            </div>
                            {expanded[colsKey] !== false &&
                              tbl.columns.map((col) => (
                                <div
                                  key={col.name}
                                  className="flex items-center gap-1.5 py-0.5 pr-2 text-[11.5px] font-code hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
                                  style={{ paddingLeft: db.isSystem ? '100px' : '88px' }}
                                  title={`${col.name} ${col.type} ${col.notNull ? 'NOT NULL' : 'NULL'}${col.references ? ` → ${col.references}` : ''}`}
                                >
                                  {col.isPrimaryKey ? (
                                    <KeyRound className="w-3 h-3 shrink-0 text-amber-400" />
                                  ) : col.isForeignKey ? (
                                    <Link2 className="w-3 h-3 shrink-0 text-sky-400" />
                                  ) : (
                                    <span className="w-3 h-3 shrink-0" />
                                  )}
                                  <span className="truncate">{col.name}</span>
                                  <span className="text-[10.5px] text-[var(--ssms-text-subtle)] ml-auto truncate">
                                    {col.type}
                                  </span>
                                </div>
                              ))}

                            {/* Indexes */}
                            <div
                              className="flex items-center gap-1.5 py-0.5 pr-2 text-[11.5px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
                              style={{ paddingLeft: db.isSystem ? '84px' : '72px' }}
                              onClick={() => toggle(idxKey)}
                            >
                              {expanded[idxKey] ? (
                                <ChevronDown className="w-3 h-3 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3 h-3 shrink-0" />
                              )}
                              <ListTree className="w-3 h-3 shrink-0" />
                              <span>Indexes ({tbl.indexes.length})</span>
                            </div>
                            {expanded[idxKey] &&
                              tbl.indexes.map((idx) => (
                                <div
                                  key={idx.name}
                                  className="flex items-center gap-1.5 py-0.5 pr-2 text-[11px] font-code text-[var(--ssms-text-muted)] truncate"
                                  style={{ paddingLeft: db.isSystem ? '100px' : '88px' }}
                                >
                                  <span className="truncate">{idx.name}</span>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Views Folder */}
            <div
              className="flex items-center gap-1.5 py-1 pr-2 text-[12px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
              style={{ paddingLeft: db.isSystem ? '52px' : '40px' }}
              onClick={() => toggle(vwsKey)}
            >
              <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                {expanded[vwsKey] || (filterQuery && visibleViews.length > 0) ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
              </span>
              <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500/80" />
              <span className="truncate">Views ({visibleViews.length})</span>
            </div>

            {(expanded[vwsKey] || (!!filterQuery && visibleViews.length > 0)) &&
              visibleViews.map((vw) => (
                <div
                  key={vw.name}
                  className="group flex items-center gap-1.5 py-1 pr-2 text-[12px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
                  style={{ paddingLeft: db.isSystem ? '68px' : '56px' }}
                  onDoubleClick={() =>
                    onNewQuery(
                      db.name,
                      `SELECT TOP (1000) *\nFROM [dbo].[${vw.name}];`,
                      `${vw.name}.sql`,
                      true
                    )
                  }
                  onContextMenu={(e) => openViewMenu(e, db.name, vw)}
                >
                  <Eye className="w-3.5 h-3.5 shrink-0 text-emerald-500 ml-4" />
                  <span className="truncate">
                    <span className="text-[var(--ssms-text-subtle)]">dbo.</span>
                    {vw.name}
                  </span>
                </div>
              ))}

            {/* Programmability / Stored Procedures */}
            <div
              className="flex items-center gap-1.5 py-1 pr-2 text-[12px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
              style={{ paddingLeft: db.isSystem ? '52px' : '40px' }}
              onClick={() => toggle(progKey)}
            >
              <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                {expanded[progKey] || (filterQuery && visibleProcs.length > 0) ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
              </span>
              <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500/80" />
              <span className="truncate">Stored Procedures ({visibleProcs.length})</span>
            </div>

            {(expanded[progKey] || (!!filterQuery && visibleProcs.length > 0)) &&
              visibleProcs.map((proc) => (
                <div
                  key={proc.name}
                  className="group flex items-center gap-1.5 py-1 pr-2 text-[12px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
                  style={{ paddingLeft: db.isSystem ? '68px' : '56px' }}
                  onDoubleClick={() => {
                    const paramArgs = proc.parameters.map((p) => `${p} = 'value'`).join(', ');
                    onNewQuery(
                      db.name,
                      `USE [${db.name}];\nGO\n\nEXEC [dbo].[${proc.name}] ${paramArgs};`,
                      `EXEC_${proc.name}.sql`,
                      false
                    );
                  }}
                >
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 text-violet-400 ml-4" />
                  <span className="truncate">
                    <span className="text-[var(--ssms-text-subtle)]">dbo.</span>
                    {proc.name}
                  </span>
                </div>
              ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="flex flex-col h-full bg-[var(--ssms-chrome)] border-r border-[var(--ssms-border)] min-w-0">
      {/* Pane Header */}
      <div className="flex items-center justify-between px-3 h-8 border-b border-[var(--ssms-border-subtle)] shrink-0">
        <span className="text-[12px] font-semibold text-[var(--ssms-text)] truncate">
          Object Explorer
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={onNewDatabaseModal}
            title="New Database"
            className="p-1 rounded hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRefresh}
            title="Refresh Object Explorer"
            className="p-1 rounded hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          {onClose && (
            <button
              onClick={onClose}
              title="Close Object Explorer"
              className="p-1 rounded hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Filter Input */}
      <div className="px-2 py-1.5 border-b border-[var(--ssms-border-subtle)] shrink-0">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2 text-[var(--ssms-text-subtle)] pointer-events-none" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter objects..."
            className="w-full h-7 pl-7 pr-6 text-[12px] bg-[var(--ssms-surface)] text-[var(--ssms-text)] placeholder:text-[var(--ssms-text-subtle)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
          />
          {filterText && (
            <button
              onClick={() => setFilterText('')}
              className="absolute right-1.5 text-[var(--ssms-text-subtle)] hover:text-[var(--ssms-text)]"
              aria-label="Clear filter"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Tree */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-1.5">
        {/* Server Root */}
        <div
          className="flex items-center gap-1.5 px-2 py-1 text-[12.5px] font-medium cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
          onClick={() => toggle('server')}
        >
          <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[var(--ssms-text-muted)]">
            {expanded.server ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </span>
          <Server className="w-3.5 h-3.5 shrink-0 text-[var(--ssms-execute)]" />
          <span className="truncate">localhost\SQLEXPRESS</span>
        </div>

        {expanded.server && (
          <div>
            {/* Databases Folder */}
            <div
              className="group flex items-center gap-1.5 py-1 pl-4 pr-2 text-[12.5px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
              onClick={() => toggle('databases')}
              onContextMenu={(e) => {
                e.preventDefault();
                onContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  title: 'Databases',
                  actions: [
                    { id: 'new-db', label: 'New Database...', onClick: onNewDatabaseModal },
                    { id: 'refresh', label: 'Refresh', onClick: onRefresh },
                  ],
                });
              }}
            >
              <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-[var(--ssms-text-muted)]">
                {expanded.databases ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              </span>
              {expanded.databases ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              )}
              <span className="flex-1 truncate">Databases</span>
            </div>

            {expanded.databases && (
              <div>
                {/* System Databases */}
                <div
                  className="flex items-center gap-1.5 py-1 pl-6 pr-2 text-[12px] cursor-pointer hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)]"
                  onClick={() => toggle('db:sys')}
                >
                  <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
                    {expanded['db:sys'] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  </span>
                  <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500/70" />
                  <span className="truncate">System Databases</span>
                </div>
                {expanded['db:sys'] && sysDbs.map((db) => renderDatabaseNode(db))}

                {/* User Databases */}
                {userDbs.map((db) => renderDatabaseNode(db))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};

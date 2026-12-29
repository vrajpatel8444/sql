import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileText,
  Filter,
  GitBranch,
  Info,
  Layers,
  MessageSquareText,
  Search,
  Sigma,
  SortAsc,
  Table,
  Terminal,
} from 'lucide-react';
import {
  CellValue,
  ExecutionPlanNode,
  ExecutionResult,
  MessageEntry,
  QueryResultSet,
  ResultsBottomTab,
  ResultsViewMode,
} from '../types/sql';

interface ResultsPaneProps {
  result?: ExecutionResult;
  activeTab: ResultsBottomTab;
  onTabChange: (tab: ResultsBottomTab) => void;
  viewMode: ResultsViewMode;
  onViewModeChange: (mode: ResultsViewMode) => void;
  onJumpToLine?: (line: number) => void;
  onFixWithAi?: (errorText: string) => void;
  onNotify: (msg: string) => void;
  isExecuting?: boolean;
}

function formatCellText(val: CellValue): string {
  if (val === null || val === undefined) return 'NULL';
  if (val instanceof Uint8Array) return `0x${Array.from(val.slice(0, 16)).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  return String(val);
}

function isNumericValue(val: CellValue): boolean {
  return typeof val === 'number';
}

function toCsv(rs: QueryResultSet): string {
  const esc = (v: CellValue) => {
    const s = v === null || v === undefined ? '' : formatCellText(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    rs.columns.map((c) => esc(c)).join(','),
    ...rs.rows.map((row) => row.map(esc).join(',')),
  ].join('\n');
}

function toTsv(rs: QueryResultSet, includeHeaders = true): string {
  const lines = rs.rows.map((row) => row.map((v) => formatCellText(v).replace(/\t/g, ' ')).join('\t'));
  if (includeHeaders) {
    lines.unshift(rs.columns.join('\t'));
  }
  return lines.join('\n');
}

function toAsciiTable(rs: QueryResultSet): string {
  const widths = rs.columns.map((col, ci) => {
    let max = col.length;
    for (const row of rs.rows.slice(0, 200)) {
      const len = formatCellText(row[ci]).length;
      if (len > max) max = len;
    }
    return Math.min(max, 42);
  });
  const pad = (s: string, w: number) => (s.length > w ? s.slice(0, w - 1) + '…' : s.padEnd(w, ' '));
  const header = rs.columns.map((c, i) => pad(c, widths[i])).join(' ');
  const sep = widths.map((w) => '-'.repeat(w)).join(' ');
  const body = rs.rows.map((r) => r.map((v, i) => pad(formatCellText(v), widths[i])).join(' '));
  return [header, sep, ...body, '', `(${rs.rowCount} ${rs.rowCount === 1 ? 'row' : 'rows'} affected)`].join('\n');
}

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const SingleResultGrid: React.FC<{
  resultSet: QueryResultSet;
  index: number;
  onNotify: (msg: string) => void;
}> = ({ resultSet, index, onNotify }) => {
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedRow, setSelectedRow] = useState<number | null>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [colWidths, setColWidths] = useState<Record<number, number>>({});

  const processedRows = useMemo(() => {
    let rows = resultSet.rows;
    const q = filterQuery.trim().toLowerCase();
    if (q) {
      rows = rows.filter((r) => r.some((cell) => formatCellText(cell).toLowerCase().includes(q)));
    }
    if (sortCol !== null) {
      rows = [...rows].sort((a, b) => {
        const va = a[sortCol];
        const vb = b[sortCol];
        if (va === null && vb === null) return 0;
        if (va === null) return sortDir === 'asc' ? -1 : 1;
        if (vb === null) return sortDir === 'asc' ? 1 : -1;
        if (typeof va === 'number' && typeof vb === 'number') {
          return sortDir === 'asc' ? va - vb : vb - va;
        }
        return sortDir === 'asc'
          ? String(va).localeCompare(String(vb))
          : String(vb).localeCompare(String(va));
      });
    }
    return rows;
  }, [resultSet.rows, sortCol, sortDir, filterQuery]);

  const handleSort = (ci: number) => {
    if (sortCol === ci) {
      if (sortDir === 'asc') setSortDir('desc');
      else {
        setSortCol(null);
        setSortDir('asc');
      }
    } else {
      setSortCol(ci);
      setSortDir('asc');
    }
  };

  const startResize = (e: React.MouseEvent, ci: number) => {
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = colWidths[ci] || 150;
    const onMove = (ev: MouseEvent) => {
      setColWidths((prev) => ({ ...prev, [ci]: Math.max(70, startWidth + (ev.clientX - startX)) }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).then(() => onNotify(label));
  };

  return (
    <div className="flex flex-col border-b border-[var(--ssms-border)] last:border-b-0">
      {/* Compact Result Set Action Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1 bg-[var(--ssms-surface-alt)] border-b border-[var(--ssms-border-subtle)] text-[11.5px] shrink-0">
        <div className="flex items-center gap-2 text-[var(--ssms-text-muted)] truncate">
          <span className="font-medium text-[var(--ssms-text)]">Result {index + 1}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {processedRows.length} {processedRows.length === 1 ? 'row' : 'rows'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{resultSet.executionMs.toFixed(1)} ms</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {resultSet.rows.length > 5 && (
            <div className="relative flex items-center">
              <Search className="w-3 h-3 absolute left-1.5 text-[var(--ssms-text-subtle)] pointer-events-none" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter rows..."
                className="h-5.5 w-32 pl-5 pr-2 text-[11px] bg-[var(--ssms-surface)] text-[var(--ssms-text)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
              />
            </div>
          )}
          <button
            onClick={() => copyText(toTsv(resultSet, true), 'Copied result set with headers')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors whitespace-nowrap"
            title="Copy all rows with headers (TSV)"
          >
            <Copy className="w-3 h-3" />
            <span>Copy</span>
          </button>
          <button
            onClick={() => {
              downloadBlob(`query_result_${index + 1}.csv`, toCsv(resultSet), 'text/csv;charset=utf-8;');
              onNotify(`Downloaded query_result_${index + 1}.csv`);
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors whitespace-nowrap"
            title="Export as CSV"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
          <button
            onClick={() => {
              const obj = resultSet.rows.map((r) =>
                Object.fromEntries(resultSet.columns.map((c, ci) => [c, r[ci]]))
              );
              downloadBlob(`query_result_${index + 1}.json`, JSON.stringify(obj, null, 2), 'application/json');
              onNotify(`Downloaded query_result_${index + 1}.json`);
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)] transition-colors whitespace-nowrap"
            title="Export as JSON"
          >
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Data Grid */}
      <div className="overflow-auto max-h-[380px] select-text">
        <table className="w-full border-collapse font-code text-[12px] table-fixed min-w-max">
          <thead className="sticky top-0 z-10 bg-[var(--ssms-grid-header)]">
            <tr>
              <th className="w-10 px-2 py-1 text-right text-[11px] font-normal text-[var(--ssms-text-subtle)] border-r border-b border-[var(--ssms-border)] select-none">
                #
              </th>
              {resultSet.columns.map((col, ci) => {
                const isSorted = sortCol === ci;
                const width = colWidths[ci] || Math.min(Math.max(col.length * 10 + 44, 110), 260);
                return (
                  <th
                    key={`${col}_${ci}`}
                    style={{ width: `${width}px` }}
                    onClick={() => handleSort(ci)}
                    className="relative px-2.5 py-1.5 text-left font-semibold text-[var(--ssms-text)] border-r border-b border-[var(--ssms-border)] cursor-pointer hover:bg-[var(--ssms-surface-hover)] transition-colors select-none"
                  >
                    <div className="flex items-center justify-between gap-1 overflow-hidden">
                      <span className="truncate">{col}</span>
                      {isSorted && (
                        sortDir === 'asc'
                          ? <ArrowUp className="w-3 h-3 shrink-0 text-[var(--ssms-accent)]" />
                          : <ArrowDown className="w-3 h-3 shrink-0 text-[var(--ssms-accent)]" />
                      )}
                    </div>
                    <div
                      onMouseDown={(e) => startResize(e, ci)}
                      className="absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-[var(--ssms-accent)]/60"
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {processedRows.length === 0 ? (
              <tr>
                <td
                  colSpan={resultSet.columns.length + 1}
                  className="px-4 py-6 text-center text-[var(--ssms-text-subtle)] italic font-sans"
                >
                  0 rows returned
                </td>
              </tr>
            ) : (
              processedRows.slice(0, 1000).map((row, ri) => {
                const isSelected = selectedRow === ri;
                return (
                  <tr
                    key={ri}
                    onClick={() => setSelectedRow(ri)}
                    className={`${
                      isSelected
                        ? 'bg-[var(--ssms-row-sel)]'
                        : ri % 2 === 1
                        ? 'bg-[var(--ssms-grid-alt)] hover:bg-[var(--ssms-surface-hover)]'
                        : 'bg-[var(--ssms-surface)] hover:bg-[var(--ssms-surface-hover)]'
                    }`}
                  >
                    <td className="px-2 py-1 text-right text-[11px] tabular-nums text-[var(--ssms-text-subtle)] bg-[var(--ssms-grid-header)]/50 border-r border-b border-[var(--ssms-border-subtle)] select-none">
                      {ri + 1}
                    </td>
                    {row.map((cell, ci) => {
                      const isNull = cell === null || cell === undefined;
                      const isNum = isNumericValue(cell);
                      return (
                        <td
                          key={ci}
                          onDoubleClick={() => copyText(formatCellText(cell), `Copied: ${formatCellText(cell).slice(0, 40)}`)}
                          title={formatCellText(cell)}
                          className={`px-2.5 py-1 border-r border-b border-[var(--ssms-border-subtle)] truncate tabular-nums ${
                            isNull
                              ? 'bg-[var(--ssms-null-bg)] text-[var(--ssms-null-text)] italic'
                              : isNum
                              ? 'text-right text-[var(--ssms-text)]'
                              : 'text-left text-[var(--ssms-text)]'
                          }`}
                        >
                          {formatCellText(cell)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const PlanNodeIcon: React.FC<{ icon: ExecutionPlanNode['icon'] }> = ({ icon }) => {
  switch (icon) {
    case 'seek':
      return <Search className="w-4 h-4 text-emerald-500" />;
    case 'scan':
      return <Table className="w-4 h-4 text-sky-500" />;
    case 'sort':
      return <SortAsc className="w-4 h-4 text-amber-500" />;
    case 'aggregate':
      return <Sigma className="w-4 h-4 text-violet-400" />;
    case 'join':
      return <GitBranch className="w-4 h-4 text-orange-400" />;
    case 'filter':
      return <Filter className="w-4 h-4 text-cyan-400" />;
    case 'temp':
      return <Layers className="w-4 h-4 text-rose-400" />;
    default:
      return <Database className="w-4 h-4 text-[var(--ssms-accent)]" />;
  }
};

const PlanNodeTree: React.FC<{
  node: ExecutionPlanNode;
  selectedId: number | null;
  onSelect: (n: ExecutionPlanNode) => void;
}> = ({ node, selectedId, onSelect }) => {
  const isSelected = selectedId === node.id;
  return (
    <div className="flex items-center gap-4">
      <button
        onClick={() => onSelect(node)}
        className={`flex flex-col items-center justify-center min-w-[138px] max-w-[170px] px-3 py-2.5 rounded border text-center transition-colors shrink-0 ${
          isSelected
            ? 'border-[var(--ssms-accent)] bg-[var(--ssms-accent-soft)]'
            : 'border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)] hover:border-[var(--ssms-accent)]/70'
        }`}
      >
        <div className="mb-1">
          <PlanNodeIcon icon={node.icon} />
        </div>
        <div className="text-[11.5px] font-semibold text-[var(--ssms-text)] leading-tight">
          {node.operator}
        </div>
        {node.objectName && (
          <div className="text-[10.5px] font-code text-[var(--ssms-text-muted)] truncate max-w-full mt-0.5">
            {node.objectName}
          </div>
        )}
        <div className="text-[10.5px] tabular-nums text-[var(--ssms-text-subtle)] mt-1">
          Cost: {node.costPercent}%
        </div>
      </button>

      {node.children.length > 0 && (
        <div className="flex items-center gap-3">
          <div className="flex items-center text-[var(--ssms-text-subtle)] font-code text-xs select-none">
            ←
          </div>
          <div className="flex flex-col gap-3">
            {node.children.map((child) => (
              <PlanNodeTree
                key={child.id}
                node={child}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const ResultsPane: React.FC<ResultsPaneProps> = ({
  result,
  activeTab,
  onTabChange,
  viewMode,
  onViewModeChange,
  onJumpToLine,
  onFixWithAi,
  onNotify,
  isExecuting,
}) => {
  const [selectedNode, setSelectedNode] = useState<ExecutionPlanNode | null>(null);
  const errorCount = result?.messages.filter((m) => m.severity === 'error').length ?? 0;

  return (
    <div className="flex flex-col h-full bg-[var(--ssms-surface)] border-t border-[var(--ssms-border)] min-h-0">
      {/* Results Tab Bar */}
      <div className="flex items-center justify-between px-2 h-8 bg-[var(--ssms-chrome)] border-b border-[var(--ssms-border)] shrink-0">
        <div className="flex items-center gap-0.5 h-full">
          <button
            onClick={() => onTabChange('results')}
            className={`inline-flex items-center gap-1.5 px-3 h-full text-[12px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'results'
                ? 'border-[var(--ssms-accent)] text-[var(--ssms-text)] font-medium bg-[var(--ssms-surface)]'
                : 'border-transparent text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]'
            }`}
          >
            <Table className="w-3.5 h-3.5" />
            <span>Results</span>
            {result && result.resultSets.length > 0 && (
              <span className="text-[11px] tabular-nums text-[var(--ssms-text-subtle)]">
                ({result.resultSets.length})
              </span>
            )}
          </button>

          <button
            onClick={() => onTabChange('messages')}
            className={`inline-flex items-center gap-1.5 px-3 h-full text-[12px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'messages'
                ? 'border-[var(--ssms-accent)] text-[var(--ssms-text)] font-medium bg-[var(--ssms-surface)]'
                : 'border-transparent text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            <span>Messages</span>
            {errorCount > 0 && (
              <span className="text-[11px] tabular-nums text-[var(--ssms-error)] font-medium">
                ({errorCount} err)
              </span>
            )}
          </button>

          <button
            onClick={() => onTabChange('plan')}
            className={`inline-flex items-center gap-1.5 px-3 h-full text-[12px] border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'plan'
                ? 'border-[var(--ssms-accent)] text-[var(--ssms-text)] font-medium bg-[var(--ssms-surface)]'
                : 'border-transparent text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Execution Plan</span>
            {result && result.plans.length > 0 && (
              <span className="text-[11px] tabular-nums text-[var(--ssms-text-subtle)]">
                ({result.plans.length})
              </span>
            )}
          </button>
        </div>

        {/* Grid vs Text Mode Switch */}
        {activeTab === 'results' && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => onViewModeChange('grid')}
              title="Results to Grid"
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11.5px] rounded-sm transition-colors whitespace-nowrap ${
                viewMode === 'grid'
                  ? 'bg-[var(--ssms-accent-soft)] text-[var(--ssms-accent)] font-medium'
                  : 'text-[var(--ssms-text-muted)] hover:bg-[var(--ssms-surface-hover)]'
              }`}
            >
              <Table className="w-3 h-3" />
              <span>Grid</span>
            </button>
            <button
              onClick={() => onViewModeChange('text')}
              title="Results to Text"
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11.5px] rounded-sm transition-colors whitespace-nowrap ${
                viewMode === 'text'
                  ? 'bg-[var(--ssms-accent-soft)] text-[var(--ssms-accent)] font-medium'
                  : 'text-[var(--ssms-text-muted)] hover:bg-[var(--ssms-surface-hover)]'
              }`}
            >
              <FileText className="w-3 h-3" />
              <span>Text</span>
            </button>
          </div>
        )}
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-auto min-h-0">
        {isExecuting ? (
          <div className="flex items-center justify-center h-full text-[13px] text-[var(--ssms-text-muted)] gap-2">
            <span className="w-4 h-4 border-2 border-[var(--ssms-accent)] border-t-transparent rounded-full animate-spin" />
            <span>Executing query...</span>
          </div>
        ) : !result ? (
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            <Terminal className="w-7 h-7 text-[var(--ssms-text-subtle)] mb-2" />
            <p className="text-[13px] text-[var(--ssms-text-muted)]">
              Ready to run T-SQL queries. Press <kbd className="px-1.5 py-0.5 text-[11px] font-code border border-[var(--ssms-border)] rounded-sm bg-[var(--ssms-surface-alt)]">F5</kbd> or click <span className="font-medium text-[var(--ssms-execute)]">Execute</span>.
            </p>
            <p className="text-[12px] text-[var(--ssms-text-subtle)] mt-1">
              Highlight any part of a script to run only the selected statement.
            </p>
          </div>
        ) : activeTab === 'results' ? (
          result.resultSets.length === 0 ? (
            <div className="p-4 font-code text-[12.5px] space-y-1.5 selectable">
              {result.messages.map((m) => (
                <div
                  key={m.id}
                  className={
                    m.severity === 'error'
                      ? 'text-[var(--ssms-error)]'
                      : m.severity === 'success'
                      ? 'text-[var(--ssms-success)]'
                      : m.severity === 'warning'
                      ? 'text-[var(--ssms-warning)]'
                      : 'text-[var(--ssms-text-muted)]'
                  }
                >
                  {m.text}
                </div>
              ))}
            </div>
          ) : viewMode === 'grid' ? (
            <div className="flex flex-col">
              {result.resultSets.map((rs, i) => (
                <SingleResultGrid key={rs.id} resultSet={rs} index={i} onNotify={onNotify} />
              ))}
            </div>
          ) : (
            <pre className="p-4 font-code text-[12px] leading-relaxed text-[var(--ssms-text)] whitespace-pre overflow-auto select-text">
              {result.resultSets.map((rs) => toAsciiTable(rs)).join('\n\n')}
            </pre>
          )
        ) : activeTab === 'messages' ? (
          <div className="p-3 font-code text-[12.5px] space-y-1.5 select-text">
            {result.messages.map((m: MessageEntry) => (
              <div
                key={m.id}
                className={`flex items-start gap-2 py-1 px-2 rounded-sm ${
                  m.severity === 'error'
                    ? 'bg-red-500/10 text-[var(--ssms-error)]'
                    : m.severity === 'warning'
                    ? 'bg-amber-500/10 text-[var(--ssms-warning)]'
                    : m.severity === 'print'
                    ? 'text-[var(--ssms-text)]'
                    : m.severity === 'success'
                    ? 'text-[var(--ssms-success)]'
                    : 'text-[var(--ssms-text-muted)]'
                }`}
              >
                <span className="mt-0.5 shrink-0">
                  {m.severity === 'error' ? (
                    <AlertCircle className="w-3.5 h-3.5" />
                  ) : m.severity === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Info className="w-3.5 h-3.5 opacity-70" />
                  )}
                </span>
                <div className="flex-1 whitespace-pre-wrap break-words">
                  {m.text}
                  {m.severity === 'error' && (
                    <span className="inline-flex items-center gap-3 ml-2">
                      {m.line && onJumpToLine && (
                        <button
                          onClick={() => onJumpToLine(m.line!)}
                          className="underline text-[11.5px] hover:opacity-80"
                        >
                          Go to line {m.line}
                        </button>
                      )}
                      {onFixWithAi && (
                        <button
                          onClick={() => onFixWithAi(m.text)}
                          className="px-2 py-0.5 text-[11px] font-sans font-medium rounded-sm bg-red-500/15 border border-red-500/35 hover:bg-red-500/25 transition-colors"
                        >
                          Fix with AI
                        </button>
                      )}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Execution Plan */
          <div className="p-4 h-full flex flex-col gap-4 select-text">
            {result.plans.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center text-[var(--ssms-text-muted)]">
                <GitBranch className="w-7 h-7 text-[var(--ssms-text-subtle)] mb-2" />
                <p className="text-[13px]">No execution plan captured for this run.</p>
                <p className="text-[12px] text-[var(--ssms-text-subtle)] mt-1">
                  Toggle <span className="font-medium text-[var(--ssms-text)]">Execution Plan</span> on the toolbar and re-run a SELECT query.
                </p>
              </div>
            ) : (
              <>
                {result.plans.map((plan, idx) => (
                  <div
                    key={idx}
                    className="border border-[var(--ssms-border)] rounded bg-[var(--ssms-surface)] p-4 overflow-x-auto"
                  >
                    <div className="flex items-center justify-between mb-3 pb-2 border-b border-[var(--ssms-border-subtle)] text-[12px]">
                      <span className="font-semibold text-[var(--ssms-text)]">{plan.title} — Query Cost: 100%</span>
                      <span className="text-[var(--ssms-text-subtle)]">Click any operator to inspect details</span>
                    </div>
                    {plan.nodes.map((root) => (
                      <PlanNodeTree
                        key={root.id}
                        node={root}
                        selectedId={selectedNode?.id ?? null}
                        onSelect={setSelectedNode}
                      />
                    ))}
                    <div className="mt-3 pt-2 border-t border-[var(--ssms-border-subtle)] font-code text-[11px] text-[var(--ssms-text-subtle)] space-y-0.5">
                      {plan.raw.map((r, ri) => (
                        <div key={ri}>{r}</div>
                      ))}
                    </div>
                  </div>
                ))}

                {selectedNode && (
                  <div className="border border-[var(--ssms-border)] rounded bg-[var(--ssms-surface-alt)] px-4 py-3 text-[12px]">
                    <div className="font-semibold text-[var(--ssms-text)] mb-1">
                      Operator Properties — {selectedNode.operator}
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-[11.5px]">
                      <div>
                        <span className="text-[var(--ssms-text-subtle)]">Estimated Cost</span>
                        <div className="font-code tabular-nums text-[var(--ssms-text)]">{selectedNode.costPercent}%</div>
                      </div>
                      <div>
                        <span className="text-[var(--ssms-text-subtle)]">Estimated Rows</span>
                        <div className="font-code tabular-nums text-[var(--ssms-text)]">{selectedNode.estimatedRows}</div>
                      </div>
                      <div className="col-span-2">
                        <span className="text-[var(--ssms-text-subtle)]">Plan Detail</span>
                        <div className="font-code text-[var(--ssms-text)] break-all">{selectedNode.detail}</div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

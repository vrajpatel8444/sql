import React, { useMemo, useState } from 'react';
import { Code2, KeyRound, Play, Plus, Trash2 } from 'lucide-react';

interface DesignerColumn {
  id: string;
  name: string;
  type: string;
  allowNull: boolean;
  isPrimaryKey: boolean;
  isIdentity: boolean;
  defaultValue: string;
}

const SQL_TYPES = [
  'INT',
  'BIGINT',
  'SMALLINT',
  'BIT',
  'NVARCHAR(50)',
  'NVARCHAR(100)',
  'NVARCHAR(255)',
  'NVARCHAR(MAX)',
  'VARCHAR(50)',
  'CHAR(10)',
  'DECIMAL(10,2)',
  'DECIMAL(12,2)',
  'MONEY',
  'FLOAT',
  'DATE',
  'DATETIME',
  'DATETIME2',
  'UNIQUEIDENTIFIER',
  'VARBINARY(MAX)',
];

interface TableDesignerProps {
  database: string;
  onExecuteSql: (sql: string) => void;
  onOpenScript: (sql: string, title: string) => void;
}

export const TableDesigner: React.FC<TableDesignerProps> = ({
  database,
  onExecuteSql,
  onOpenScript,
}) => {
  const [tableName, setTableName] = useState('NewTable');
  const [columns, setColumns] = useState<DesignerColumn[]>([
    { id: 'c1', name: 'ID', type: 'INT', allowNull: false, isPrimaryKey: true, isIdentity: true, defaultValue: '' },
    { id: 'c2', name: 'Name', type: 'NVARCHAR(100)', allowNull: false, isPrimaryKey: false, isIdentity: false, defaultValue: '' },
    { id: 'c3', name: 'CreatedAt', type: 'DATETIME', allowNull: false, isPrimaryKey: false, isIdentity: false, defaultValue: 'GETDATE()' },
  ]);

  const updateCol = (id: string, patch: Partial<DesignerColumn>) => {
    setColumns((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const addCol = () => {
    setColumns((prev) => [
      ...prev,
      {
        id: `c_${Date.now()}`,
        name: `Column${prev.length + 1}`,
        type: 'NVARCHAR(50)',
        allowNull: true,
        isPrimaryKey: false,
        isIdentity: false,
        defaultValue: '',
      },
    ]);
  };

  const removeCol = (id: string) => {
    setColumns((prev) => (prev.length > 1 ? prev.filter((c) => c.id !== id) : prev));
  };

  const generatedSql = useMemo(() => {
    const cleanName = tableName.trim().replace(/[^a-zA-Z0-9_]/g, '') || 'NewTable';
    const colLines = columns
      .filter((c) => c.name.trim())
      .map((c) => {
        const parts = [`    [${c.name.trim()}]`, c.type];
        if (c.isIdentity) parts.push('IDENTITY(1,1)');
        if (c.isPrimaryKey) parts.push('PRIMARY KEY');
        parts.push(c.allowNull && !c.isPrimaryKey ? 'NULL' : 'NOT NULL');
        if (c.defaultValue.trim()) parts.push(`DEFAULT ${c.defaultValue.trim()}`);
        return parts.join(' ');
      });

    return `USE [${database}];\nGO\n\nCREATE TABLE [dbo].[${cleanName}] (\n${colLines.join(',\n')}\n);`;
  }, [database, tableName, columns]);

  return (
    <div className="flex flex-col h-full bg-[var(--ssms-surface)] text-[var(--ssms-text)] overflow-auto p-5 gap-5 select-text">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--ssms-border)] pb-4">
        <div className="flex flex-col gap-1.5">
          <label className="text-[12px] text-[var(--ssms-text-muted)]">
            Table Name in <span className="font-code text-[var(--ssms-text)]">{database}.dbo</span>
          </label>
          <input
            type="text"
            value={tableName}
            onChange={(e) => setTableName(e.target.value)}
            className="h-8 px-3 w-64 font-code text-[13px] bg-[var(--ssms-surface-alt)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={addCol}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] border border-[var(--ssms-border)] rounded-sm hover:bg-[var(--ssms-surface-hover)] transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Column</span>
          </button>
          <button
            onClick={() => onOpenScript(generatedSql, `CREATE_${tableName || 'NewTable'}.sql`)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] border border-[var(--ssms-border)] rounded-sm hover:bg-[var(--ssms-surface-hover)] transition-colors whitespace-nowrap"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Open as Script</span>
          </button>
          <button
            onClick={() => onExecuteSql(generatedSql)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[12px] font-medium text-white bg-[var(--ssms-execute)] hover:bg-[var(--ssms-execute-hover)] rounded-sm transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Create Table</span>
          </button>
        </div>
      </div>

      {/* Columns Grid */}
      <div className="border border-[var(--ssms-border)] rounded-sm overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead className="bg-[var(--ssms-grid-header)] text-[var(--ssms-text-muted)]">
            <tr>
              <th className="w-10 px-2 py-2 border-b border-r border-[var(--ssms-border)] text-center">PK</th>
              <th className="px-3 py-2 border-b border-r border-[var(--ssms-border)] text-left font-medium">Column Name</th>
              <th className="px-3 py-2 border-b border-r border-[var(--ssms-border)] text-left font-medium w-44">Data Type</th>
              <th className="px-3 py-2 border-b border-r border-[var(--ssms-border)] text-center font-medium w-24">Allow Nulls</th>
              <th className="px-3 py-2 border-b border-r border-[var(--ssms-border)] text-center font-medium w-28">Identity (1,1)</th>
              <th className="px-3 py-2 border-b border-r border-[var(--ssms-border)] text-left font-medium w-40">Default Value</th>
              <th className="w-10 px-2 py-2 border-b border-[var(--ssms-border)]"></th>
            </tr>
          </thead>
          <tbody>
            {columns.map((col) => (
              <tr key={col.id} className="hover:bg-[var(--ssms-surface-hover)]">
                <td className="px-2 py-1.5 border-b border-r border-[var(--ssms-border-subtle)] text-center">
                  <button
                    onClick={() => updateCol(col.id, { isPrimaryKey: !col.isPrimaryKey, allowNull: col.isPrimaryKey })}
                    title="Toggle Primary Key"
                    className={`p-1 rounded-sm ${col.isPrimaryKey ? 'text-amber-400' : 'text-[var(--ssms-text-subtle)] opacity-40 hover:opacity-100'}`}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                  </button>
                </td>
                <td className="px-2 py-1.5 border-b border-r border-[var(--ssms-border-subtle)]">
                  <input
                    type="text"
                    value={col.name}
                    onChange={(e) => updateCol(col.id, { name: e.target.value })}
                    className="w-full h-7 px-2 font-code text-[12px] bg-transparent focus:bg-[var(--ssms-surface-alt)] border border-transparent focus:border-[var(--ssms-accent)] rounded-sm focus:outline-none"
                  />
                </td>
                <td className="px-2 py-1.5 border-b border-r border-[var(--ssms-border-subtle)]">
                  <select
                    value={col.type}
                    onChange={(e) => updateCol(col.id, { type: e.target.value })}
                    className="w-full h-7 px-1.5 font-code text-[12px] bg-[var(--ssms-surface-alt)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
                  >
                    {SQL_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-2 py-1.5 border-b border-r border-[var(--ssms-border-subtle)] text-center">
                  <input
                    type="checkbox"
                    checked={col.allowNull && !col.isPrimaryKey}
                    disabled={col.isPrimaryKey}
                    onChange={(e) => updateCol(col.id, { allowNull: e.target.checked })}
                    className="accent-[var(--ssms-accent)] cursor-pointer"
                  />
                </td>
                <td className="px-2 py-1.5 border-b border-r border-[var(--ssms-border-subtle)] text-center">
                  <input
                    type="checkbox"
                    checked={col.isIdentity}
                    onChange={(e) => updateCol(col.id, { isIdentity: e.target.checked })}
                    className="accent-[var(--ssms-accent)] cursor-pointer"
                  />
                </td>
                <td className="px-2 py-1.5 border-b border-r border-[var(--ssms-border-subtle)]">
                  <input
                    type="text"
                    value={col.defaultValue}
                    placeholder="e.g. 0 or GETDATE()"
                    onChange={(e) => updateCol(col.id, { defaultValue: e.target.value })}
                    className="w-full h-7 px-2 font-code text-[12px] bg-transparent focus:bg-[var(--ssms-surface-alt)] border border-transparent focus:border-[var(--ssms-accent)] rounded-sm focus:outline-none placeholder:text-[var(--ssms-text-subtle)]/60"
                  />
                </td>
                <td className="px-2 py-1.5 border-b border-[var(--ssms-border-subtle)] text-center">
                  <button
                    onClick={() => removeCol(col.id)}
                    title="Remove column"
                    className="p-1 text-[var(--ssms-text-subtle)] hover:text-[var(--ssms-error)] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Live Generated T-SQL Preview */}
      <div className="flex flex-col gap-1.5">
        <div className="text-[12px] font-medium text-[var(--ssms-text-muted)]">
          Generated T-SQL Script
        </div>
        <pre className="p-3.5 font-code text-[12.5px] leading-relaxed bg-[var(--ssms-surface-alt)] border border-[var(--ssms-border)] rounded-sm overflow-x-auto text-[var(--ssms-text)]">
          {generatedSql}
        </pre>
      </div>
    </div>
  );
};

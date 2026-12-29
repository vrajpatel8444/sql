export type ThemeMode = 'dark' | 'light';

export type ResultsViewMode = 'grid' | 'text';

export type ResultsBottomTab = 'results' | 'messages' | 'plan';

export interface ColumnMeta {
  cid: number;
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  isPrimaryKey: boolean;
  isAutoIncrement?: boolean;
  isForeignKey?: boolean;
  references?: string;
}

export interface IndexMeta {
  name: string;
  unique: boolean;
  columns: string[];
  origin: string;
}

export interface ForeignKeyMeta {
  id: number;
  fromColumn: string;
  refTable: string;
  refColumn: string;
}

export interface TableMeta {
  name: string;
  schema: string;
  rowCount: number;
  columns: ColumnMeta[];
  indexes: IndexMeta[];
  foreignKeys: ForeignKeyMeta[];
  triggers: string[];
  createSql: string;
}

export interface ViewMeta {
  name: string;
  schema: string;
  columns: ColumnMeta[];
  createSql: string;
}

export interface StoredProcMeta {
  name: string;
  schema: string;
  parameters: string[];
  body: string;
  createSql: string;
}

export interface DatabaseMeta {
  name: string;
  isSystem: boolean;
  tables: TableMeta[];
  views: ViewMeta[];
  procedures: StoredProcMeta[];
}

export type CellValue = string | number | Uint8Array | null;

export interface QueryResultSet {
  id: string;
  title?: string;
  statement: string;
  columns: string[];
  columnTypes?: string[];
  rows: CellValue[][];
  rowCount: number;
  executionMs: number;
}

export type MessageSeverity = 'info' | 'success' | 'warning' | 'error' | 'print';

export interface MessageEntry {
  id: string;
  severity: MessageSeverity;
  text: string;
  line?: number;
  code?: number;
  timestamp: string;
}

export interface ExecutionPlanNode {
  id: number;
  parentId: number;
  detail: string;
  operator: string;
  objectName?: string;
  costPercent: number;
  estimatedRows: number;
  icon: 'scan' | 'seek' | 'sort' | 'aggregate' | 'join' | 'filter' | 'result' | 'temp';
  children: ExecutionPlanNode[];
}

export interface ExecutionResult {
  resultSets: QueryResultSet[];
  messages: MessageEntry[];
  plans: { title: string; nodes: ExecutionPlanNode[]; raw: string[] }[];
  totalMs: number;
  totalRows: number;
  hasError: boolean;
  activeDatabase: string;
  schemaChanged: boolean;
  completedAt: string;
}

export interface EditorTab {
  id: string;
  title: string;
  kind: 'query' | 'designer' | 'data-edit';
  content: string;
  database: string;
  isDirty: boolean;
  cursorLine: number;
  cursorCol: number;
  targetTable?: string;
  lastResult?: ExecutionResult;
  parseStatus?: { ok: boolean; message: string };
}

export interface SavedScript {
  id: string;
  name: string;
  database: string;
  content: string;
  updatedAt: string;
}

export interface HistoryItem {
  id: string;
  sql: string;
  database: string;
  executedAt: string;
  durationMs: number;
  rowCount: number;
  success: boolean;
}

export interface QueryLibraryItem {
  id: string;
  category: string;
  title: string;
  difficulty: 'Beginner' | 'Intermediate' | 'Advanced';
  database: string;
  description: string;
  sql: string;
}

export interface ContextMenuAction {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  separator?: boolean;
  onClick: () => void;
}

export interface ContextMenuState {
  x: number;
  y: number;
  title?: string;
  actions: ContextMenuAction[];
}

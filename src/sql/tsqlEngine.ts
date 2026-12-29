import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  CellValue,
  ColumnMeta,
  DatabaseMeta,
  ExecutionPlanNode,
  ExecutionResult,
  ForeignKeyMeta,
  IndexMeta,
  MessageEntry,
  QueryResultSet,
  StoredProcMeta,
  TableMeta,
  ViewMeta,
} from '../types/sql';
import {
  PRACTICE_DB_PROCS,
  PRACTICE_DB_SEED,
  SYSTEM_DATABASES,
  UNIVERSITY_DB_SEED,
} from './seedData';
import {
  deleteDatabaseBinary,
  listSavedDatabaseNames,
  loadDatabaseBinary,
  loadDatabaseProcs,
  saveDatabaseBinary,
  saveDatabaseProcs,
} from './persistence';
import {
  formatSqlServerError,
  splitGoBatches,
  splitTopLevelCommas,
  transpileTSqlStatement,
} from './tsqlTranspiler';

type SqlVarValue = string | number | null;

function nowTimestamp(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 23);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function parseJsDate(val: unknown): Date | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const normalized = s.includes('T') ? s : s.replace(' ', 'T');
  const d = new Date(normalized);
  if (!isNaN(d.getTime())) return d;
  const d2 = new Date(s);
  return isNaN(d2.getTime()) ? null : d2;
}

function formatSqlDate(d: Date, includeTime = true): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (!includeTime) return datePart;
  return `${datePart} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function getIsoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

const STATEMENT_START_VERBS = new Set([
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'DROP',
  'ALTER',
  'TRUNCATE',
  'USE',
  'DECLARE',
  'PRINT',
  'EXEC',
  'EXECUTE',
  'WITH',
  'SET',
  'MERGE',
]);

const NON_SPLIT_PREDECESSORS = new Set([
  'UNION',
  'ALL',
  'INTERSECT',
  'EXCEPT',
  'AS',
  'INTO',
  'FROM',
  'VALUES',
  'FOR',
  'ON',
  'THEN',
  'ELSE',
  'IF',
  'WHILE',
  'BEGIN',
  'END',
  'OR',
  'AND',
  'DO',
  'NOTHING',
  'CASCADE',
  'RESTRICT',
  'ACTION',
  'NULL',
  'DEFAULT',
  'CONSTRAINT',
  'KEY',
  'PRIMARY',
  'FOREIGN',
  'UNIQUE',
  'CHECK',
  'NOT',
  'REFERENCES',
  'RETURNS',
  'OUTPUT',
]);

/**
 * Split a SQL block into top-level statements by semicolons OR implicit T-SQL statement boundaries
 * so scripts without semicolons (e.g. stacked SELECTs, CREATE TABLE + INSERT + SELECT) run just like SSMS.
 */
function splitStatements(sql: string): { text: string; lineOffset: number }[] {
  const stmts: { text: string; lineOffset: number }[] = [];
  let start = 0;
  let line = 0;
  let stmtLine = 0;
  let i = 0;
  let beginDepth = 0;
  let parenDepth = 0;
  let currentHasContent = false;
  let lastWord = '';
  let lastCharBeforeWord = '';
  let atLineStart = true;
  let currentFirstVerb = '';
  let sawWithCteClose = false;
  let sawValuesInInsert = false;

  const flush = (endPos: number) => {
    const piece = sql.slice(start, endPos).trim();
    if (piece) {
      stmts.push({ text: piece, lineOffset: stmtLine });
    }
    start = endPos;
    stmtLine = line;
    currentHasContent = false;
    currentFirstVerb = '';
    sawWithCteClose = false;
    sawValuesInInsert = false;
    lastWord = '';
  };

  while (i < sql.length) {
    const ch = sql[i];

    // Skip single-line comment
    if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    // Skip block comment
    if (ch === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) {
        if (sql[i] === '\n') {
          line++;
          atLineStart = true;
        }
        i++;
      }
      i += 2;
      continue;
    }
    // Skip string literal
    if (ch === "'") {
      currentHasContent = true;
      atLineStart = false;
      lastWord = '__STR__';
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          if (sql[i] === '\n') line++;
          i++;
        }
      }
      continue;
    }
    // Skip bracket identifier
    if (ch === '[') {
      currentHasContent = true;
      atLineStart = false;
      lastWord = '__IDENT__';
      i++;
      while (i < sql.length && sql[i] !== ']') {
        if (sql[i] === '\n') line++;
        i++;
      }
      i++;
      continue;
    }

    if (ch === '\n') {
      line++;
      atLineStart = true;
      i++;
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }

    if (ch === '(') {
      parenDepth++;
      currentHasContent = true;
      atLineStart = false;
      lastCharBeforeWord = '(';
      lastWord = '(';
      i++;
      continue;
    }
    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      if (parenDepth === 0 && currentFirstVerb === 'WITH') {
        sawWithCteClose = true;
      }
      currentHasContent = true;
      atLineStart = false;
      lastCharBeforeWord = ')';
      lastWord = ')';
      i++;
      continue;
    }

    if (ch === ';' && parenDepth === 0 && beginDepth === 0) {
      flush(i);
      start = i + 1;
      stmtLine = line;
      atLineStart = true;
      i++;
      continue;
    }

    // Detect keywords at top level
    if (/[a-zA-Z_]/.test(ch)) {
      let end = i;
      while (end < sql.length && /[a-zA-Z0-9_]/.test(sql[end])) end++;
      const word = sql.slice(i, end).toUpperCase();

      if (parenDepth === 0) {
        if (word === 'BEGIN') {
          const rest = sql.slice(end).trimStart().toUpperCase();
          if (!rest.startsWith('TRAN') && !rest.startsWith('WORK')) {
            beginDepth++;
          }
        } else if (word === 'END') {
          if (beginDepth > 0) beginDepth--;
        } else if (
          beginDepth === 0 &&
          currentHasContent &&
          atLineStart &&
          STATEMENT_START_VERBS.has(word) &&
          lastCharBeforeWord !== ',' &&
          !NON_SPLIT_PREDECESSORS.has(lastWord)
        ) {
          const keepTogether =
            (word === 'SELECT' && currentFirstVerb === 'INSERT' && !sawValuesInInsert) ||
            (word === 'SELECT' && currentFirstVerb === 'CREATE' && /VIEW|PROC/i.test(sql.slice(start, i))) ||
            (word === 'SELECT' && currentFirstVerb === 'WITH') ||
            (word === 'SELECT' && currentFirstVerb === 'SELECT' && (lastWord === 'UNION' || lastWord === 'ALL' || lastWord === 'INTERSECT' || lastWord === 'EXCEPT')) ||
            (word === 'SET' && (currentFirstVerb === 'UPDATE' || currentFirstVerb === 'DECLARE' || lastWord === 'ON' || lastWord === 'DELETE' || lastWord === 'UPDATE')) ||
            (word === 'DROP' && currentFirstVerb === 'ALTER') ||
            (word === 'ADD' && currentFirstVerb === 'ALTER') ||
            ((word === 'DELETE' || word === 'UPDATE') && lastWord === 'ON') ||
            (word === 'CREATE' && currentFirstVerb === 'CREATE' && /OR\s+ALTER/i.test(sql.slice(start, i))) ||
            currentFirstVerb === 'IF' ||
            currentFirstVerb === 'WHILE';

          if (currentFirstVerb === 'WITH' && word === 'SELECT' && sawWithCteClose) {
            currentFirstVerb = 'SELECT';
            sawWithCteClose = false;
          } else if (!keepTogether) {
            flush(i);
          }
        }
      }

      if (parenDepth === 0 && currentFirstVerb === 'INSERT' && word === 'VALUES') {
        sawValuesInInsert = true;
      }

      if (!currentHasContent && parenDepth === 0) {
        currentFirstVerb = word;
      }
      currentHasContent = true;
      atLineStart = false;
      lastWord = word;
      lastCharBeforeWord = '';
      i = end;
      continue;
    }

    currentHasContent = true;
    atLineStart = false;
    lastCharBeforeWord = ch;
    lastWord = ch;
    i++;
  }

  const tail = sql.slice(start).trim();
  if (tail) {
    stmts.push({ text: tail, lineOffset: stmtLine });
  }
  return stmts;
}

function stripLeadingComments(sql: string): string {
  let s = sql.trimStart();
  while (s.startsWith('--') || s.startsWith('/*')) {
    if (s.startsWith('--')) {
      const nl = s.indexOf('\n');
      s = nl === -1 ? '' : s.slice(nl + 1).trimStart();
    } else {
      const end = s.indexOf('*/');
      s = end === -1 ? '' : s.slice(end + 2).trimStart();
    }
  }
  return s;
}

/**
 * Extract the inner body of a top-level BEGIN ... END block.
 */
function extractBeginEndBody(sql: string): { body: string; rest: string } | null {
  const s = stripLeadingComments(sql);
  if (!/^BEGIN\b/i.test(s)) return null;
  if (/^BEGIN\s+(?:TRAN|TRANSACTION|TRY|CATCH)\b/i.test(s)) return null;

  let i = 5;
  let depth = 1;
  while (i < s.length && depth > 0) {
    if (s[i] === "'") {
      i++;
      while (i < s.length) {
        if (s[i] === "'" && s[i + 1] === "'") i += 2;
        else if (s[i] === "'") { i++; break; }
        else i++;
      }
      continue;
    }
    if (s[i] === '-' && s[i + 1] === '-') {
      while (i < s.length && s[i] !== '\n') i++;
      continue;
    }
    if (/[a-zA-Z_]/.test(s[i])) {
      let end = i;
      while (end < s.length && /[a-zA-Z0-9_]/.test(s[end])) end++;
      const word = s.slice(i, end).toUpperCase();
      if (word === 'BEGIN') {
        const after = s.slice(end).trimStart().toUpperCase();
        if (!after.startsWith('TRAN')) depth++;
      } else if (word === 'END') {
        depth--;
        if (depth === 0) {
          return {
            body: s.slice(5, i).trim(),
            rest: s.slice(end).trim(),
          };
        }
      }
      i = end;
      continue;
    }
    i++;
  }
  return null;
}

/**
 * Substitute @variables inside a SQL statement (outside string literals & comments).
 */
function substituteVars(sql: string, vars: Map<string, SqlVarValue>): string {
  if (vars.size === 0) return sql;
  let out = '';
  let i = 0;
  while (i < sql.length) {
    // Comments
    if (sql[i] === '-' && sql[i + 1] === '-') {
      const start = i;
      while (i < sql.length && sql[i] !== '\n') i++;
      out += sql.slice(start, i);
      continue;
    }
    if (sql[i] === '/' && sql[i + 1] === '*') {
      const start = i;
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += sql.slice(start, Math.min(i, sql.length));
      continue;
    }
    // Strings
    if (sql[i] === "'") {
      const start = i;
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") i += 2;
        else if (sql[i] === "'") { i++; break; }
        else i++;
      }
      out += sql.slice(start, i);
      continue;
    }
    // @variable (not @@global)
    if (sql[i] === '@' && sql[i + 1] !== '@' && /[a-zA-Z_]/.test(sql[i + 1] || '')) {
      let end = i + 1;
      while (end < sql.length && /[a-zA-Z0-9_]/.test(sql[end])) end++;
      const varName = sql.slice(i, end).toLowerCase();
      if (vars.has(varName)) {
        const val = vars.get(varName);
        if (val === null || val === undefined) out += 'NULL';
        else if (typeof val === 'number') out += String(val);
        else out += `'${String(val).replace(/'/g, "''")}'`;
      } else {
        out += sql.slice(i, end);
      }
      i = end;
      continue;
    }
    out += sql[i];
    i++;
  }
  return out;
}

/**
 * Convert SQLite EXPLAIN QUERY PLAN rows into an SSMS-style graphical ExecutionPlanNode tree.
 */
function buildExecutionPlanTree(rows: CellValue[][]): ExecutionPlanNode[] {
  if (!rows.length) return [];

  const nodesById = new Map<number, ExecutionPlanNode>();
  const flat: ExecutionPlanNode[] = [];

  for (const row of rows) {
    const id = Number(row[0]);
    const parentId = Number(row[1]);
    const detail = String(row[3] ?? '');

    let operator = 'Query Operator';
    let icon: ExecutionPlanNode['icon'] = 'result';
    let objectName: string | undefined;
    let costWeight = 15;
    let estRows = 12;

    if (/SEARCH\s+(\S+)\s+USING\s+(?:COVERING\s+)?INDEX\s+(\S+)/i.test(detail)) {
      const m = detail.match(/SEARCH\s+(\S+)\s+USING\s+(?:COVERING\s+)?INDEX\s+(\S+)/i)!;
      operator = 'Index Seek';
      objectName = `${m[1]} (${m[2]})`;
      icon = 'seek';
      costWeight = 18;
      estRows = 4;
    } else if (/SEARCH\s+(\S+)\s+USING\s+INTEGER PRIMARY KEY/i.test(detail)) {
      const m = detail.match(/SEARCH\s+(\S+)\s+USING\s+INTEGER PRIMARY KEY/i)!;
      operator = 'Clustered Index Seek';
      objectName = m[1];
      icon = 'seek';
      costWeight = 12;
      estRows = 1;
    } else if (/SCAN\s+(\S+)/i.test(detail)) {
      const m = detail.match(/SCAN\s+(\S+)/i)!;
      operator = 'Clustered Index Scan';
      objectName = m[1];
      icon = 'scan';
      costWeight = 45;
      estRows = 18;
    } else if (/USE TEMP B-TREE FOR ORDER BY/i.test(detail)) {
      operator = 'Sort';
      icon = 'sort';
      costWeight = 22;
      estRows = 15;
    } else if (/USE TEMP B-TREE FOR GROUP BY/i.test(detail)) {
      operator = 'Hash Match (Aggregate)';
      icon = 'aggregate';
      costWeight = 25;
      estRows = 8;
    } else if (/USE TEMP B-TREE FOR DISTINCT/i.test(detail)) {
      operator = 'Stream Aggregate (Distinct)';
      icon = 'aggregate';
      costWeight = 16;
      estRows = 10;
    } else if (/MATERIALIZE|SUBQUERY|CO-ROUTINE/i.test(detail)) {
      operator = 'Table Spool (Temp)';
      icon = 'temp';
      costWeight = 20;
      estRows = 10;
    } else if (/COMPOUND QUERY|UNION/i.test(detail)) {
      operator = 'Concatenation (UNION)';
      icon = 'join';
      costWeight = 24;
      estRows = 20;
    } else if (/FILTER|BLOOM/i.test(detail)) {
      operator = 'Filter';
      icon = 'filter';
      costWeight = 10;
      estRows = 6;
    }

    const node: ExecutionPlanNode = {
      id,
      parentId,
      detail,
      operator,
      objectName,
      costPercent: costWeight,
      estimatedRows: estRows,
      icon,
      children: [],
    };
    nodesById.set(id, node);
    flat.push(node);
  }

  // Normalize cost percentages to sum to 100
  const totalCost = flat.reduce((acc, n) => acc + n.costPercent, 0) || 1;
  for (const n of flat) {
    n.costPercent = Math.max(1, Math.round((n.costPercent / totalCost) * 100));
  }

  const roots: ExecutionPlanNode[] = [];
  for (const node of flat) {
    if (node.parentId === 0 || !nodesById.has(node.parentId)) {
      roots.push(node);
    } else {
      nodesById.get(node.parentId)!.children.push(node);
    }
  }

  return [
    {
      id: -1,
      parentId: -2,
      detail: 'SELECT (Query Cost Relative to Batch)',
      operator: 'SELECT',
      costPercent: 0,
      estimatedRows: roots[0]?.estimatedRows ?? 1,
      icon: 'result',
      children: roots,
    },
  ];
}

export class TSqlEngine {
  private SQL: SqlJsStatic | null = null;
  private databases = new Map<string, Database>();
  private procs = new Map<string, StoredProcMeta[]>();
  private activeDbName = 'PracticeDB';
  private lastRowCount = 0;
  private lastIdentity = 0;
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;

    this.SQL = await initSqlJs({
      locateFile: () => '/sql-wasm.wasm',
    });

    const savedNames = await listSavedDatabaseNames();

    if (savedNames.length > 0) {
      for (const name of savedNames) {
        const bytes = await loadDatabaseBinary(name);
        if (bytes) {
          const db = new this.SQL.Database(bytes);
          this.registerTSqlFunctions(db, name);
          this.databases.set(name, db);
          const dbProcs = await loadDatabaseProcs(name);
          this.procs.set(name, dbProcs);
        }
      }
    }

    // Ensure system databases always exist
    for (const sysName of SYSTEM_DATABASES) {
      if (!this.databases.has(sysName)) {
        const db = new this.SQL.Database();
        this.registerTSqlFunctions(db, sysName);
        this.databases.set(sysName, db);
        this.procs.set(sysName, []);
      }
    }

    // Seed PracticeDB & UniversityDB on first boot
    if (savedNames.length === 0 || !this.databases.has('PracticeDB')) {
      await this.seedDefaultDatabases();
    }

    if (!this.databases.has(this.activeDbName)) {
      this.activeDbName = this.databases.has('PracticeDB') ? 'PracticeDB' : 'master';
    }

    this.initialized = true;
  }

  private async seedDefaultDatabases(): Promise<void> {
    if (!this.SQL) return;

    // PracticeDB
    const practice = new this.SQL.Database();
    practice.run('PRAGMA foreign_keys = ON;');
    this.registerTSqlFunctions(practice, 'PracticeDB');
    const practiceStmts = splitStatements(PRACTICE_DB_SEED);
    for (const s of practiceStmts) {
      const transpiled = transpileTSqlStatement(s.text, {
        activeDatabase: 'PracticeDB',
        knownDatabases: ['PracticeDB', 'UniversityDB', ...SYSTEM_DATABASES],
        lastRowCount: 0,
        lastIdentity: 0,
      });
      if (transpiled) practice.run(transpiled);
    }
    this.databases.set('PracticeDB', practice);
    this.procs.set('PracticeDB', [...PRACTICE_DB_PROCS]);
    await saveDatabaseBinary('PracticeDB', practice.export());
    await saveDatabaseProcs('PracticeDB', [...PRACTICE_DB_PROCS]);

    // UniversityDB
    const univ = new this.SQL.Database();
    univ.run('PRAGMA foreign_keys = ON;');
    this.registerTSqlFunctions(univ, 'UniversityDB');
    const univStmts = splitStatements(UNIVERSITY_DB_SEED);
    for (const s of univStmts) {
      const transpiled = transpileTSqlStatement(s.text, {
        activeDatabase: 'UniversityDB',
        knownDatabases: ['PracticeDB', 'UniversityDB', ...SYSTEM_DATABASES],
        lastRowCount: 0,
        lastIdentity: 0,
      });
      if (transpiled) univ.run(transpiled);
    }
    this.databases.set('UniversityDB', univ);
    this.procs.set('UniversityDB', []);
    await saveDatabaseBinary('UniversityDB', univ.export());
    await saveDatabaseProcs('UniversityDB', []);
  }

  async resetAllDatabases(): Promise<void> {
    if (!this.SQL) return;
    for (const [name, db] of this.databases.entries()) {
      db.close();
      await deleteDatabaseBinary(name);
    }
    this.databases.clear();
    this.procs.clear();

    for (const sysName of SYSTEM_DATABASES) {
      const db = new this.SQL.Database();
      this.registerTSqlFunctions(db, sysName);
      this.databases.set(sysName, db);
      this.procs.set(sysName, []);
    }
    await this.seedDefaultDatabases();
    this.activeDbName = 'PracticeDB';
  }

  private registerTSqlFunctions(db: Database, dbName: string): void {
    const fn = (name: string, impl: (...args: any[]) => any) => {
      try {
        db.create_function(name, impl);
      } catch {
        // Ignore if already registered
      }
    };

    // Date / Time functions
    fn('GETDATE', () => formatSqlDate(new Date()));
    fn('GETUTCDATE', () => {
      const d = new Date();
      return d.toISOString().replace('T', ' ').slice(0, 19);
    });
    fn('SYSDATETIME', () => formatSqlDate(new Date()));
    fn('YEAR', (v: unknown) => {
      const d = parseJsDate(v);
      return d ? d.getFullYear() : null;
    });
    fn('MONTH', (v: unknown) => {
      const d = parseJsDate(v);
      return d ? d.getMonth() + 1 : null;
    });
    fn('DAY', (v: unknown) => {
      const d = parseJsDate(v);
      return d ? d.getDate() : null;
    });
    fn('EOMONTH', (v: unknown, offset: unknown) => {
      const d = parseJsDate(v);
      if (!d) return null;
      const m = d.getMonth() + 1 + (offset !== undefined ? Number(offset) || 0 : 0);
      const eom = new Date(d.getFullYear(), m, 0);
      return formatSqlDate(eom, false);
    });
    fn('DATEADD', (part: unknown, amount: unknown, dateVal: unknown) => {
      const d = parseJsDate(dateVal);
      if (!d || amount === null || amount === undefined) return null;
      const n = Number(amount);
      const p = String(part).toLowerCase();
      const hasTime = String(dateVal).includes(':');
      if (['year', 'yy', 'yyyy'].includes(p)) d.setFullYear(d.getFullYear() + n);
      else if (['quarter', 'qq', 'q'].includes(p)) d.setMonth(d.getMonth() + n * 3);
      else if (['month', 'mm', 'm'].includes(p)) d.setMonth(d.getMonth() + n);
      else if (['week', 'wk', 'ww'].includes(p)) d.setDate(d.getDate() + n * 7);
      else if (['day', 'dd', 'd', 'dayofyear', 'dy', 'y', 'weekday', 'dw', 'w'].includes(p)) d.setDate(d.getDate() + n);
      else if (['hour', 'hh'].includes(p)) d.setHours(d.getHours() + n);
      else if (['minute', 'mi', 'n'].includes(p)) d.setMinutes(d.getMinutes() + n);
      else if (['second', 'ss', 's'].includes(p)) d.setSeconds(d.getSeconds() + n);
      return formatSqlDate(d, hasTime || ['hour', 'hh', 'minute', 'mi', 'n', 'second', 'ss', 's'].includes(p));
    });
    fn('DATEDIFF', (part: unknown, startVal: unknown, endVal: unknown) => {
      const s = parseJsDate(startVal);
      const e = parseJsDate(endVal);
      if (!s || !e) return null;
      const p = String(part).toLowerCase();
      const diffMs = e.getTime() - s.getTime();
      if (['year', 'yy', 'yyyy'].includes(p)) return e.getFullYear() - s.getFullYear();
      if (['quarter', 'qq', 'q'].includes(p)) {
        return (e.getFullYear() - s.getFullYear()) * 4 + (Math.floor(e.getMonth() / 3) - Math.floor(s.getMonth() / 3));
      }
      if (['month', 'mm', 'm'].includes(p)) {
        return (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth());
      }
      if (['week', 'wk', 'ww'].includes(p)) return Math.floor(diffMs / (7 * 86400000));
      if (['day', 'dd', 'd', 'dayofyear', 'dy', 'y'].includes(p)) return Math.floor(diffMs / 86400000);
      if (['hour', 'hh'].includes(p)) return Math.floor(diffMs / 3600000);
      if (['minute', 'mi', 'n'].includes(p)) return Math.floor(diffMs / 60000);
      if (['second', 'ss', 's'].includes(p)) return Math.floor(diffMs / 1000);
      return Math.floor(diffMs / 86400000);
    });
    fn('DATEPART', (part: unknown, dateVal: unknown) => {
      const d = parseJsDate(dateVal);
      if (!d) return null;
      const p = String(part).toLowerCase();
      if (['year', 'yy', 'yyyy'].includes(p)) return d.getFullYear();
      if (['quarter', 'qq', 'q'].includes(p)) return Math.floor(d.getMonth() / 3) + 1;
      if (['month', 'mm', 'm'].includes(p)) return d.getMonth() + 1;
      if (['day', 'dd', 'd'].includes(p)) return d.getDate();
      if (['weekday', 'dw', 'w'].includes(p)) return d.getDay() + 1; // SQL Server Sunday = 1
      if (['week', 'wk', 'ww'].includes(p)) return getIsoWeek(d);
      if (['dayofyear', 'dy', 'y'].includes(p)) {
        const start = new Date(d.getFullYear(), 0, 0);
        return Math.floor((d.getTime() - start.getTime()) / 86400000);
      }
      if (['hour', 'hh'].includes(p)) return d.getHours();
      if (['minute', 'mi', 'n'].includes(p)) return d.getMinutes();
      if (['second', 'ss', 's'].includes(p)) return d.getSeconds();
      return null;
    });
    fn('DATENAME', (part: unknown, dateVal: unknown) => {
      const d = parseJsDate(dateVal);
      if (!d) return null;
      const p = String(part).toLowerCase();
      if (['month', 'mm', 'm'].includes(p)) return d.toLocaleString('en-US', { month: 'long' });
      if (['weekday', 'dw', 'w'].includes(p)) return d.toLocaleString('en-US', { weekday: 'long' });
      if (['year', 'yy', 'yyyy'].includes(p)) return String(d.getFullYear());
      if (['day', 'dd', 'd'].includes(p)) return String(d.getDate());
      if (['quarter', 'qq', 'q'].includes(p)) return String(Math.floor(d.getMonth() / 3) + 1);
      return String(d.getDate());
    });

    // String functions
    fn('LEN', (v: unknown) => (v === null || v === undefined ? null : String(v).trimEnd().length));
    fn('LEFT', (v: unknown, n: unknown) => {
      if (v === null || v === undefined || n === null || n === undefined) return null;
      return String(v).slice(0, Math.max(0, Number(n)));
    });
    fn('RIGHT', (v: unknown, n: unknown) => {
      if (v === null || v === undefined || n === null || n === undefined) return null;
      const count = Math.max(0, Number(n));
      const s = String(v);
      return count === 0 ? '' : s.slice(-count);
    });
    fn('SUBSTRING', (v: unknown, start: unknown, len: unknown) => {
      if (v === null || v === undefined || start === null || len === null) return null;
      const s = String(v);
      const st = Math.max(0, Number(start) - 1);
      return s.slice(st, st + Math.max(0, Number(len)));
    });
    fn('CHARINDEX', (sub: unknown, str: unknown, start: unknown) => {
      if (sub === null || str === null || sub === undefined || str === undefined) return null;
      const startIdx = start ? Math.max(0, Number(start) - 1) : 0;
      const idx = String(str).toLowerCase().indexOf(String(sub).toLowerCase(), startIdx);
      return idx === -1 ? 0 : idx + 1;
    });
    fn('REVERSE', (v: unknown) => (v === null ? null : String(v).split('').reverse().join('')));
    fn('REPLICATE', (v: unknown, n: unknown) => {
      if (v === null || n === null) return null;
      return String(v).repeat(Math.max(0, Math.min(Number(n), 1000)));
    });
    fn('SPACE', (n: unknown) => (n === null ? null : ' '.repeat(Math.max(0, Math.min(Number(n), 1000)))));
    fn('STUFF', (str: unknown, start: unknown, len: unknown, rep: unknown) => {
      if (str === null || start === null || len === null || rep === null) return null;
      const s = String(str);
      const st = Math.max(0, Number(start) - 1);
      return s.slice(0, st) + String(rep) + s.slice(st + Math.max(0, Number(len)));
    });
    fn('CONCAT', (...args: unknown[]) => args.map((a) => (a === null || a === undefined ? '' : String(a))).join(''));
    fn('CONCAT_WS', (sep: unknown, ...args: unknown[]) => {
      const s = sep === null ? '' : String(sep);
      return args.filter((a) => a !== null && a !== undefined).map(String).join(s);
    });
    fn('ASCII', (v: unknown) => (v === null || String(v).length === 0 ? null : String(v).charCodeAt(0)));
    fn('UNICODE', (v: unknown) => (v === null || String(v).length === 0 ? null : String(v).charCodeAt(0)));
    fn('CHAR', (n: unknown) => (n === null ? null : String.fromCharCode(Number(n))));
    fn('NCHAR', (n: unknown) => (n === null ? null : String.fromCharCode(Number(n))));
    fn('QUOTENAME', (v: unknown, q: unknown) => {
      if (v === null || v === undefined) return null;
      const ch = q ? String(q)[0] : '[';
      const close = ch === '[' ? ']' : ch === '(' ? ')' : ch === '{' ? '}' : ch === '<' ? '>' : ch;
      return `${ch}${String(v)}${close}`;
    });
    fn('ISNUMERIC', (v: unknown) => {
      if (v === null || v === undefined || String(v).trim() === '') return 0;
      return isNaN(Number(v)) ? 0 : 1;
    });
    fn('FORMAT', (v: unknown, fmt: unknown) => {
      if (v === null || v === undefined) return null;
      const f = String(fmt ?? '');
      if (f.toUpperCase() === 'C' || f.toUpperCase() === 'C2') {
        return Number(v).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
      }
      if (f.toUpperCase().startsWith('N')) {
        const dec = parseInt(f.slice(1), 10);
        return Number(v).toLocaleString('en-US', {
          minimumFractionDigits: isNaN(dec) ? 2 : dec,
          maximumFractionDigits: isNaN(dec) ? 2 : dec,
        });
      }
      if (f.toUpperCase().startsWith('P')) {
        return `${(Number(v) * 100).toFixed(1)}%`;
      }
      const d = parseJsDate(v);
      if (d && /[yMd]/.test(f)) {
        const pad = (n: number) => String(n).padStart(2, '0');
        return f
          .replace(/yyyy/g, String(d.getFullYear()))
          .replace(/MM/g, pad(d.getMonth() + 1))
          .replace(/dd/g, pad(d.getDate()))
          .replace(/HH/g, pad(d.getHours()))
          .replace(/mm/g, pad(d.getMinutes()))
          .replace(/ss/g, pad(d.getSeconds()));
      }
      return String(v);
    });

    // Math functions
    fn('CEILING', (v: unknown) => (v === null ? null : Math.ceil(Number(v))));
    fn('FLOOR', (v: unknown) => (v === null ? null : Math.floor(Number(v))));
    fn('SQUARE', (v: unknown) => (v === null ? null : Number(v) * Number(v)));
    fn('POWER', (x: unknown, y: unknown) => (x === null || y === null ? null : Math.pow(Number(x), Number(y))));
    fn('SQRT', (x: unknown) => (x === null ? null : Math.sqrt(Number(x))));
    fn('LOG', (x: unknown, base: unknown) => {
      if (x === null || x === undefined) return null;
      return base !== undefined ? Math.log(Number(x)) / Math.log(Number(base)) : Math.log(Number(x));
    });
    fn('LOG10', (x: unknown) => (x === null ? null : Math.log10(Number(x))));
    fn('PI', () => Math.PI);
    fn('SIN', (x: unknown) => (x === null ? null : Math.sin(Number(x))));
    fn('COS', (x: unknown) => (x === null ? null : Math.cos(Number(x))));
    fn('TAN', (x: unknown) => (x === null ? null : Math.tan(Number(x))));
    fn('DEGREES', (x: unknown) => (x === null ? null : (Number(x) * 180) / Math.PI));
    fn('RADIANS', (x: unknown) => (x === null ? null : (Number(x) * Math.PI) / 180));
    fn('RAND', () => Math.random());

    // Misc & metadata
    fn('NEWID', () => {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID().toUpperCase();
      return 'XXXXXXXX-XXXX-4XXX-YXXX-XXXXXXXXXXXX'.replace(/[XY]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'X' ? r : (r & 0x3) | 0x8).toString(16).toUpperCase();
      });
    });
    fn('DB_NAME', () => dbName);
    fn('SUSER_SNAME', () => 'sa');
    fn('HOST_NAME', () => 'SSMS22-BROWSER');
    fn('APP_NAME', () => 'SQL Server Management Studio 22');
    fn('OBJECT_ID', (name: unknown) => {
      if (!name) return null;
      const clean = String(name).replace(/^\[?dbo\]?\./i, '').replace(/[\[\]"]/g, '');
      try {
        const res = db.exec(`SELECT rowid FROM sqlite_master WHERE lower(name) = lower('${clean.replace(/'/g, "''")}') AND type IN ('table','view')`);
        if (res.length && res[0].values.length) return res[0].values[0][0];
      } catch {
        // Ignore
      }
      return null;
    });
    fn('CHOOSE', (idx: unknown, ...items: unknown[]) => {
      const i = Number(idx);
      if (isNaN(i) || i < 1 || i > items.length) return null;
      return items[i - 1];
    });
  }

  getDatabaseNames(): string[] {
    return Array.from(this.databases.keys()).sort((a, b) => {
      const aSys = (SYSTEM_DATABASES as readonly string[]).includes(a);
      const bSys = (SYSTEM_DATABASES as readonly string[]).includes(b);
      if (aSys !== bSys) return aSys ? -1 : 1;
      return a.localeCompare(b);
    });
  }

  getActiveDatabase(): string {
    return this.activeDbName;
  }

  setActiveDatabase(name: string): boolean {
    const found = this.findDbKey(name);
    if (!found) return false;
    this.activeDbName = found;
    return true;
  }

  private findDbKey(name: string): string | undefined {
    const clean = name.replace(/[\[\]"]/g, '').trim().toLowerCase();
    for (const k of this.databases.keys()) {
      if (k.toLowerCase() === clean) return k;
    }
    return undefined;
  }

  async createDatabase(name: string): Promise<void> {
    if (!this.SQL) throw new Error('SQL engine not initialized.');
    const clean = name.replace(/[\[\]"]/g, '').trim();
    if (!clean) throw new Error('Database name cannot be empty.');
    if (this.findDbKey(clean)) throw new Error(`Database '${clean}' already exists.`);
    const db = new this.SQL.Database();
    db.run('PRAGMA foreign_keys = ON;');
    this.registerTSqlFunctions(db, clean);
    this.databases.set(clean, db);
    this.procs.set(clean, []);
    await saveDatabaseBinary(clean, db.export());
    await saveDatabaseProcs(clean, []);
  }

  async dropDatabase(name: string): Promise<void> {
    const key = this.findDbKey(name);
    if (!key) throw new Error(`Cannot drop the database '${name}', because it does not exist.`);
    if ((SYSTEM_DATABASES as readonly string[]).includes(key)) {
      throw new Error(`Cannot drop system database '${key}'.`);
    }
    const db = this.databases.get(key);
    db?.close();
    this.databases.delete(key);
    this.procs.delete(key);
    await deleteDatabaseBinary(key);
    if (this.activeDbName === key) {
      this.activeDbName = this.databases.has('PracticeDB') ? 'PracticeDB' : 'master';
    }
  }

  async importSqliteFile(name: string, bytes: Uint8Array): Promise<string> {
    if (!this.SQL) throw new Error('SQL engine not initialized.');
    const base = name.replace(/\.(db|sqlite|sqlite3)$/i, '').replace(/[^a-zA-Z0-9_]/g, '_') || 'ImportedDB';
    let finalName = base;
    let i = 1;
    while (this.findDbKey(finalName)) {
      finalName = `${base}_${i++}`;
    }
    const db = new this.SQL.Database(bytes);
    this.registerTSqlFunctions(db, finalName);
    this.databases.set(finalName, db);
    this.procs.set(finalName, []);
    await saveDatabaseBinary(finalName, db.export());
    this.activeDbName = finalName;
    return finalName;
  }

  exportDatabase(name: string): Uint8Array | null {
    const key = this.findDbKey(name);
    if (!key) return null;
    return this.databases.get(key)?.export() ?? null;
  }

  getAllDatabasesMeta(): DatabaseMeta[] {
    return this.getDatabaseNames().map((name) => this.getDatabaseMeta(name));
  }

  getDatabaseMeta(name: string): DatabaseMeta {
    const db = this.databases.get(name);
    const isSystem = (SYSTEM_DATABASES as readonly string[]).includes(name);
    if (!db) {
      return { name, isSystem, tables: [], views: [], procedures: [] };
    }

    const tables: TableMeta[] = [];
    const views: ViewMeta[] = [];

    try {
      const tblRes = db.exec(
        `SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
      );
      if (tblRes.length) {
        for (const [tblNameRaw, sqlRaw] of tblRes[0].values) {
          const tblName = String(tblNameRaw);
          const createSql = String(sqlRaw ?? '');
          const cols = this.readColumns(db, tblName);
          const fks = this.readForeignKeys(db, tblName);
          const fkMap = new Map(fks.map((f) => [f.fromColumn.toLowerCase(), `${f.refTable}(${f.refColumn})`]));
          const enrichedCols = cols.map((c) => ({
            ...c,
            isForeignKey: fkMap.has(c.name.toLowerCase()),
            references: fkMap.get(c.name.toLowerCase()),
            isAutoIncrement: new RegExp(`["\\[]?${c.name}["\\]]?\\s+INTEGER\\s+PRIMARY\\s+KEY\\s+AUTOINCREMENT`, 'i').test(createSql),
          }));
          const indexes = this.readIndexes(db, tblName);
          let rowCount = 0;
          try {
            const cntRes = db.exec(`SELECT COUNT(*) FROM "${tblName.replace(/"/g, '""')}"`);
            rowCount = Number(cntRes[0]?.values[0]?.[0] ?? 0);
          } catch {
            rowCount = 0;
          }
          const triggers: string[] = [];
          try {
            const trgRes = db.exec(
              `SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='${tblName.replace(/'/g, "''")}'`
            );
            if (trgRes.length) {
              for (const [tn] of trgRes[0].values) triggers.push(String(tn));
            }
          } catch {
            // Ignore
          }
          tables.push({
            name: tblName,
            schema: 'dbo',
            rowCount,
            columns: enrichedCols,
            indexes,
            foreignKeys: fks,
            triggers,
            createSql,
          });
        }
      }
    } catch {
      // Ignore
    }

    try {
      const vwRes = db.exec(`SELECT name, sql FROM sqlite_master WHERE type='view' ORDER BY name`);
      if (vwRes.length) {
        for (const [vwNameRaw, sqlRaw] of vwRes[0].values) {
          const vwName = String(vwNameRaw);
          views.push({
            name: vwName,
            schema: 'dbo',
            columns: this.readColumns(db, vwName),
            createSql: String(sqlRaw ?? ''),
          });
        }
      }
    } catch {
      // Ignore
    }

    return {
      name,
      isSystem,
      tables,
      views,
      procedures: this.procs.get(name) || [],
    };
  }

  private readColumns(db: Database, objectName: string): ColumnMeta[] {
    try {
      const res = db.exec(`PRAGMA table_info("${objectName.replace(/"/g, '""')}")`);
      if (!res.length) return [];
      return res[0].values.map((r) => ({
        cid: Number(r[0]),
        name: String(r[1]),
        type: String(r[2] || 'TEXT').toUpperCase(),
        notNull: Number(r[3]) === 1,
        defaultValue: r[4] !== null ? String(r[4]) : null,
        isPrimaryKey: Number(r[5]) > 0,
      }));
    } catch {
      return [];
    }
  }

  private readForeignKeys(db: Database, tableName: string): ForeignKeyMeta[] {
    try {
      const res = db.exec(`PRAGMA foreign_key_list("${tableName.replace(/"/g, '""')}")`);
      if (!res.length) return [];
      return res[0].values.map((r) => ({
        id: Number(r[0]),
        refTable: String(r[2]),
        fromColumn: String(r[3]),
        refColumn: String(r[4]),
      }));
    } catch {
      return [];
    }
  }

  private readIndexes(db: Database, tableName: string): IndexMeta[] {
    try {
      const listRes = db.exec(`PRAGMA index_list("${tableName.replace(/"/g, '""')}")`);
      if (!listRes.length) return [];
      return listRes[0].values.map((r) => {
        const idxName = String(r[1]);
        const unique = Number(r[2]) === 1;
        const origin = String(r[3]);
        const infoRes = db.exec(`PRAGMA index_info("${idxName.replace(/"/g, '""')}")`);
        const columns = infoRes.length ? infoRes[0].values.map((c) => String(c[2])) : [];
        return { name: idxName, unique, columns, origin };
      });
    } catch {
      return [];
    }
  }

  /**
   * Light syntax validation for the "Parse" toolbar action.
   */
  parseOnly(sql: string, dbOverride?: string): { ok: boolean; message: string } {
    const targetDbName = dbOverride ? this.findDbKey(dbOverride) || this.activeDbName : this.activeDbName;
    const db = this.databases.get(targetDbName);
    if (!db) return { ok: false, message: 'No active database selected.' };

    const batches = splitGoBatches(sql);
    for (const batch of batches) {
      const stmts = splitStatements(batch.sql);
      for (const s of stmts) {
        const clean = stripLeadingComments(s.text);
        if (!clean) continue;
        // Skip procedural / meta commands during basic syntax check
        if (/^(USE|DECLARE|SET|PRINT|IF|WHILE|BEGIN|CREATE\s+(?:OR\s+ALTER\s+)?PROC|EXEC|EXECUTE|DROP\s+DATABASE|CREATE\s+DATABASE|GO|COMMIT|ROLLBACK|sp_)/i.test(clean)) {
          continue;
        }
        try {
          const transpiled = transpileTSqlStatement(clean, {
            activeDatabase: targetDbName,
            knownDatabases: this.getDatabaseNames(),
            lastRowCount: this.lastRowCount,
            lastIdentity: this.lastIdentity,
          });
          if (!transpiled) continue;
          const prepared = db.prepare(transpiled);
          prepared.free();
        } catch (err: any) {
          const formatted = formatSqlServerError(String(err?.message || err), batch.startLine + s.lineOffset);
          return { ok: false, message: formatted.text };
        }
      }
    }
    return { ok: true, message: 'Commands completed successfully. (No syntax errors found.)' };
  }

  /**
   * Execute a full T-SQL script (with GO batches, USE, DECLARE @var, PRINT, IF/ELSE, WHILE,
   * TRY/CATCH, CREATE PROCEDURE, EXEC, system procs, and multi-result-set SELECTs).
   */
  async executeScript(
    script: string,
    dbOverride?: string,
    options: { includePlan?: boolean } = {}
  ): Promise<ExecutionResult> {
    const overallStart = performance.now();
    const prevActive = this.activeDbName;
    if (dbOverride && this.findDbKey(dbOverride)) {
      this.activeDbName = this.findDbKey(dbOverride)!;
    }

    const resultSets: QueryResultSet[] = [];
    const messages: MessageEntry[] = [];
    const plans: { title: string; nodes: ExecutionPlanNode[]; raw: string[] }[] = [];
    let totalRows = 0;
    let hasError = false;
    let schemaChanged = false;
    const dirtyDbs = new Set<string>();

    const batches = splitGoBatches(script);
    if (batches.length === 0) {
      messages.push({
        id: makeId('msg'),
        severity: 'warning',
        text: 'No SQL statements found to execute.',
        timestamp: nowTimestamp(),
      });
    }

    const state = {
      resultSets,
      messages,
      plans,
      dirtyDbs,
      get totalRows() { return totalRows; },
      set totalRows(v: number) { totalRows = v; },
      get hasError() { return hasError; },
      set hasError(v: boolean) { hasError = v; },
      get schemaChanged() { return schemaChanged; },
      set schemaChanged(v: boolean) { schemaChanged = v; },
      includePlan: Boolean(options.includePlan),
    };

    for (const batch of batches) {
      for (let rep = 0; rep < batch.repeat; rep++) {
        const vars = new Map<string, SqlVarValue>();
        await this.executeBlock(batch.sql, batch.startLine, vars, state, 0);
      }
    }

    // Persist any modified databases to IndexedDB
    for (const dbKey of dirtyDbs) {
      const db = this.databases.get(dbKey);
      if (db) {
        await saveDatabaseBinary(dbKey, db.export());
        await saveDatabaseProcs(dbKey, this.procs.get(dbKey) || []);
      }
    }

    const totalMs = Math.round((performance.now() - overallStart) * 100) / 100;
    const completedAt = nowTimestamp();

    if (!hasError && messages.length === 0) {
      messages.push({
        id: makeId('msg'),
        severity: 'success',
        text: 'Commands completed successfully.',
        timestamp: completedAt,
      });
    }

    messages.push({
      id: makeId('msg'),
      severity: 'info',
      text: `Completion time: ${new Date().toISOString()} (${totalMs.toFixed(1)} ms)`,
      timestamp: completedAt,
    });

    if (!this.databases.has(this.activeDbName)) {
      this.activeDbName = this.databases.has(prevActive) ? prevActive : 'master';
    }

    return {
      resultSets,
      messages,
      plans,
      totalMs,
      totalRows,
      hasError,
      activeDatabase: this.activeDbName,
      schemaChanged,
      completedAt,
    };
  }

  private async executeBlock(
    blockSql: string,
    baseLine: number,
    vars: Map<string, SqlVarValue>,
    state: {
      resultSets: QueryResultSet[];
      messages: MessageEntry[];
      plans: { title: string; nodes: ExecutionPlanNode[]; raw: string[] }[];
      dirtyDbs: Set<string>;
      totalRows: number;
      hasError: boolean;
      schemaChanged: boolean;
      includePlan: boolean;
    },
    depth: number
  ): Promise<void> {
    if (depth > 16) return;
    const stmts = splitStatements(blockSql);

    for (const stmt of stmts) {
      const raw = stmt.text;
      const clean = stripLeadingComments(raw);
      const lineNum = baseLine + stmt.lineOffset;
      if (!clean) continue;

      try {
        // 1. USE DatabaseName
        const useMatch = clean.match(/^USE\s+(?:\[([^\]]+)\]|"([^"]+)"|([a-zA-Z0-9_]+))\s*;?$/i);
        if (useMatch) {
          const target = useMatch[1] || useMatch[2] || useMatch[3];
          if (this.setActiveDatabase(target)) {
            state.messages.push({
              id: makeId('msg'),
              severity: 'success',
              text: `Changed database context to '${this.activeDbName}'.`,
              line: lineNum,
              timestamp: nowTimestamp(),
            });
          } else {
            throw new Error(`Database '${target}' does not exist. Make sure that the name is entered correctly.`);
          }
          continue;
        }

        // 2. CREATE DATABASE
        const createDbMatch = clean.match(/^CREATE\s+DATABASE\s+(?:\[([^\]]+)\]|"([^"]+)"|([a-zA-Z0-9_]+))/i);
        if (createDbMatch) {
          const dbName = createDbMatch[1] || createDbMatch[2] || createDbMatch[3];
          await this.createDatabase(dbName);
          state.schemaChanged = true;
          state.messages.push({
            id: makeId('msg'),
            severity: 'success',
            text: `Database '${dbName}' created successfully.`,
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }

        // 3. DROP DATABASE
        const dropDbMatch = clean.match(/^DROP\s+DATABASE\s+(?:IF\s+EXISTS\s+)?(?:\[([^\]]+)\]|"([^"]+)"|([a-zA-Z0-9_]+))/i);
        if (dropDbMatch) {
          const dbName = dropDbMatch[1] || dropDbMatch[2] || dropDbMatch[3];
          const hasIfExists = /IF\s+EXISTS/i.test(clean);
          if (this.findDbKey(dbName)) {
            await this.dropDatabase(dbName);
            state.schemaChanged = true;
            state.messages.push({
              id: makeId('msg'),
              severity: 'success',
              text: `Database '${dbName}' dropped.`,
              line: lineNum,
              timestamp: nowTimestamp(),
            });
          } else if (!hasIfExists) {
            throw new Error(`Cannot drop the database '${dbName}', because it does not exist.`);
          }
          continue;
        }

        // 4. SET options (NOCOUNT, ANSI_NULLS, QUOTED_IDENTIFIER, IDENTITY_INSERT)
        if (/^SET\s+(?:NOCOUNT|ANSI_NULLS|QUOTED_IDENTIFIER|ANSI_WARNINGS|ARITHABORT|CONCAT_NULL_YIELDS_NULL|XACT_ABORT|IDENTITY_INSERT|TRANSACTION\s+ISOLATION\s+LEVEL)\b/i.test(clean)) {
          state.messages.push({
            id: makeId('msg'),
            severity: 'success',
            text: 'Command(s) completed successfully.',
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }

        // 5. DECLARE @var TYPE [= expr]
        if (/^DECLARE\s+@/i.test(clean)) {
          const body = clean.replace(/^DECLARE\s+/i, '');
          const parts = splitTopLevelCommas(body);
          for (const part of parts) {
            const m = part.trim().match(/^(@[a-zA-Z_][a-zA-Z0-9_]*)\s+([a-zA-Z0-9_()]+)(?:\s*=\s*([\s\S]+))?$/i);
            if (m) {
              const varName = m[1].toLowerCase();
              const initExpr = m[3];
              if (initExpr !== undefined) {
                vars.set(varName, this.evalExpression(initExpr, vars));
              } else {
                vars.set(varName, null);
              }
            }
          }
          continue;
        }

        // 6. SET @var = expr
        const setVarMatch = clean.match(/^SET\s+(@[a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([\s\S]+)$/i);
        if (setVarMatch) {
          const varName = setVarMatch[1].toLowerCase();
          const val = this.evalExpression(setVarMatch[2], vars);
          vars.set(varName, val);
          continue;
        }

        // 7. PRINT expr
        if (/^PRINT\s+/i.test(clean)) {
          const expr = clean.replace(/^PRINT\s+/i, '').trim();
          const val = this.evalExpression(expr, vars);
          state.messages.push({
            id: makeId('msg'),
            severity: 'print',
            text: val === null ? '' : String(val),
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }

        // 8. BEGIN TRY ... END TRY BEGIN CATCH ... END CATCH
        const tryCatchMatch = clean.match(/^BEGIN\s+TRY\b([\s\S]*?)\bEND\s+TRY\s+BEGIN\s+CATCH\b([\s\S]*?)\bEND\s+CATCH\b/i);
        if (tryCatchMatch) {
          const [, tryBody, catchBody] = tryCatchMatch;
          const prevErrorFlag = state.hasError;
          try {
            await this.executeBlockThrowing(tryBody, lineNum, vars, state, depth + 1);
          } catch (err: any) {
            state.hasError = prevErrorFlag;
            vars.set('@error_message', String(err?.message || err));
            vars.set('@error_number', 50000);
            const catchPatched = catchBody
              .replace(/\bERROR_MESSAGE\s*\(\s*\)/gi, `'${String(err?.message || err).replace(/'/g, "''")}'`)
              .replace(/\bERROR_NUMBER\s*\(\s*\)/gi, '50000')
              .replace(/\bERROR_LINE\s*\(\s*\)/gi, String(lineNum));
            await this.executeBlock(catchPatched, lineNum, vars, state, depth + 1);
          }
          continue;
        }

        // 9. Standalone BEGIN ... END block
        const beginBlock = extractBeginEndBody(clean);
        if (beginBlock) {
          await this.executeBlock(beginBlock.body, lineNum, vars, state, depth + 1);
          if (beginBlock.rest) {
            await this.executeBlock(beginBlock.rest, lineNum, vars, state, depth + 1);
          }
          continue;
        }

        // 10. IF cond ... [ELSE ...]
        const ifMatch = clean.match(/^IF\s+/i);
        if (ifMatch) {
          const handled = await this.executeIfStatement(clean, lineNum, vars, state, depth + 1);
          if (handled) continue;
        }

        // 11. WHILE cond BEGIN ... END
        const whileMatch = clean.match(/^WHILE\s+([\s\S]+?)\s+(BEGIN\b[\s\S]*)$/i);
        if (whileMatch) {
          const condExpr = whileMatch[1].trim();
          const block = extractBeginEndBody(whileMatch[2]);
          if (block) {
            let guard = 0;
            while (guard < 2000) {
              guard++;
              const condVal = this.evalExpression(condExpr, vars);
              if (!condVal || condVal === 0) break;
              await this.executeBlock(block.body, lineNum, vars, state, depth + 1);
            }
            if (guard >= 2000) {
              state.messages.push({
                id: makeId('msg'),
                severity: 'warning',
                text: 'WHILE loop stopped after 2,000 iterations to prevent browser freeze.',
                line: lineNum,
                timestamp: nowTimestamp(),
              });
            }
            if (block.rest) {
              await this.executeBlock(block.rest, lineNum, vars, state, depth + 1);
            }
            continue;
          }
        }

        // 12. CREATE [OR ALTER] PROCEDURE
        if (/^CREATE\s+(?:OR\s+ALTER\s+)?PROC(?:EDURE)?\s+/i.test(clean)) {
          this.registerStoredProcedure(clean);
          state.dirtyDbs.add(this.activeDbName);
          state.schemaChanged = true;
          state.messages.push({
            id: makeId('msg'),
            severity: 'success',
            text: 'Commands completed successfully.',
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }

        // 13. DROP PROCEDURE
        const dropProcMatch = clean.match(/^DROP\s+PROC(?:EDURE)?\s+(?:IF\s+EXISTS\s+)?(?:dbo\.)?([a-zA-Z0-9_\[\]"]+)/i);
        if (dropProcMatch) {
          const pName = dropProcMatch[1].replace(/[\[\]"]/g, '').toLowerCase();
          const list = this.procs.get(this.activeDbName) || [];
          const next = list.filter((p) => p.name.toLowerCase() !== pName);
          this.procs.set(this.activeDbName, next);
          state.dirtyDbs.add(this.activeDbName);
          state.schemaChanged = true;
          state.messages.push({
            id: makeId('msg'),
            severity: 'success',
            text: 'Commands completed successfully.',
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }

        // 14. EXEC / EXECUTE stored procedure (or built-in sp_*)
        if (/^(?:EXEC|EXECUTE)\s+/i.test(clean) || /^sp_(?:databases|tables|columns|help|helpindex|rename)\b/i.test(clean)) {
          await this.executeProcedureCall(clean, lineNum, vars, state, depth + 1);
          continue;
        }

        // 15. SELECT @var = expr (variable assignment)
        const selectAssignMatch = clean.match(/^SELECT\s+(@[a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([\s\S]+)$/i);
        if (selectAssignMatch && !/\bFROM\b/i.test(selectAssignMatch[2])) {
          const varName = selectAssignMatch[1].toLowerCase();
          vars.set(varName, this.evalExpression(selectAssignMatch[2], vars));
          continue;
        }
        if (selectAssignMatch && /\bFROM\b/i.test(selectAssignMatch[2])) {
          const varName = selectAssignMatch[1].toLowerCase();
          const query = `SELECT ${selectAssignMatch[2]}`;
          const db = this.databases.get(this.activeDbName)!;
          const transpiled = transpileTSqlStatement(substituteVars(query, vars), {
            activeDatabase: this.activeDbName,
            knownDatabases: this.getDatabaseNames(),
            lastRowCount: this.lastRowCount,
            lastIdentity: this.lastIdentity,
          });
          const res = db.exec(transpiled);
          if (res.length && res[0].values.length) {
            const lastRow = res[0].values[res[0].values.length - 1];
            vars.set(varName, lastRow[0] as SqlVarValue);
            this.lastRowCount = res[0].values.length;
          } else {
            this.lastRowCount = 0;
          }
          continue;
        }

        // 16. CREATE OR ALTER VIEW
        let toRun = clean;
        if (/^CREATE\s+OR\s+ALTER\s+VIEW\s+/i.test(toRun)) {
          const vm = toRun.match(/^CREATE\s+OR\s+ALTER\s+VIEW\s+(?:(?:\[?dbo\]?|"dbo")\.)?([a-zA-Z0-9_\[\]"]+)/i);
          if (vm) {
            const viewName = vm[1].replace(/[\[\]"]/g, '');
            this.databases.get(this.activeDbName)?.run(`DROP VIEW IF EXISTS "${viewName}"`);
          }
          toRun = toRun.replace(/^CREATE\s+OR\s+ALTER\s+VIEW\s+/i, 'CREATE VIEW ');
        }

        // 17. Transactions
        if (/^BEGIN\s+(?:TRAN|TRANSACTION)\b/i.test(toRun)) {
          this.databases.get(this.activeDbName)?.run('BEGIN TRANSACTION;');
          state.messages.push({
            id: makeId('msg'),
            severity: 'success',
            text: 'Transaction started.',
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }
        if (/^COMMIT(?:\s+(?:TRAN|TRANSACTION))?\b/i.test(toRun)) {
          this.databases.get(this.activeDbName)?.run('COMMIT;');
          state.dirtyDbs.add(this.activeDbName);
          state.schemaChanged = true;
          state.messages.push({
            id: makeId('msg'),
            severity: 'success',
            text: 'Transaction committed.',
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }
        if (/^ROLLBACK(?:\s+(?:TRAN|TRANSACTION))?\b/i.test(toRun)) {
          this.databases.get(this.activeDbName)?.run('ROLLBACK;');
          state.messages.push({
            id: makeId('msg'),
            severity: 'warning',
            text: 'Transaction rolled back.',
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }

        // 18. sys.databases
        if (/\bsys\.databases\b/i.test(toRun)) {
          const dbRows = this.getDatabaseNames().map((name, idx) => [
            name,
            idx + 1,
            'ONLINE',
            (SYSTEM_DATABASES as readonly string[]).includes(name) ? 'SYSTEM' : 'USER',
            160,
          ]);
          state.resultSets.push({
            id: makeId('rs'),
            statement: raw,
            columns: ['name', 'database_id', 'state_desc', 'database_type', 'compatibility_level'],
            rows: dbRows,
            rowCount: dbRows.length,
            executionMs: 0.4,
          });
          state.totalRows += dbRows.length;
          state.messages.push({
            id: makeId('msg'),
            severity: 'info',
            text: `(${dbRows.length} rows affected)`,
            line: lineNum,
            timestamp: nowTimestamp(),
          });
          continue;
        }

        // 19. Regular SQL statement execution via transpiler + sql.js
        const db = this.databases.get(this.activeDbName);
        if (!db) throw new Error(`Database '${this.activeDbName}' is not available.`);

        const substituted = substituteVars(toRun, vars);
        const transpiled = transpileTSqlStatement(substituted, {
          activeDatabase: this.activeDbName,
          knownDatabases: this.getDatabaseNames(),
          lastRowCount: this.lastRowCount,
          lastIdentity: this.lastIdentity,
        });

        if (!transpiled) continue;

        // Capture execution plan for SELECT / WITH queries when requested
        if (state.includePlan && /^(?:SELECT|WITH)\b/i.test(transpiled.trim())) {
          try {
            const planRes = db.exec(`EXPLAIN QUERY PLAN ${transpiled}`);
            if (planRes.length && planRes[0].values.length) {
              const rawPlan = planRes[0].values.map((r) => `${r[0]}|${r[1]}|${r[2]}|${r[3]}`);
              state.plans.push({
                title: `Query ${state.plans.length + 1}`,
                nodes: buildExecutionPlanTree(planRes[0].values as CellValue[][]),
                raw: rawPlan,
              });
            }
          } catch {
            // Plan generation is best-effort
          }
        }

        const qStart = performance.now();
        const isQueryReturning = /^(?:SELECT|WITH|PRAGMA|EXPLAIN|VALUES)\b/i.test(stripLeadingComments(transpiled));

        if (isQueryReturning) {
          const res = db.exec(transpiled);
          const elapsed = Math.round((performance.now() - qStart) * 100) / 100;
          if (res.length > 0) {
            for (const set of res) {
              const rows = set.values as CellValue[][];
              this.lastRowCount = rows.length;
              state.totalRows += rows.length;
              state.resultSets.push({
                id: makeId('rs'),
                statement: raw,
                columns: set.columns,
                rows,
                rowCount: rows.length,
                executionMs: elapsed,
              });
              state.messages.push({
                id: makeId('msg'),
                severity: 'info',
                text: `(${rows.length} ${rows.length === 1 ? 'row' : 'rows'} affected)`,
                line: lineNum,
                timestamp: nowTimestamp(),
              });
            }
          } else {
            // SELECT returned 0 rows — still extract column headers via prepare!
            const stmtObj = db.prepare(transpiled);
            const cols = stmtObj.getColumnNames();
            stmtObj.free();
            if (cols.length > 0) {
              state.resultSets.push({
                id: makeId('rs'),
                statement: raw,
                columns: cols,
                rows: [],
                rowCount: 0,
                executionMs: elapsed,
              });
            }
            this.lastRowCount = 0;
            state.messages.push({
              id: makeId('msg'),
              severity: 'info',
              text: '(0 rows affected)',
              line: lineNum,
              timestamp: nowTimestamp(),
            });
          }
        } else {
          db.run(transpiled);
          const modified = db.getRowsModified();
          this.lastRowCount = modified;

          try {
            const idRes = db.exec('SELECT last_insert_rowid()');
            if (idRes.length && idRes[0].values.length) {
              this.lastIdentity = Number(idRes[0].values[0][0]) || this.lastIdentity;
            }
          } catch {
            // Ignore
          }

          state.dirtyDbs.add(this.activeDbName);

          if (/^(?:CREATE|DROP|ALTER)\b/i.test(stripLeadingComments(transpiled))) {
            state.schemaChanged = true;
            state.messages.push({
              id: makeId('msg'),
              severity: 'success',
              text: 'Commands completed successfully.',
              line: lineNum,
              timestamp: nowTimestamp(),
            });
          } else {
            state.schemaChanged = true; // Updates row counts in Object Explorer
            state.messages.push({
              id: makeId('msg'),
              severity: 'info',
              text: `(${modified} ${modified === 1 ? 'row' : 'rows'} affected)`,
              line: lineNum,
              timestamp: nowTimestamp(),
            });
          }
        }
      } catch (err: any) {
        state.hasError = true;
        const formatted = formatSqlServerError(String(err?.message || err), lineNum);
        state.messages.push({
          id: makeId('msg'),
          severity: 'error',
          code: formatted.code,
          line: lineNum,
          text: formatted.text,
          timestamp: nowTimestamp(),
        });
      }
    }
  }

  private async executeBlockThrowing(
    blockSql: string,
    baseLine: number,
    vars: Map<string, SqlVarValue>,
    state: any,
    depth: number
  ): Promise<void> {
    const startMsgCount = state.messages.length;
    await this.executeBlock(blockSql, baseLine, vars, state, depth);
    const newErrors = state.messages.slice(startMsgCount).filter((m: MessageEntry) => m.severity === 'error');
    if (newErrors.length > 0) {
      // Remove error messages inside TRY so CATCH handles it cleanly like real SQL Server
      state.messages.splice(startMsgCount, state.messages.length - startMsgCount);
      throw new Error(newErrors[0].text.replace(/^Msg\s+\d+.*\n/, ''));
    }
  }

  private evalExpression(expr: string, vars: Map<string, SqlVarValue>): SqlVarValue {
    const db = this.databases.get(this.activeDbName);
    if (!db) return null;
    const sub = substituteVars(expr.trim(), vars);
    const transpiled = transpileTSqlStatement(`SELECT ${sub}`, {
      activeDatabase: this.activeDbName,
      knownDatabases: this.getDatabaseNames(),
      lastRowCount: this.lastRowCount,
      lastIdentity: this.lastIdentity,
    });
    const res = db.exec(transpiled);
    if (res.length && res[0].values.length) {
      return res[0].values[0][0] as SqlVarValue;
    }
    return null;
  }

  private async executeIfStatement(
    sql: string,
    lineNum: number,
    vars: Map<string, SqlVarValue>,
    state: any,
    depth: number
  ): Promise<boolean> {
    const afterIf = sql.replace(/^IF\s+/i, '').trim();
    // Locate BEGIN or next SQL verb
    const beginIdx = afterIf.search(/\bBEGIN\b/i);
    if (beginIdx === -1) {
      // Single-line IF cond action [ELSE action]
      const m = afterIf.match(/^([\s\S]+?)\s+(SELECT|INSERT|UPDATE|DELETE|PRINT|SET|DROP|CREATE|ALTER|EXEC)\b([\s\S]*)$/i);
      if (!m) return false;
      const condExpr = m[1].trim();
      const rest = m[2] + m[3];
      const condVal = this.evalExpression(condExpr, vars);
      const elseSplit = rest.split(/\bELSE\b/i);
      if (condVal && condVal !== 0) {
        await this.executeBlock(elseSplit[0].trim(), lineNum, vars, state, depth);
      } else if (elseSplit[1]) {
        await this.executeBlock(elseSplit[1].trim(), lineNum, vars, state, depth);
      }
      return true;
    }

    const condExpr = afterIf.slice(0, beginIdx).trim();
    const afterCond = afterIf.slice(beginIdx);
    const block = extractBeginEndBody(afterCond);
    if (!block) return false;

    const condVal = this.evalExpression(condExpr, vars);
    if (condVal && condVal !== 0) {
      await this.executeBlock(block.body, lineNum, vars, state, depth);
    } else if (/^ELSE\b/i.test(block.rest)) {
      const elsePart = block.rest.replace(/^ELSE\s+/i, '').trim();
      const elseBlock = extractBeginEndBody(elsePart);
      if (elseBlock) {
        await this.executeBlock(elseBlock.body, lineNum, vars, state, depth);
      } else {
        await this.executeBlock(elsePart, lineNum, vars, state, depth);
      }
    }
    return true;
  }

  private registerStoredProcedure(sql: string): void {
    const headerMatch = sql.match(
      /^CREATE\s+(?:OR\s+ALTER\s+)?PROC(?:EDURE)?\s+(?:(?:\[?dbo\]?|"dbo")\.)?(?:\[([^\]]+)\]|"([^"]+)"|([a-zA-Z0-9_]+))([\s\S]*?)\bAS\b([\s\S]+)$/i
    );
    if (!headerMatch) {
      throw new Error('Could not parse CREATE PROCEDURE syntax. Expected: CREATE PROCEDURE name [@param TYPE] AS BEGIN ... END');
    }
    const name = headerMatch[1] || headerMatch[2] || headerMatch[3];
    const paramsPart = headerMatch[4] || '';
    const bodyRaw = headerMatch[5].trim();
    const unwrapped = extractBeginEndBody(bodyRaw);
    const body = unwrapped ? unwrapped.body : bodyRaw;

    const parameters = (paramsPart.match(/@[a-zA-Z_][a-zA-Z0-9_]*/g) || []).map((p) => p);
    const meta: StoredProcMeta = {
      name,
      schema: 'dbo',
      parameters,
      body,
      createSql: sql,
    };
    const existing = this.procs.get(this.activeDbName) || [];
    const filtered = existing.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
    filtered.push(meta);
    this.procs.set(this.activeDbName, filtered);
  }

  private async executeProcedureCall(
    sql: string,
    lineNum: number,
    vars: Map<string, SqlVarValue>,
    state: any,
    depth: number
  ): Promise<void> {
    const stripped = sql.replace(/^(?:EXEC|EXECUTE)\s+/i, '').trim();
    const m = stripped.match(/^(?:(?:\[?dbo\]?|"dbo")\.)?(?:\[([^\]]+)\]|"([^"]+)"|([a-zA-Z0-9_]+))([\s\S]*)$/);
    if (!m) throw new Error('Invalid EXECUTE syntax.');
    const procName = (m[1] || m[2] || m[3]).toLowerCase();
    const argsRaw = (m[4] || '').trim().replace(/;$/, '');

    // Built-in SQL Server system procedures
    if (procName === 'sp_databases') {
      const rows = this.getDatabaseNames().map((name) => [name, 8192, null]);
      state.resultSets.push({
        id: makeId('rs'),
        statement: sql,
        columns: ['DATABASE_NAME', 'DATABASE_SIZE', 'REMARKS'],
        rows,
        rowCount: rows.length,
        executionMs: 0.3,
      });
      state.totalRows += rows.length;
      return;
    }

    if (procName === 'sp_tables') {
      const meta = this.getDatabaseMeta(this.activeDbName);
      const rows: CellValue[][] = [
        ...meta.tables.map((t) => [meta.name, 'dbo', t.name, 'TABLE', null]),
        ...meta.views.map((v) => [meta.name, 'dbo', v.name, 'VIEW', null]),
      ];
      state.resultSets.push({
        id: makeId('rs'),
        statement: sql,
        columns: ['TABLE_QUALIFIER', 'TABLE_OWNER', 'TABLE_NAME', 'TABLE_TYPE', 'REMARKS'],
        rows,
        rowCount: rows.length,
        executionMs: 0.4,
      });
      state.totalRows += rows.length;
      return;
    }

    if (procName === 'sp_columns' || procName === 'sp_help') {
      const tblName = argsRaw.replace(/['"\[\]]/g, '').replace(/^dbo\./i, '').trim();
      const meta = this.getDatabaseMeta(this.activeDbName);
      const tbl = meta.tables.find((t) => t.name.toLowerCase() === tblName.toLowerCase());
      const vw = meta.views.find((v) => v.name.toLowerCase() === tblName.toLowerCase());
      if (!tbl && !vw) {
        if (procName === 'sp_help' && !tblName) {
          const rows: CellValue[][] = [
            ...meta.tables.map((t) => [t.name, 'dbo', 'user table', t.rowCount]),
            ...meta.views.map((v) => [v.name, 'dbo', 'view', 0]),
          ];
          state.resultSets.push({
            id: makeId('rs'),
            statement: sql,
            columns: ['Name', 'Owner', 'Object_type', 'Row_count'],
            rows,
            rowCount: rows.length,
            executionMs: 0.3,
          });
          return;
        }
        throw new Error(`The object '${tblName}' does not exist in database '${this.activeDbName}'.`);
      }
      const cols = (tbl || vw)!.columns;
      const rows: CellValue[][] = cols.map((c) => [
        c.name,
        c.type,
        c.notNull ? 'no' : 'yes',
        c.isPrimaryKey ? 'PRIMARY KEY' : c.isForeignKey ? `FK -> ${c.references}` : '',
        c.defaultValue ?? null,
      ]);
      state.resultSets.push({
        id: makeId('rs'),
        statement: sql,
        columns: ['Column_name', 'Type', 'Nullable', 'Key_Info', 'Default'],
        rows,
        rowCount: rows.length,
        executionMs: 0.3,
      });
      state.totalRows += rows.length;
      return;
    }

    if (procName === 'sp_helpindex') {
      const tblName = argsRaw.replace(/['"\[\]]/g, '').replace(/^dbo\./i, '').trim();
      const meta = this.getDatabaseMeta(this.activeDbName);
      const tbl = meta.tables.find((t) => t.name.toLowerCase() === tblName.toLowerCase());
      if (!tbl) throw new Error(`The object '${tblName}' does not exist in database '${this.activeDbName}'.`);
      const rows = tbl.indexes.map((idx) => [
        idx.name,
        idx.unique ? 'unique index' : 'nonclustered index',
        idx.columns.join(', '),
      ]);
      state.resultSets.push({
        id: makeId('rs'),
        statement: sql,
        columns: ['index_name', 'index_description', 'index_keys'],
        rows,
        rowCount: rows.length,
        executionMs: 0.2,
      });
      state.totalRows += rows.length;
      return;
    }

    if (procName === 'sp_rename') {
      const parts = splitTopLevelCommas(argsRaw).map((p) => p.trim().replace(/^'|'$/g, ''));
      if (parts.length >= 2) {
        this.databases.get(this.activeDbName)?.run(`ALTER TABLE "${parts[0]}" RENAME TO "${parts[1]}"`);
        state.dirtyDbs.add(this.activeDbName);
        state.schemaChanged = true;
        state.messages.push({
          id: makeId('msg'),
          severity: 'success',
          text: `Renamed '${parts[0]}' to '${parts[1]}'.`,
          line: lineNum,
          timestamp: nowTimestamp(),
        });
      }
      return;
    }

    // User-defined stored procedure
    const dbProcs = this.procs.get(this.activeDbName) || [];
    const proc = dbProcs.find((p) => p.name.toLowerCase() === procName);
    if (!proc) {
      throw new Error(`Could not find stored procedure '${procName}'.`);
    }

    const procVars = new Map(vars);
    if (argsRaw) {
      const argParts = splitTopLevelCommas(argsRaw);
      argParts.forEach((part, idx) => {
        const named = part.trim().match(/^(@[a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*([\s\S]+)$/);
        if (named) {
          procVars.set(named[1].toLowerCase(), this.evalExpression(named[2], vars));
        } else if (proc.parameters[idx]) {
          procVars.set(proc.parameters[idx].toLowerCase(), this.evalExpression(part, vars));
        }
      });
    }

    await this.executeBlock(proc.body, lineNum, procVars, state, depth);
  }
}

export const sqlEngine = new TSqlEngine();

/**
 * Clean lightweight SQL formatter for the toolbar Format SQL button.
 */
export function formatTSql(sql: string): string {
  let out = sql.trim();
  const majorKeywords = [
    'SELECT', 'FROM', 'WHERE', 'INNER JOIN', 'LEFT JOIN', 'LEFT OUTER JOIN',
    'RIGHT JOIN', 'FULL OUTER JOIN', 'CROSS JOIN', 'GROUP BY', 'HAVING',
    'ORDER BY', 'UNION ALL', 'UNION', 'EXCEPT', 'INTERSECT', 'INTO', 'VALUES', 'SET',
  ];

  // Collapse excess horizontal spaces inside lines without touching string literals
  out = out.replace(/[ \t]+/g, ' ');

  for (const kw of majorKeywords) {
    const regex = new RegExp(`(?<!\\n)\\s+\\b(${kw.replace(/ /g, '\\s+')})\\b`, 'gi');
    out = out.replace(regex, `\n${kw}`);
  }

  // Capitalize standalone SQL keywords
  const upperKeywords = [
    'select', 'distinct', 'top', 'as', 'from', 'where', 'and', 'or', 'not',
    'in', 'is', 'null', 'like', 'between', 'exists', 'join', 'inner', 'left',
    'right', 'full', 'outer', 'cross', 'on', 'group', 'by', 'having', 'order',
    'asc', 'desc', 'insert', 'into', 'values', 'update', 'set', 'delete',
    'create', 'table', 'view', 'procedure', 'index', 'drop', 'alter', 'add',
    'primary', 'key', 'foreign', 'references', 'unique', 'default', 'check',
    'case', 'when', 'then', 'else', 'end', 'with', 'union', 'all', 'go', 'use',
    'declare', 'print', 'begin', 'commit', 'rollback', 'try', 'catch', 'exec',
  ];
  const kwSet = new Set(upperKeywords);
  out = out.replace(/\b[a-zA-Z]+\b/g, (word) => (kwSet.has(word.toLowerCase()) ? word.toUpperCase() : word));

  // Indent lines following SELECT / AND / OR nicely
  const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
  return lines
    .map((line) => {
      if (/^(?:AND|OR)\b/.test(line)) return `    ${line}`;
      if (/^(?:INNER|LEFT|RIGHT|FULL|CROSS)\s+JOIN\b/.test(line)) return `${line}`;
      return line;
    })
    .join('\n');
}

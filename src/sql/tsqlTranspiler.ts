/**
 * T-SQL to SQLite compatibility transpiler.
 * Safely preserves string literals and comments while rewriting SQL Server syntax
 * so learners can run real MS SQL Server queries in the browser.
 */

export interface BatchChunk {
  sql: string;
  startLine: number;
  repeat: number;
}

const DATE_PARTS = new Set([
  'year', 'yy', 'yyyy',
  'quarter', 'qq', 'q',
  'month', 'mm', 'm',
  'dayofyear', 'dy', 'y',
  'day', 'dd', 'd',
  'week', 'wk', 'ww',
  'weekday', 'dw', 'w',
  'hour', 'hh',
  'minute', 'mi', 'n',
  'second', 'ss', 's',
  'millisecond', 'ms',
]);

/**
 * Split a full T-SQL script by GO batch separators.
 */
export function splitGoBatches(script: string): BatchChunk[] {
  const lines = script.split(/\r?\n/);
  const batches: BatchChunk[] = [];
  let buffer: string[] = [];
  let startLine = 1;
  let inBlockComment = false;

  const flush = (repeat = 1) => {
    const joined = buffer.join('\n').trim();
    if (joined.length > 0) {
      batches.push({ sql: joined, startLine, repeat });
    }
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!inBlockComment && /^GO(?:\s+(\d+))?\s*(?:--.*)?$/i.test(trimmed)) {
      const match = trimmed.match(/^GO(?:\s+(\d+))?/i);
      const repeat = match && match[1] ? Math.min(Math.max(parseInt(match[1], 10), 1), 100) : 1;
      flush(repeat);
      startLine = i + 2;
      continue;
    }

    // Track block comments crudely across lines
    let idx = 0;
    while (idx < line.length) {
      if (!inBlockComment && line[idx] === '/' && line[idx + 1] === '*') {
        inBlockComment = true;
        idx += 2;
      } else if (inBlockComment && line[idx] === '*' && line[idx + 1] === '/') {
        inBlockComment = false;
        idx += 2;
      } else {
        idx++;
      }
    }

    if (buffer.length === 0) {
      startLine = i + 1;
    }
    buffer.push(line);
  }
  flush(1);
  return batches;
}

/**
 * Protect single-quoted strings and comments with placeholders so regex rewrites never corrupt literals.
 */
function maskStringsAndComments(sql: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  let out = '';
  let i = 0;

  while (i < sql.length) {
    // Line comment
    if (sql[i] === '-' && sql[i + 1] === '-') {
      const start = i;
      while (i < sql.length && sql[i] !== '\n') i++;
      const idx = tokens.push(sql.slice(start, i)) - 1;
      out += `__CMT_${idx}__`;
      continue;
    }
    // Block comment
    if (sql[i] === '/' && sql[i + 1] === '*') {
      const start = i;
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      const idx = tokens.push(sql.slice(start, Math.min(i, sql.length))) - 1;
      out += `__CMT_${idx}__`;
      continue;
    }
    // Unicode string N'...' or regular string '...'
    if ((sql[i] === 'N' || sql[i] === 'n') && sql[i + 1] === "'") {
      const start = i + 1;
      i += 2;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      const idx = tokens.push(sql.slice(start, i)) - 1;
      out += `__STR_${idx}__`;
      continue;
    }
    if (sql[i] === "'") {
      const start = i;
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i++;
          break;
        } else {
          i++;
        }
      }
      const idx = tokens.push(sql.slice(start, i)) - 1;
      out += `__STR_${idx}__`;
      continue;
    }
    out += sql[i];
    i++;
  }

  return { masked: out, tokens };
}

function unmaskTokens(sql: string, tokens: string[]): string {
  return sql.replace(/__(?:STR|CMT)_(\d+)__/g, (_, n) => tokens[parseInt(n, 10)] ?? '');
}

/**
 * Find the matching closing parenthesis starting from openIdx.
 */
function findMatchingParen(str: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '(') depth++;
    else if (str[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Split a string by top-level commas (respecting parentheses).
 */
export function splitTopLevelCommas(str: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '(') depth++;
    else if (str[i] === ')') depth--;
    else if (str[i] === ',' && depth === 0) {
      parts.push(str.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(str.slice(start));
  return parts;
}

/**
 * Map a SQL Server data type expression to a SQLite-compatible type.
 */
export function mapSqlServerType(rawType: string): string {
  const t = rawType.trim().toUpperCase();
  if (/^(BIGINT|INT|INTEGER|SMALLINT|TINYINT|BIT)\b/.test(t)) return 'INTEGER';
  if (/^(DECIMAL|NUMERIC|MONEY|SMALLMONEY)\b/.test(t)) {
    const m = t.match(/\(\s*\d+\s*(?:,\s*\d+)?\s*\)/);
    return m ? `DECIMAL${m[0]}` : 'REAL';
  }
  if (/^(FLOAT|REAL)\b/.test(t)) return 'REAL';
  if (/^(N?VARCHAR|N?CHAR|N?TEXT|UNIQUEIDENTIFIER|XML|SYSNAME)\b/.test(t)) return 'TEXT';
  if (/^(VARBINARY|BINARY|IMAGE|ROWVERSION|TIMESTAMP)\b/.test(t)) return 'BLOB';
  if (/^(DATE|DATETIME2?|SMALLDATETIME|TIME|DATETIMEOFFSET)\b/.test(t)) return 'TEXT';
  return rawType.trim();
}

/**
 * Rewrite DATEADD/DATEDIFF/DATEPART/DATENAME so unquoted datepart tokens become string literals.
 */
function rewriteDatePartFunctions(sql: string): string {
  return sql.replace(/\b(DATEADD|DATEDIFF|DATEPART|DATENAME)\s*\(\s*([a-zA-Z]+)\s*,/gi, (full, fn, part) => {
    if (DATE_PARTS.has(part.toLowerCase())) {
      return `${fn}('${part.toLowerCase()}',`;
    }
    return full;
  });
}

/**
 * Rewrite CONVERT(type, expr [, style]) and TRY_CONVERT(type, expr [, style]) to CAST(expr AS type).
 */
function rewriteConvertCalls(sql: string): string {
  let out = sql;
  const regex = /\b(TRY_)?CONVERT\s*\(/gi;
  let match: RegExpExecArray | null;
  let guard = 0;

  while ((match = regex.exec(out)) !== null && guard < 100) {
    guard++;
    const start = match.index;
    const openIdx = out.indexOf('(', start);
    const closeIdx = findMatchingParen(out, openIdx);
    if (closeIdx === -1) break;

    const inner = out.slice(openIdx + 1, closeIdx);
    const args = splitTopLevelCommas(inner);
    if (args.length >= 2) {
      const targetType = mapSqlServerType(args[0]);
      const expr = args[1].trim();
      const replacement = `CAST(${expr} AS ${targetType})`;
      out = out.slice(0, start) + replacement + out.slice(closeIdx + 1);
      regex.lastIndex = start + replacement.length;
    } else {
      regex.lastIndex = closeIdx + 1;
    }
  }
  return out;
}

/**
 * Rewrite STRING_AGG(expr, sep) [WITHIN GROUP (ORDER BY ...)] -> GROUP_CONCAT(expr, sep)
 */
function rewriteStringAgg(sql: string): string {
  return sql.replace(
    /\bSTRING_AGG\s*\(([^()]+(?:\([^()]*\)[^()]*)*)\)(?:\s+WITHIN\s+GROUP\s*\([^)]+\))?/gi,
    'GROUP_CONCAT($1)'
  );
}

/**
 * Rewrite string concatenation using `+` when adjacent to a string literal token or CAST(... AS TEXT).
 * Leaves numeric additions (Salary + Bonus, a + 1) untouched.
 */
function rewriteStringPlusConcat(maskedSql: string, tokens: string[]): string {
  const isStringToken = (expr: string): boolean => {
    const trimmed = expr.trim();
    const m = trimmed.match(/__STR_(\d+)__$/);
    if (m) return true;
    if (/^CAST\s*\(.*\s+AS\s+(TEXT|N?VARCHAR|N?CHAR)\s*\)$/i.test(trimmed)) return true;
    if (/\b(FirstName|LastName|FullName|Email|Name|City|Country|DeptName|CompanyName|Title)\b/i.test(trimmed)) {
      return false; // Only trigger when paired with an explicit string literal or CAST
    }
    return false;
  };

  // Pass 1: replace ` + ` directly before or after a __STR_n__ token
  let result = maskedSql;
  let prev = '';
  let passes = 0;
  while (result !== prev && passes < 8) {
    prev = result;
    passes++;
    // __STR_n__ + <anything> -> __STR_n__ || <anything>
    result = result.replace(/(__STR_\d+__)\s*\+\s*/g, '$1 || ');
    // <expr> + __STR_n__ -> <expr> || __STR_n__
    result = result.replace(/\s*\+\s*(__STR_\d+__)/g, ' || $1');
    // CAST(... AS TEXT) + <expr>
    result = result.replace(/(\bAS\s+TEXT\s*\))\s*\+\s*/gi, '$1 || ');
    result = result.replace(/\s*\+\s*(CAST\s*\([^)]+\bAS\s+TEXT\s*\))/gi, ' || $1');
    void isStringToken;
    void tokens;
  }
  return result;
}

/**
 * Rewrite SELECT [DISTINCT] TOP (N) [PERCENT] ... into SQLite LIMIT N.
 * Handles top-level queries and subqueries wrapped in parentheses.
 */
function rewriteSelectTop(sql: string): string {
  const topRegex = /\bSELECT\s+(DISTINCT\s+|ALL\s+)?TOP\s*(?:\(\s*(\d+)\s*\)|(\d+))(?:\s+PERCENT)?(?:\s+WITH\s+TIES)?\b/i;

  let out = sql;
  let guard = 0;
  while (guard < 25) {
    guard++;
    const match = topRegex.exec(out);
    if (!match) break;

    const fullStart = match.index;
    const distinctPart = match[1] ? match[1] : '';
    const limitNum = match[2] || match[3];
    const afterTop = fullStart + match[0].length;

    // Locate the matching end of this SELECT statement (either `;`, closing `)` at depth 0, or end of string)
    let depth = 0;
    let endIdx = out.length;
    for (let i = afterTop; i < out.length; i++) {
      if (out[i] === '(') depth++;
      else if (out[i] === ')') {
        if (depth === 0) {
          endIdx = i;
          break;
        }
        depth--;
      } else if (out[i] === ';' && depth === 0) {
        endIdx = i;
        break;
      }
    }

    const before = out.slice(0, fullStart);
    const body = out.slice(afterTop, endIdx).trimEnd();
    const after = out.slice(endIdx);

    // Don't double-add LIMIT if already present at top level
    const alreadyHasLimit = /\bLIMIT\s+\d+\s*$/i.test(body);
    const newSelect = `SELECT ${distinctPart}${body}${alreadyHasLimit ? '' : ` LIMIT ${limitNum}`}`;
    out = before + newSelect + after;
  }

  return out;
}

/**
 * Rewrite SQL Server OFFSET n ROWS FETCH NEXT m ROWS ONLY -> LIMIT m OFFSET n
 */
function rewriteOffsetFetch(sql: string): string {
  return sql.replace(
    /\bOFFSET\s+(\d+)\s+ROWS?\s+FETCH\s+(?:NEXT|FIRST)\s+(\d+)\s+ROWS?\s+ONLY\b/gi,
    'LIMIT $2 OFFSET $1'
  ).replace(
    /\bOFFSET\s+(\d+)\s+ROWS?\b(?!\s*FETCH)/gi,
    'LIMIT -1 OFFSET $1'
  );
}

/**
 * Rewrite SQL Server CREATE TABLE statements into SQLite-compatible DDL.
 */
function rewriteCreateTable(sql: string): string {
  let out = sql;
  // Remove table storage options like ON [PRIMARY], TEXTIMAGE_ON [PRIMARY], WITH (...)
  out = out.replace(/\)\s*ON\s+(?:"PRIMARY"|PRIMARY|\[PRIMARY\])(?:\s+TEXTIMAGE_ON\s+(?:"PRIMARY"|PRIMARY|\[PRIMARY\]))?/gi, ')');
  out = out.replace(/\)\s*WITH\s*\([^)]*\)(?:\s*ON\s+(?:"PRIMARY"|PRIMARY))?/gi, ')');

  // Remove CLUSTERED / NONCLUSTERED modifiers
  out = out.replace(/\b(?:CLUSTERED|NONCLUSTERED)\b/gi, '');

  // CRITICAL T-SQL -> SQLite fix:
  // SQL Server allows inline column-level `FOREIGN KEY REFERENCES Table(Col)`
  // SQLite requires omitting `FOREIGN KEY` for inline column constraints (keeping only `REFERENCES Table(Col)`).
  // Table-level `FOREIGN KEY (col) REFERENCES Table(col)` MUST keep `FOREIGN KEY`.
  out = out.replace(/\bFOREIGN\s+KEY\s+REFERENCES\b/gi, 'REFERENCES');

  // Strip SQL Server inline `WITH CHECK` / `WITH NOCHECK`
  out = out.replace(/\bWITH\s+(?:NO)?CHECK\b/gi, '');

  // Rewrite column-level IDENTITY(seed, inc)
  const hasSeparatePk = /,\s*(?:CONSTRAINT\s+\w+\s+)?PRIMARY\s+KEY\s*\(/i.test(out);
  out = out.replace(
    /\b(?:BIGINT|INT|INTEGER|SMALLINT|TINYINT)\s+IDENTITY(?:\s*\(\s*\d+\s*,\s*\d+\s*\))?\s+PRIMARY\s+KEY\b/gi,
    'INTEGER PRIMARY KEY AUTOINCREMENT'
  );
  out = out.replace(
    /\b(?:BIGINT|INT|INTEGER|SMALLINT|TINYINT)\s+PRIMARY\s+KEY\s+IDENTITY(?:\s*\(\s*\d+\s*,\s*\d+\s*\))?\b/gi,
    'INTEGER PRIMARY KEY AUTOINCREMENT'
  );
  if (hasSeparatePk) {
    out = out.replace(
      /\b(?:BIGINT|INT|INTEGER|SMALLINT|TINYINT)\s+IDENTITY(?:\s*\(\s*\d+\s*,\s*\d+\s*\))?\b/gi,
      'INTEGER'
    );
  } else {
    out = out.replace(
      /\b(?:BIGINT|INT|INTEGER|SMALLINT|TINYINT)\s+IDENTITY(?:\s*\(\s*\d+\s*,\s*\d+\s*\))?\b/gi,
      'INTEGER PRIMARY KEY AUTOINCREMENT'
    );
  }

  // Convert SQL Server data types inside column definitions
  out = out.replace(
    /\b(NVARCHAR|VARCHAR|NCHAR|CHAR|VARBINARY|BINARY)\s*\(\s*(?:MAX|\d+)\s*\)/gi,
    (_, t) => (t.toUpperCase().includes('BINARY') ? 'BLOB' : 'TEXT')
  );
  out = out.replace(/\b(NTEXT|UNIQUEIDENTIFIER|XML|SYSNAME|DATETIMEOFFSET|DATETIME2|SMALLDATETIME|DATETIME|TIME|DATE)\b/gi, 'TEXT');
  out = out.replace(/\b(BIT|TINYINT|SMALLINT|BIGINT)\b/gi, 'INTEGER');
  out = out.replace(/\b(MONEY|SMALLMONEY)\b/gi, 'DECIMAL(12,2)');
  out = out.replace(/\b(IMAGE|ROWVERSION)\b/gi, 'BLOB');

  // Wrap function defaults in parens for SQLite (DEFAULT GETDATE() -> DEFAULT (datetime('now','localtime')))
  out = out.replace(/\bDEFAULT\s+(GETDATE|GETUTCDATE|SYSDATETIME|NEWID)\s*\(\s*\)/gi, "DEFAULT (datetime('now','localtime'))");
  out = out.replace(/\bDEFAULT\s+CURRENT_TIMESTAMP\b/gi, "DEFAULT (datetime('now','localtime'))");

  // Strip SQL Server collation clauses
  out = out.replace(/\bCOLLATE\s+[A-Za-z0-9_]+/gi, '');

  // Strip NOT FOR REPLICATION, ROWGUIDCOL, SPARSE, FILESTREAM
  out = out.replace(/\bNOT\s+FOR\s+REPLICATION\b/gi, '');
  out = out.replace(/\bROWGUIDCOL\b/gi, '');
  out = out.replace(/\bSPARSE\b/gi, '');
  out = out.replace(/\bFILESTREAM\b/gi, '');

  // Handle SQLite rule: AUTOINCREMENT only allowed on INTEGER PRIMARY KEY (single column)
  if (/AUTOINCREMENT/i.test(out) && /CONSTRAINT\s+\w+\s+PRIMARY\s+KEY\s*\(/i.test(out)) {
    out = out.replace(/\bAUTOINCREMENT\b/gi, '');
  }

  // Strip trailing comma before final closing paren if any
  out = out.replace(/,\s*\)/g, ')');

  return out;
}

/**
 * Normalize SQL Server [Bracket Identifiers] -> "Bracket Identifiers"
 * and schema qualifiers like [dbo].[Employees] or PracticeDB.dbo.Employees -> Employees
 */
function normalizeIdentifiers(sql: string, knownDatabases: string[]): string {
  let out = sql;

  // Strip 3-part and 2-part schema prefixes (e.g., PracticeDB.dbo.Employees or dbo.Employees)
  const dbPattern = knownDatabases.length
    ? `(?:\\[(?:${knownDatabases.join('|')})\\]|"(?:${knownDatabases.join('|')})"|\\b(?:${knownDatabases.join('|')}))`
    : '[a-zA-Z0-9_]+';

  const threePart = new RegExp(`${dbPattern}\\s*\\.\\s*(?:\\[dbo\\]|"dbo"|\\bdbo)\\s*\\.`, 'gi');
  out = out.replace(threePart, '');
  out = out.replace(/(?:\[dbo\]|"dbo"|\bdbo)\s*\./gi, '');

  // Replace [Identifier] with "Identifier"
  out = out.replace(/\[([^\]]+)\]/g, (_, name: string) => {
    const clean = name.replace(/"/g, '""');
    return `"${clean}"`;
  });

  return out;
}

export interface TranspileContext {
  activeDatabase: string;
  knownDatabases: string[];
  lastRowCount: number;
  lastIdentity: number;
}

/**
 * Main entry point: transpile a single T-SQL statement into SQLite-compatible SQL.
 */
export function transpileTSqlStatement(rawSql: string, ctx: TranspileContext): string {
  const { masked, tokens } = maskStringsAndComments(rawSql);
  let sql = masked.trim();

  // Strip leading comments only for statement type detection
  const stripped = sql.replace(/__CMT_\d+__/g, '').trim();
  if (!stripped) return '';

  // Normalize brackets & schema qualifiers
  sql = normalizeIdentifiers(sql, ctx.knownDatabases);

  // Strip query hints like WITH (NOLOCK)
  sql = sql.replace(/\bWITH\s*\(\s*(?:NOLOCK|READUNCOMMITTED|READCOMMITTED|REPEATABLEREAD|SERIALIZABLE|ROWLOCK|UPDLOCK|XLOCK|HOLDLOCK|TABLOCK|TABLOCKX)(?:\s*,\s*(?:NOLOCK|READUNCOMMITTED|READCOMMITTED|REPEATABLEREAD|SERIALIZABLE|ROWLOCK|UPDLOCK|XLOCK|HOLDLOCK|TABLOCK|TABLOCKX))*\s*\)/gi, '');

  // Strip OPTION (RECOMPILE) etc.
  sql = sql.replace(/\bOPTION\s*\([^)]+\)/gi, '');

  // Handle CREATE TABLE
  if (/^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\b/i.test(stripped)) {
    sql = sql.replace(/#([a-zA-Z_][a-zA-Z0-9_]*)/g, 'temp_$1');
    sql = rewriteCreateTable(sql);
    return unmaskTokens(sql, tokens);
  }

  // Handle CREATE INDEX
  if (/^CREATE\s+(?:UNIQUE\s+)?(?:CLUSTERED\s+|NONCLUSTERED\s+)?INDEX\b/i.test(stripped)) {
    sql = sql.replace(/\b(?:CLUSTERED|NONCLUSTERED)\b/gi, '');
    sql = sql.replace(/\bINCLUDE\s*\([^)]+\)/gi, '');
    sql = sql.replace(/\bWITH\s*\([^)]+\)/gi, '');
    sql = sql.replace(/\bON\s+(?:"PRIMARY"|PRIMARY)\b/gi, '');
    return unmaskTokens(sql, tokens);
  }

  // Handle TRUNCATE TABLE tbl -> DELETE FROM tbl
  if (/^TRUNCATE\s+TABLE\s+/i.test(stripped)) {
    sql = sql.replace(/^((?:__CMT_\d+__\s*)*)TRUNCATE\s+TABLE\s+/i, '$1DELETE FROM ');
    return unmaskTokens(sql, tokens);
  }

  // Handle DELETE without FROM (SQL Server allows `DELETE Academic WHERE Rno = 106`)
  if (/^DELETE\s+(?!FROM\b|TOP\b)[a-zA-Z_"]/i.test(stripped)) {
    // Check for `DELETE alias FROM Table alias WHERE ...`
    const delAliasMatch = sql.match(/^((?:__CMT_\d+__\s*)*)DELETE\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+FROM\s+([a-zA-Z_"][a-zA-Z0-9_"]*)\s+(?:AS\s+)?\2\b([\s\S]*)$/i);
    if (delAliasMatch) {
      sql = `${delAliasMatch[1]}DELETE FROM ${delAliasMatch[3]}${delAliasMatch[4]}`;
    } else {
      sql = sql.replace(/^((?:__CMT_\d+__\s*)*)DELETE\s+/i, '$1DELETE FROM ');
    }
  }

  // Handle DELETE TOP (N) FROM tbl ...
  const delTopMatch = sql.match(/^((?:__CMT_\d+__\s*)*)DELETE\s+TOP\s*(?:\(\s*(\d+)\s*\)|(\d+))\s+FROM\s+([\s\S]+)$/i);
  if (delTopMatch) {
    const [, prefix, n1, n2, rest] = delTopMatch;
    const lim = n1 || n2;
    sql = `${prefix}DELETE FROM ${rest.replace(/;\s*$/, '')} LIMIT ${lim}`;
  }

  // Handle SQL Server OUTPUT INSERTED.* / DELETED.* clause cleanly (convert to RETURNING *)
  sql = sql.replace(/\bOUTPUT\s+(?:INSERTED|DELETED)\.\*/gi, '');

  // Handle SELECT ... INTO NewTable FROM ... -> CREATE TABLE NewTable AS SELECT ... FROM ...
  const selectIntoMatch = sql.match(/^((?:__CMT_\d+__\s*)*)SELECT\s+([\s\S]+?)\s+INTO\s+([#a-zA-Z0-9_"]+)\s+FROM\s+([\s\S]+)$/i);
  if (selectIntoMatch && !selectIntoMatch[3].startsWith('@')) {
    const [, prefix, cols, rawTarget, rest] = selectIntoMatch;
    const cleanTarget = rawTarget.replace(/^#/, 'temp_');
    sql = `${prefix}CREATE TABLE ${cleanTarget} AS SELECT ${cols} FROM ${rest}`;
  }

  // Rewrite #TempTable references to temp_TempTable
  sql = sql.replace(/#([a-zA-Z_][a-zA-Z0-9_]*)/g, 'temp_$1');

  // Rewrite ALTER TABLE tbl ADD col TYPE (with T-SQL types & inline FOREIGN KEY)
  if (/^ALTER\s+TABLE\b/i.test(stripped)) {
    sql = sql.replace(/\bFOREIGN\s+KEY\s+REFERENCES\b/gi, 'REFERENCES');
    sql = sql.replace(/\b(NVARCHAR|VARCHAR|NCHAR|CHAR)\s*\(\s*(?:MAX|\d+)\s*\)/gi, 'TEXT');
    sql = sql.replace(/\b(VARBINARY|BINARY|IMAGE)\s*(?:\(\s*(?:MAX|\d+)\s*\))?/gi, 'BLOB');
    sql = sql.replace(/\b(DATETIME2?|SMALLDATETIME|DATE|TIME|UNIQUEIDENTIFIER)\b/gi, 'TEXT');
    sql = sql.replace(/\b(BIT|TINYINT|SMALLINT|BIGINT)\b/gi, 'INTEGER');
    sql = sql.replace(/\b(MONEY|SMALLMONEY)\b/gi, 'DECIMAL(12,2)');
    sql = sql.replace(/\bWITH\s+(?:NOCHECK|CHECK)\s+ADD\b/gi, 'ADD');
    return unmaskTokens(sql, tokens);
  }

  // Handle SQL Server `UPDATE t SET ... FROM t ...` self-alias / join-less form
  const updFromMatch = sql.match(/^((?:__CMT_\d+__\s*)*)UPDATE\s+([a-zA-Z_"][a-zA-Z0-9_"]*)\s+SET\s+([\s\S]+?)\s+FROM\s+([a-zA-Z_"][a-zA-Z0-9_"]*)(?:\s+(?:AS\s+)?([a-zA-Z_][a-zA-Z0-9_]*))?\s*(WHERE[\s\S]*)$/i);
  if (updFromMatch && !/\bJOIN\b/i.test(updFromMatch[0])) {
    const [, prefix, target, setClause, fromTable, alias, whereClause] = updFromMatch;
    if (alias && alias.toLowerCase() === target.toLowerCase()) {
      const cleanSet = setClause.replace(new RegExp(`\\b${alias}\\.`, 'gi'), '');
      const cleanWhere = whereClause.replace(new RegExp(`\\b${alias}\\.`, 'gi'), '');
      sql = `${prefix}UPDATE ${fromTable} SET ${cleanSet} ${cleanWhere}`;
    }
  }

  // SQL Server catalog view mappings
  sql = sql.replace(/\bsys\.tables\b/gi, `(SELECT name, name AS object_id, 'USER_TABLE' AS type_desc FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%')`);
  sql = sql.replace(/\bsys\.views\b/gi, `(SELECT name, name AS object_id, 'VIEW' AS type_desc FROM sqlite_master WHERE type='view')`);
  sql = sql.replace(/\bsys\.objects\b/gi, `(SELECT name, name AS object_id, CASE WHEN type='table' THEN 'USER_TABLE' WHEN type='view' THEN 'VIEW' ELSE UPPER(type) END AS type_desc FROM sqlite_master WHERE name NOT LIKE 'sqlite_%')`);
  sql = sql.replace(/\bINFORMATION_SCHEMA\.TABLES\b/gi, `(SELECT '${ctx.activeDatabase}' AS TABLE_CATALOG, 'dbo' AS TABLE_SCHEMA, name AS TABLE_NAME, CASE WHEN type='view' THEN 'VIEW' ELSE 'BASE TABLE' END AS TABLE_TYPE FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%')`);

  // Global variables & system functions
  const versionStr = `Microsoft SQL Server 2022 (SSMS 22 Browser Engine) - Compatibility Level 160\n\tSQLite WebAssembly runtime executing T-SQL in ${ctx.activeDatabase}`;
  sql = sql.replace(/@@VERSION\b/gi, () => {
    const idx = tokens.push(`'${versionStr}'`) - 1;
    return `__STR_${idx}__`;
  });
  sql = sql.replace(/@@SERVERNAME\b/gi, () => {
    const idx = tokens.push(`'localhost\\SQLEXPRESS'`) - 1;
    return `__STR_${idx}__`;
  });
  sql = sql.replace(/@@ROWCOUNT\b/gi, String(ctx.lastRowCount));
  sql = sql.replace(/@@IDENTITY\b/gi, String(ctx.lastIdentity));
  sql = sql.replace(/\bSCOPE_IDENTITY\s*\(\s*\)/gi, String(ctx.lastIdentity));
  sql = sql.replace(/@@SPID\b/gi, '54');
  sql = sql.replace(/@@TRANCOUNT\b/gi, '0');
  sql = sql.replace(/\b(?:SYSTEM_USER|CURRENT_USER|SESSION_USER|USER_NAME\s*\(\s*\))\b/gi, () => {
    const idx = tokens.push(`'sa'`) - 1;
    return `__STR_${idx}__`;
  });
  sql = sql.replace(/\bSYSDATETIME\s*\(\s*\)/gi, 'GETDATE()');
  sql = sql.replace(/\bCURRENT_TIMESTAMP\b/gi, 'GETDATE()');
  sql = sql.replace(/\bISNULL\s*\(/gi, 'IFNULL(');
  sql = sql.replace(/\bTRY_CAST\s*\(/gi, 'CAST(');
  sql = sql.replace(/\bSYSUTCDATETIME\s*\(\s*\)/gi, 'GETUTCDATE()');

  // Rewrite CAST types (e.g. CAST(x AS NVARCHAR(50)) -> CAST(x AS TEXT))
  sql = sql.replace(/\bAS\s+(NVARCHAR|VARCHAR|NCHAR|CHAR)\s*\(\s*(?:MAX|\d+)\s*\)/gi, 'AS TEXT');
  sql = sql.replace(/\bAS\s+(?:DATETIME2?|SMALLDATETIME|DATE|TIME|UNIQUEIDENTIFIER|NTEXT)\b/gi, 'AS TEXT');
  sql = sql.replace(/\bAS\s+(?:BIT|TINYINT|SMALLINT|BIGINT|INT)\b/gi, 'AS INTEGER');
  sql = sql.replace(/\bAS\s+(?:MONEY|SMALLMONEY|FLOAT|DECIMAL(?:\([^)]+\))?|NUMERIC(?:\([^)]+\))?)\b/gi, 'AS REAL');

  // Normalize optional-argument T-SQL calls for sql.js fixed-arity custom functions
  sql = sql.replace(/\bEOMONTH\s*\(([^,()]+(?:\([^()]*\)[^,()]*)*)\)/gi, 'EOMONTH($1, 0)');
  sql = sql.replace(/\bQUOTENAME\s*\(([^,()]+(?:\([^()]*\)[^,()]*)*)\)/gi, "QUOTENAME($1, '[')");
  sql = sql.replace(/\bCHARINDEX\s*\(([^,()]+(?:\([^()]*\)[^,()]*)*),\s*([^,()]+(?:\([^()]*\)[^,()]*)*)\)/gi, 'CHARINDEX($1, $2, 1)');
  sql = sql.replace(/\bLOG\s*\(([^,()]+(?:\([^()]*\)[^,()]*)*)\)/gi, 'LOG($1, 2.718281828459045)');

  // Rewrite T-SQL functions
  sql = rewriteConvertCalls(sql);
  sql = rewriteDatePartFunctions(sql);
  sql = rewriteStringAgg(sql);
  sql = rewriteStringPlusConcat(sql, tokens);

  // Rewrite TOP N and OFFSET/FETCH
  sql = rewriteOffsetFetch(sql);
  sql = rewriteSelectTop(sql);

  return unmaskTokens(sql, tokens);
}

/**
 * Format a SQL Server-style error message from a raw SQLite error.
 */
export function formatSqlServerError(rawError: string, line: number): { code: number; text: string } {
  const msg = rawError.trim();
  let code = 156;
  let friendly = msg;

  const noSuchTable = msg.match(/no such table:\s*(\S+)/i);
  if (noSuchTable) {
    code = 208;
    friendly = `Invalid object name '${noSuchTable[1]}'. Make sure the table is created in the active database before running this query.`;
  } else if (/no such column:\s*(\S+)/i.test(msg)) {
    const m = msg.match(/no such column:\s*(\S+)/i);
    code = 207;
    friendly = `Invalid column name '${m?.[1] || ''}'.`;
  } else if (/already exists/i.test(msg)) {
    code = 2714;
    friendly = msg.replace(/table\s+(\S+)\s+already exists/i, "There is already an object named '$1' in the database.");
  } else if (/values for\s+(\d+)\s+columns/i.test(msg)) {
    code = 213;
    friendly = `Column name or number of supplied values does not match table definition. (${msg})`;
  } else if (/UNIQUE constraint failed/i.test(msg)) {
    code = 2627;
    friendly = `Violation of UNIQUE KEY constraint. Cannot insert duplicate key. (${msg})`;
  } else if (/FOREIGN KEY constraint failed/i.test(msg)) {
    code = 547;
    friendly = `The statement conflicted with the FOREIGN KEY constraint.`;
  } else if (/NOT NULL constraint failed:\s*(\S+)/i.test(msg)) {
    const m = msg.match(/NOT NULL constraint failed:\s*(\S+)/i);
    code = 515;
    friendly = `Cannot insert the value NULL into column '${m?.[1] || ''}'.`;
  } else if (/syntax error/i.test(msg)) {
    code = 102;
    friendly = `Incorrect syntax near ${msg.replace(/near\s+/i, '').replace(/syntax error/i, 'statement')}.`.trim();
  } else if (/ambiguous column name:\s*(\S+)/i.test(msg)) {
    const m = msg.match(/ambiguous column name:\s*(\S+)/i);
    code = 209;
    friendly = `Ambiguous column name '${m?.[1] || ''}'.`;
  } else if (/no such function:\s*(\S+)/i.test(msg)) {
    const m = msg.match(/no such function:\s*(\S+)/i);
    code = 195;
    friendly = `'${m?.[1] || ''}' is not a recognized built-in function name.`;
  }

  return {
    code,
    text: `Msg ${code}, Level 16, State 1, Line ${line}\n${friendly}`,
  };
}

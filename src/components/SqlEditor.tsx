import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  toggleLineComment,
} from '@codemirror/commands';
import {
  sql,
  MSSQL,
  SQLNamespace,
} from '@codemirror/lang-sql';
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  highlightSelectionMatches,
  search,
  searchKeymap,
} from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import { DatabaseMeta, ThemeMode } from '../types/sql';

export interface SqlEditorHandle {
  getSelectedOrAllText: () => { text: string; isSelection: boolean };
  focus: () => void;
  goToLine: (line: number) => void;
  insertText: (text: string) => void;
  toggleComment: () => void;
  openSearch: () => void;
}

interface SqlEditorProps {
  value: string;
  onChange: (value: string) => void;
  onExecute: (sqlText: string, isSelection: boolean) => void;
  onFormat?: () => void;
  onCursorChange?: (line: number, col: number) => void;
  theme: ThemeMode;
  activeDbMeta?: DatabaseMeta;
  allDatabases?: DatabaseMeta[];
}

const ssmsDarkHighlight = HighlightStyle.define([
  { tag: t.keyword, color: '#569CD6', fontWeight: '500' },
  { tag: t.controlKeyword, color: '#C586C0', fontWeight: '500' },
  { tag: t.operatorKeyword, color: '#569CD6' },
  { tag: t.string, color: '#CE9178' },
  { tag: t.comment, color: '#6A9955', fontStyle: 'italic' },
  { tag: t.lineComment, color: '#6A9955', fontStyle: 'italic' },
  { tag: t.blockComment, color: '#6A9955', fontStyle: 'italic' },
  { tag: t.number, color: '#B5CEA8' },
  { tag: t.bool, color: '#569CD6' },
  { tag: t.null, color: '#569CD6' },
  { tag: t.typeName, color: '#4EC9B0' },
  { tag: t.function(t.variableName), color: '#DCDCAA' },
  { tag: t.variableName, color: '#9CDCFE' },
  { tag: t.special(t.variableName), color: '#4FC1FF' },
  { tag: t.operator, color: '#D4D4D4' },
  { tag: t.punctuation, color: '#D4D4D4' },
  { tag: t.name, color: '#D4D4D4' },
]);

const ssmsLightHighlight = HighlightStyle.define([
  { tag: t.keyword, color: '#0000FF', fontWeight: '500' },
  { tag: t.controlKeyword, color: '#0000FF', fontWeight: '500' },
  { tag: t.operatorKeyword, color: '#808080' },
  { tag: t.string, color: '#A31515' },
  { tag: t.comment, color: '#008000', fontStyle: 'italic' },
  { tag: t.lineComment, color: '#008000', fontStyle: 'italic' },
  { tag: t.blockComment, color: '#008000', fontStyle: 'italic' },
  { tag: t.number, color: '#098658' },
  { tag: t.bool, color: '#0000FF' },
  { tag: t.null, color: '#808080' },
  { tag: t.typeName, color: '#2B91AF' },
  { tag: t.function(t.variableName), color: '#C71585' },
  { tag: t.variableName, color: '#1B1B1F' },
  { tag: t.special(t.variableName), color: '#0067C0' },
  { tag: t.operator, color: '#808080' },
  { tag: t.punctuation, color: '#333333' },
  { tag: t.name, color: '#1B1B1F' },
]);

function makeEditorTheme(mode: ThemeMode) {
  const isDark = mode === 'dark';
  return EditorView.theme(
    {
      '&': {
        backgroundColor: isDark ? '#1e1e1e' : '#ffffff',
        color: isDark ? '#e4e4e7' : '#1b1b1f',
        height: '100%',
      },
      '.cm-content': {
        caretColor: isDark ? '#ffffff' : '#000000',
        fontFamily: 'var(--font-mono)',
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: isDark ? '#ffffff' : '#000000',
        borderLeftWidth: '1.5px',
      },
      '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
        backgroundColor: isDark ? '#264f78' : '#add6ff',
      },
      '.cm-activeLine': {
        backgroundColor: isDark ? 'rgba(255,255,255,0.035)' : 'rgba(0,103,192,0.045)',
      },
      '.cm-gutters': {
        backgroundColor: isDark ? '#1e1e1e' : '#f8f9fa',
        color: isDark ? '#6e7681' : '#858585',
        borderRight: isDark ? '1px solid #2d2d30' : '1px solid #e4e4e7',
        minWidth: '46px',
      },
      '.cm-activeLineGutter': {
        backgroundColor: isDark ? '#252526' : '#e8f1fa',
        color: isDark ? '#e4e4e7' : '#1b1b1f',
      },
      '.cm-foldGutter .cm-gutterElement': {
        padding: '0 4px',
        color: isDark ? '#71717a' : '#858585',
      },
      '.cm-matchingBracket, .cm-nonmatchingBracket': {
        backgroundColor: isDark ? 'rgba(0, 120, 212, 0.35)' : 'rgba(0, 103, 192, 0.18)',
        outline: isDark ? '1px solid rgba(0, 120, 212, 0.6)' : '1px solid rgba(0, 103, 192, 0.45)',
      },
      '.cm-tooltip': {
        backgroundColor: isDark ? '#252526' : '#ffffff',
        border: isDark ? '1px solid #454545' : '1px solid #d4d4d8',
        color: isDark ? '#e4e4e7' : '#1b1b1f',
        boxShadow: '0 6px 20px rgba(0,0,0,0.28)',
      },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: isDark ? '#094771' : '#0067c0',
        color: '#ffffff',
      },
      '.cm-panels': {
        backgroundColor: isDark ? '#252526' : '#f3f3f3',
        color: isDark ? '#e4e4e7' : '#1b1b1f',
        borderBottom: isDark ? '1px solid #3c3c3c' : '1px solid #d4d4d8',
      },
      '.cm-searchMatch': {
        backgroundColor: isDark ? 'rgba(234, 179, 8, 0.28)' : 'rgba(234, 179, 8, 0.35)',
      },
      '.cm-searchMatch.cm-searchMatch-selected': {
        backgroundColor: isDark ? 'rgba(249, 115, 22, 0.45)' : 'rgba(249, 115, 22, 0.4)',
      },
    },
    { dark: isDark }
  );
}

function buildSqlNamespace(activeDb?: DatabaseMeta): SQLNamespace {
  const ns: Record<string, string[]> = {};
  if (activeDb) {
    for (const tbl of activeDb.tables) {
      const cols = tbl.columns.map((c) => c.name);
      ns[tbl.name] = cols;
      ns[`dbo.${tbl.name}`] = cols;
    }
    for (const vw of activeDb.views) {
      const cols = vw.columns.map((c) => c.name);
      ns[vw.name] = cols;
      ns[`dbo.${vw.name}`] = cols;
    }
  }
  return ns;
}

export const SqlEditor = React.forwardRef<SqlEditorHandle, SqlEditorProps>(
  ({ value, onChange, onExecute, onFormat, onCursorChange, theme, activeDbMeta }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const themeCompartmentRef = useRef(new Compartment());
    const sqlCompartmentRef = useRef(new Compartment());
    const onExecuteRef = useRef(onExecute);
    const onChangeRef = useRef(onChange);
    const onFormatRef = useRef(onFormat);
    const onCursorRef = useRef(onCursorChange);
    const isExternalUpdateRef = useRef(false);

    onExecuteRef.current = onExecute;
    onChangeRef.current = onChange;
    onFormatRef.current = onFormat;
    onCursorRef.current = onCursorChange;

    useImperativeHandle(ref, () => ({
      getSelectedOrAllText: () => {
        const view = viewRef.current;
        if (!view) return { text: '', isSelection: false };
        const sel = view.state.selection.main;
        if (!sel.empty) {
          return { text: view.state.sliceDoc(sel.from, sel.to), isSelection: true };
        }
        return { text: view.state.doc.toString(), isSelection: false };
      },
      focus: () => {
        viewRef.current?.focus();
      },
      goToLine: (lineNum: number) => {
        const view = viewRef.current;
        if (!view) return;
        const clamped = Math.max(1, Math.min(lineNum, view.state.doc.lines));
        const line = view.state.doc.line(clamped);
        view.dispatch({
          selection: { anchor: line.from, head: line.to },
          scrollIntoView: true,
        });
        view.focus();
      },
      insertText: (text: string) => {
        const view = viewRef.current;
        if (!view) return;
        const sel = view.state.selection.main;
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: text },
          selection: { anchor: sel.from + text.length },
        });
        view.focus();
      },
      toggleComment: () => {
        const view = viewRef.current;
        if (view) {
          toggleLineComment(view);
          view.focus();
        }
      },
      openSearch: () => {
        const view = viewRef.current;
        if (!view) return;
        import('@codemirror/search').then(({ openSearchPanel }) => {
          openSearchPanel(view);
        });
      },
    }));

    useEffect(() => {
      if (!containerRef.current) return;

      const execCommand = (view: EditorView) => {
        const sel = view.state.selection.main;
        if (!sel.empty) {
          onExecuteRef.current(view.state.sliceDoc(sel.from, sel.to), true);
        } else {
          onExecuteRef.current(view.state.doc.toString(), false);
        }
        return true;
      };

      const startState = EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          foldGutter(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          autocompletion({ activateOnTyping: true }),
          rectangularSelection(),
          crosshairCursor(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          sqlCompartmentRef.current.of(
            sql({
              dialect: MSSQL,
              schema: buildSqlNamespace(activeDbMeta),
              defaultSchema: 'dbo',
              upperCaseKeywords: false,
            })
          ),
          themeCompartmentRef.current.of([
            makeEditorTheme(theme),
            syntaxHighlighting(theme === 'dark' ? ssmsDarkHighlight : ssmsLightHighlight),
          ]),
          keymap.of([
            { key: 'F5', run: execCommand, preventDefault: true },
            { key: 'Mod-e', run: execCommand, preventDefault: true },
            { key: 'Mod-Shift-f', run: () => { onFormatRef.current?.(); return true; }, preventDefault: true },
            { key: 'Mod-/', run: toggleLineComment, preventDefault: true },
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            indentWithTab,
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !isExternalUpdateRef.current) {
              onChangeRef.current(update.state.doc.toString());
            }
            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head;
              const line = update.state.doc.lineAt(head);
              onCursorRef.current?.(line.number, head - line.from + 1);
            }
          }),
        ],
      });

      const view = new EditorView({
        state: startState,
        parent: containerRef.current,
      });
      viewRef.current = view;

      return () => {
        view.destroy();
        viewRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sync external value changes (e.g., switching tabs)
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      const currentDoc = view.state.doc.toString();
      if (currentDoc !== value) {
        isExternalUpdateRef.current = true;
        view.dispatch({
          changes: { from: 0, to: currentDoc.length, insert: value },
        });
        isExternalUpdateRef.current = false;
      }
    }, [value]);

    // Sync theme changes live
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: themeCompartmentRef.current.reconfigure([
          makeEditorTheme(theme),
          syntaxHighlighting(theme === 'dark' ? ssmsDarkHighlight : ssmsLightHighlight),
        ]),
      });
    }, [theme]);

    // Sync schema autocomplete whenever active DB schema changes
    useEffect(() => {
      const view = viewRef.current;
      if (!view) return;
      view.dispatch({
        effects: sqlCompartmentRef.current.reconfigure(
          sql({
            dialect: MSSQL,
            schema: buildSqlNamespace(activeDbMeta),
            defaultSchema: 'dbo',
            upperCaseKeywords: false,
          })
        ),
      });
    }, [activeDbMeta]);

    return (
      <div
        ref={containerRef}
        className="w-full h-full overflow-hidden"
        style={{ backgroundColor: theme === 'dark' ? '#1e1e1e' : '#ffffff' }}
      />
    );
  }
);

SqlEditor.displayName = 'SqlEditor';

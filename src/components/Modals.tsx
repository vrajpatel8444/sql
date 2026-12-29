import React, { useState } from 'react';
import { Database, Keyboard, RotateCcw, Save, X } from 'lucide-react';

interface NewDatabaseModalProps {
  onClose: () => void;
  onCreate: (name: string) => void;
}

export const NewDatabaseModal: React.FC<NewDatabaseModalProps> = ({ onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('Please enter a database name.');
      return;
    }
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean)) {
      setError('Use letters, numbers, and underscores only (start with a letter or underscore).');
      return;
    }
    onCreate(clean);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <div className="w-full max-w-md bg-[var(--ssms-chrome)] border border-[var(--ssms-border)] rounded shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)]">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ssms-text)]">
            <Database className="w-4 h-4 text-amber-500" />
            <span>New Database</span>
          </div>
          <button onClick={onClose} className="p-1 text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[var(--ssms-text)]">
              Database name
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
              placeholder="e.g. SalesDB"
              className="w-full h-8 px-3 font-code text-[13px] bg-[var(--ssms-surface)] text-[var(--ssms-text)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
            />
            {error && <p className="text-[11.5px] text-[var(--ssms-error)]">{error}</p>}
          </div>

          <div className="text-[11.5px] text-[var(--ssms-text-muted)]">
            Creates a persistent database saved directly in your browser. You can also run{' '}
            <code className="font-code text-[var(--ssms-text)]">CREATE DATABASE Name;</code> in the query editor.
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-[12px] border border-[var(--ssms-border)] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-[12px] font-medium text-white bg-[var(--ssms-accent)] hover:bg-[var(--ssms-accent-hover)] rounded-sm"
            >
              OK
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface SaveScriptModalProps {
  defaultName: string;
  onClose: () => void;
  onSave: (name: string) => void;
}

export const SaveScriptModal: React.FC<SaveScriptModalProps> = ({ defaultName, onClose, onSave }) => {
  const [name, setName] = useState(defaultName);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim() || defaultName;
    onSave(clean.endsWith('.sql') ? clean : `${clean}.sql`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <div className="w-full max-w-md bg-[var(--ssms-chrome)] border border-[var(--ssms-border)] rounded shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)]">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ssms-text)]">
            <Save className="w-4 h-4 text-[var(--ssms-accent)]" />
            <span>Save Query Script</span>
          </div>
          <button onClick={onClose} className="p-1 text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[12px] font-medium text-[var(--ssms-text)]">
              Script filename
            </label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-8 px-3 font-code text-[13px] bg-[var(--ssms-surface)] text-[var(--ssms-text)] border border-[var(--ssms-border)] rounded-sm focus:outline-none focus:border-[var(--ssms-accent)]"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-[12px] border border-[var(--ssms-border)] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-[12px] font-medium text-white bg-[var(--ssms-accent)] hover:bg-[var(--ssms-accent-hover)] rounded-sm"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ShortcutsModalProps {
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  const shortcuts = [
    ['Execute query or selection', 'F5 / Ctrl+E'],
    ['New Query tab', 'Ctrl+N'],
    ['Save Script', 'Ctrl+S'],
    ['Comment / Uncomment line', 'Ctrl+/'],
    ['Format SQL', 'Ctrl+Shift+F'],
    ['Find / Replace', 'Ctrl+F'],
    ['Toggle Object Explorer', 'F8'],
    ['Autocomplete suggestion', 'Ctrl+Space'],
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <div className="w-full max-w-md bg-[var(--ssms-chrome)] border border-[var(--ssms-border)] rounded shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)]">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ssms-text)]">
            <Keyboard className="w-4 h-4 text-[var(--ssms-accent)]" />
            <span>Keyboard Shortcuts</span>
          </div>
          <button onClick={onClose} className="p-1 text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 divide-y divide-[var(--ssms-border-subtle)]">
          {shortcuts.map(([desc, keys]) => (
            <div key={desc} className="flex items-center justify-between py-2 text-[12.5px]">
              <span className="text-[var(--ssms-text)]">{desc}</span>
              <kbd className="px-2 py-0.5 font-code text-[11px] bg-[var(--ssms-surface)] border border-[var(--ssms-border)] rounded-sm text-[var(--ssms-text-muted)]">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
        <div className="flex justify-end px-4 py-3 border-t border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)]">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-[12px] font-medium text-white bg-[var(--ssms-accent)] hover:bg-[var(--ssms-accent-hover)] rounded-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

interface ConfirmResetModalProps {
  onClose: () => void;
  onConfirm: () => void;
}

export const ConfirmResetModal: React.FC<ConfirmResetModalProps> = ({ onClose, onConfirm }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
      <div className="w-full max-w-md bg-[var(--ssms-chrome)] border border-[var(--ssms-border)] rounded shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)]">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ssms-text)]">
            <RotateCcw className="w-4 h-4 text-[var(--ssms-warning)]" />
            <span>Reset Sample Databases</span>
          </div>
          <button onClick={onClose} className="p-1 text-[var(--ssms-text-muted)] hover:text-[var(--ssms-text)]">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 text-[12.5px] text-[var(--ssms-text-muted)] leading-relaxed">
          This restores <span className="font-code text-[var(--ssms-text)]">PracticeDB</span> and{' '}
          <span className="font-code text-[var(--ssms-text)]">UniversityDB</span> to their original tables and rows, and removes any custom databases you created.
        </div>
        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-[var(--ssms-border)] bg-[var(--ssms-surface-alt)]">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 text-[12px] border border-[var(--ssms-border)] rounded-sm hover:bg-[var(--ssms-surface-hover)] text-[var(--ssms-text)]"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="px-4 py-1.5 text-[12px] font-medium text-white bg-[var(--ssms-error)] hover:opacity-90 rounded-sm"
          >
            Reset Databases
          </button>
        </div>
      </div>
    </div>
  );
};

import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

// App-wide replacement for window.confirm. Mount <ConfirmDialogHost /> once
// (App.jsx), then anywhere:
//   if (!(await confirmDialog({ title: 'Delete?', tone: 'danger' }))) return;
let openDialog = null;

export const confirmDialog = ({
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default', // 'default' | 'danger'
} = {}) => new Promise((resolve) => {
  if (!openDialog) {
    // Host not mounted — fall back rather than silently cancelling.
    resolve(window.confirm(message ? `${title}\n\n${message}` : title));
    return;
  }
  openDialog({ title, message, confirmLabel, cancelLabel, tone, resolve });
});

export const ConfirmDialogHost = () => {
  const [dialog, setDialog] = useState(null);

  useEffect(() => {
    openDialog = setDialog;
    return () => { openDialog = null; };
  }, []);

  const close = (result) => {
    dialog?.resolve(result);
    setDialog(null);
  };

  useEffect(() => {
    if (!dialog) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialog]);

  if (!dialog) return null;
  const danger = dialog.tone === 'danger';

  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={() => close(false)} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        className="relative w-full max-w-sm rounded-2xl border border-[#c1e5ff] bg-white p-6 shadow-[0_20px_50px_rgba(7,42,200,0.18)]"
      >
        <div className="flex items-start gap-3">
          <span className={`grid h-10 w-10 shrink-0 place-content-center rounded-full ${danger ? 'bg-rose-100 text-rose-600' : 'bg-[#e3f1fb] text-[#072ac8]'}`}>
            <AlertTriangle size={20} />
          </span>
          <div>
            <h2 id="confirm-dialog-title" className="text-base font-bold text-[#0a2472]">{dialog.title}</h2>
            {dialog.message && <p className="mt-1 text-sm text-[#12344D]/75">{dialog.message}</p>}
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          {/* Destructive dialogs start on Cancel, so a stray Enter is harmless. */}
          <button
            type="button"
            autoFocus={danger}
            onClick={() => close(false)}
            className="h-10 rounded-xl border border-[#9cd5ff] px-5 text-sm font-semibold text-[#12344D] hover:bg-[#f6fbfe]"
          >
            {dialog.cancelLabel}
          </button>
          <button
            type="button"
            autoFocus={!danger}
            onClick={() => close(true)}
            className={`h-10 rounded-xl px-5 text-sm font-semibold text-white ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-[#072ac8] hover:bg-[#0a2472]'}`}
          >
            {dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

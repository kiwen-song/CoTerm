import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

type Props = {
  text: string;
  closing: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function PasteConfirmDialog({ text, closing, onConfirm, onCancel }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    cancelRef.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const normalized = text.replace(/\r\n|\r/g, '\n');
  const lines = normalized.split('\n');
  const preview = lines.slice(0, 12).join('\n') + (lines.length > 12 ? `\n… (+${lines.length - 12} more lines)` : '');

  return (
    <dialog
      ref={dialogRef}
      className="paste-dialog"
      data-state={closing ? 'closing' : 'open'}
      aria-label="Confirm multiline paste"
      onCancel={(e) => {
        e.preventDefault();
        if (!closing) onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.ctrlKey && !closing) {
          e.preventDefault();
          onConfirm();
        }
      }}
      onClick={(e) => {
        if (closing || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onCancel();
      }}
    >
      <div className="paste-content">
        <div className="paste-header">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <h2>Paste {lines.length} lines into terminal?</h2>
            <p>Multi-line text may execute commands immediately ({text.length.toLocaleString()} characters).</p>
          </div>
        </div>
        <pre className="paste-preview">{preview}</pre>
        <div className="paste-actions">
          <button ref={cancelRef} type="button" className="secondary-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary-button" onClick={onConfirm}>
            Paste anyway (Ctrl+Enter)
          </button>
        </div>
      </div>
    </dialog>
  );
}

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

export type ClosingTask = { paneId: string; label: string; detail: string };

export function RenameTabDialog({ name, onSave, onCancel }: {
  name: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(name);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    input.current?.select();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className="tab-dialog" data-state="open" aria-labelledby="rename-tab-title"
      onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <form onSubmit={(e) => { e.preventDefault(); onSave(value.trim()); }}>
        <h2 id="rename-tab-title">Rename tab</h2>
        <label htmlFor="tab-name">Tab name</label>
        <input ref={input} id="tab-name" value={value} maxLength={80} autoComplete="off"
          onChange={(e) => setValue(e.target.value)} />
        <p>Leave empty to use the shell name.</p>
        <div className="tab-dialog-actions">
          <button type="button" className="secondary-button" onClick={onCancel}>Cancel</button>
          <button type="submit" className="primary-button">Save</button>
        </div>
      </form>
    </dialog>
  );
}

export function CloseTasksDialog({ tasks, subject, onConfirm, onCancel }: {
  tasks: ClosingTask[];
  subject: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    cancel.current?.focus();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className="tab-dialog close-tasks-dialog" data-state="open" aria-labelledby="close-tasks-title"
      onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <div className="close-tasks-heading"><AlertTriangle size={18} /><h2 id="close-tasks-title">Close {subject}?</h2></div>
      <p>These terminals still have running tasks or an unconfirmed shell state. Closing will stop them.</p>
      <ul className="close-task-list">
        {tasks.map((task) => <li key={task.paneId}><strong>{task.label}</strong><span>{task.detail}</span></li>)}
      </ul>
      <div className="tab-dialog-actions">
        <button ref={cancel} type="button" className="secondary-button" onClick={onCancel}>Cancel</button>
        <button type="button" className="primary-button" onClick={onConfirm}>Close and stop tasks</button>
      </div>
    </dialog>
  );
}

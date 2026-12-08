import { useEffect, useRef, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowRight, Pencil, X } from 'lucide-react';

type Props = {
  tabId: string;
  x: number;
  y: number;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  canCloseOthers: boolean;
  onRename: () => void;
  onMove: (direction: -1 | 1) => void;
  onClose: () => void;
  onCloseOthers: () => void;
  onCloseRight: () => void;
  onDismiss: () => void;
};

export function TabContextMenu(props: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) props.onDismiss();
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, [props.onDismiss]);
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onDismiss();
      requestAnimationFrame(() => document.getElementById(`tab-${props.tabId}`)?.focus());
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[index]?.focus();
  }
  const run = (action: () => void) => { props.onDismiss(); action(); };
  return (
    <div ref={ref} className="menu-surface tab-context-menu" role="menu" aria-label="Tab actions"
      onKeyDown={keys} style={{ left: Math.max(6, Math.min(props.x, window.innerWidth - 238)), top: Math.max(6, Math.min(props.y, window.innerHeight - 286)) }}>
      <button className="menu-row" role="menuitem" onClick={() => run(props.onRename)}><Pencil /><span>Rename tab</span></button>
      <button className="menu-row" role="menuitem" disabled={!props.canMoveLeft} onClick={() => run(() => props.onMove(-1))}><ArrowLeft /><span>Move tab left</span></button>
      <button className="menu-row" role="menuitem" disabled={!props.canMoveRight} onClick={() => run(() => props.onMove(1))}><ArrowRight /><span>Move tab right</span></button>
      <div className="tab-menu-separator" role="separator" />
      <button className="menu-row" role="menuitem" onClick={() => run(props.onClose)}><X /><span>Close tab</span></button>
      <button className="menu-row" role="menuitem" disabled={!props.canCloseOthers} onClick={() => run(props.onCloseOthers)}><span className="tab-menu-spacer" /><span>Close other tabs</span></button>
      <button className="menu-row" role="menuitem" disabled={!props.canMoveRight} onClick={() => run(props.onCloseRight)}><span className="tab-menu-spacer" /><span>Close tabs to the right</span></button>
    </div>
  );
}

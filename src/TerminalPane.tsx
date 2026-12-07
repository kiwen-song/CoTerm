import { useEffect, useRef, useState } from 'react';
import { Copy, Maximize2, PanelLeft, PanelTop, Terminal as TerminalIcon, X } from 'lucide-react';
import { tabLabel, tabPath, type DesktopInfo, type Tab } from './model';
import { attachTerminal } from './terminal';

type Props = {
  tab: Tab;
  desktop?: DesktopInfo;
  visible: boolean;
  focused: boolean;
  onDirectory: (id: string, cwd: string) => void;
};

export function TerminalPane({ tab, desktop, visible, focused, onDirectory }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof attachTerminal> | null>(null);
  const [exit, setExit] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const terminal = attachTerminal(host.current!, tab.shell, setExit, (cwd) => onDirectory(tab.id, cwd));
    instance.current = terminal;
    return () => { instance.current = null; terminal.dispose(); };
  }, [tab.id, tab.shell, onDirectory, attempt]);
  useEffect(() => {
    if (focused) instance.current?.focus();
  }, [focused, attempt]);

  return (
    <section className="terminal-pane" role="tabpanel" id={`pane-${tab.id}`} aria-labelledby={`tab-${tab.id}`} hidden={!visible}>
      <div className="pane-toolbar">
        <div className="pane-caption">
          <TerminalIcon size={14} />
          <span>{tabLabel(tab, desktop)}</span>
          <span className="path" title={tabPath(tab, desktop)}>{tabPath(tab, desktop)}</span>
        </div>
        <div className="pane-tools">
          {([[PanelLeft, 'Split vertically'], [PanelTop, 'Split horizontally'], [Copy, 'Duplicate pane'],
            [Maximize2, 'Maximize pane'], [X, 'Close pane']] as const).map(([Icon, label]) => (
            <button className="icon-button" title={label} aria-label={label} disabled key={label}><Icon /></button>
          ))}
        </div>
      </div>
      <div className="terminal-host" ref={host} />
      {exit && <div className="exit-status" role="status">
        <span>{exit}</span>
        <button onClick={() => { setExit(''); setAttempt((n) => n + 1); }}>Restart shell</button>
      </div>}
    </section>
  );
}

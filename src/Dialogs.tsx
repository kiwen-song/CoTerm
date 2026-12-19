import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { CommandDef } from './commands';
import type { TerminalFontConfig } from './fonts';
import type { AppConfig, Appearance, DesktopInfo, TerminalSettings } from './model';
import { SettingsDialog } from './SettingsDialog';

export type DialogKind = 'settings' | 'about';

type Props = {
  kind: DialogKind;
  closing: boolean;
  desktop?: DesktopInfo;
  config: AppConfig;
  commands: CommandDef[];
  onDefaultProfile: (profileId: string) => void;
  onAppearance: (patch: Partial<Appearance>) => void;
  onTerminal: (patch: Partial<TerminalSettings>) => void;
  onTerminalFont: (patch: Partial<TerminalFontConfig>) => void;
  onReplaceConfig: (next: AppConfig) => void;
  onResetDefaults: () => void;
  onNew: (profileId: string) => void;
  onClose: () => void;
};

export function Dialogs({
  kind,
  closing,
  desktop,
  config,
  commands,
  onDefaultProfile,
  onAppearance,
  onTerminal,
  onTerminalFont,
  onReplaceConfig,
  onResetDefaults,
  onNew,
  onClose,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const settings = kind === 'settings';

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    if (!settings) dialog.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [settings]);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={settings ? 'settings-dialog' : 'about-dialog'}
      data-state={closing ? 'closing' : 'open'}
      aria-label={settings ? 'Settings' : 'About CoTerm'}
      onCancel={(e) => {
        e.preventDefault();
        if (!closing) onClose();
      }}
      onClick={(e) => {
        if (closing || e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) onClose();
      }}
    >
      <button className="icon-button dialog-close" aria-label="Close dialog" onClick={onClose}>
        <X />
      </button>
      {settings ? (
        <SettingsDialog
          desktop={desktop}
          config={config}
          commands={commands}
          onDefaultProfile={onDefaultProfile}
          onAppearance={onAppearance}
          onTerminal={onTerminal}
          onTerminalFont={onTerminalFont}
          onReplaceConfig={onReplaceConfig}
          onResetDefaults={onResetDefaults}
          onNew={onNew}
        />
      ) : (
        <div className="about-content">
          <img src="/coterm.png" alt="" className="about-mark" draggable={false} />
          <h1>CoTerm</h1>
          <p className="about-version">Version {desktop?.version ?? '0.1.0'}</p>
          <p>Windows desktop</p>
          <p className="about-detail">PowerShell, Command Prompt, Git Bash, and WSL via ConPTY</p>
        </div>
      )}
    </dialog>
  );
}

export type CommandCategory = 'Tab' | 'Pane' | 'Edit' | 'View' | 'App';

export type CommandDef = {
  id: string;
  label: string;
  category: CommandCategory;
  shortcut?: string;
  keywords?: string;
  disabled?: boolean;
  run: () => void;
};

export type CommandActions = {
  newTab: () => void;
  closeTab: () => void;
  renameTab: () => void;
  closeOtherTabs: () => void;
  closeTabsToRight: () => void;
  moveTabLeft: () => void;
  moveTabRight: () => void;
  canMoveTabLeft: boolean;
  canMoveTabRight: boolean;
  nextTab: () => void;
  prevTab: () => void;
  splitVertical: () => void;
  splitHorizontal: () => void;
  splitLeft: () => void;
  splitTop: () => void;
  duplicatePane: () => void;
  toggleMaximizePane: () => void;
  balanceSplits: () => void;
  toggleFloatPane: () => void;
  newFloatingPane: () => void;
  minimizeFloatingPane: () => void;
  minimizeAllFloatingPanes: () => void;
  movePaneToTab: () => void;
  renamePane: () => void;
  closePane: () => void;
  closeOtherPanes: () => void;
  focusLeft: () => void;
  focusRight: () => void;
  focusUp: () => void;
  focusDown: () => void;
  movePaneLeft: () => void;
  movePaneRight: () => void;
  movePaneUp: () => void;
  movePaneDown: () => void;
  goToAnything: () => void;
  goToTab: () => void;
  goToFolder: () => void;
  insertPath: () => void;
  goToFavorite: () => void;
  toggleFavoriteFolder: () => void;
  navigateBack: () => void;
  navigateForward: () => void;
  canNavigateBack: boolean;
  canNavigateForward: boolean;
  hasCurrentFolder: boolean;
  isCurrentFolderFavorite: boolean;
  copy: () => void;
  paste: () => void;
  selectAll: () => void;
  find: () => void;
  clearBuffer: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  zoomReset: () => void;
  showActivity: () => void;
  viewActivityModal: () => void;
  toggleSidebar: () => void;
  markPaneUnread: () => void;
  openSettings: () => void;
  openAbout: () => void;
  closeWindow: () => void;
  canSplitOrClosePane: boolean;
  isMaximizedPane: boolean;
  isFloatingPane: boolean;
  canFloatPane: boolean;
  hasFloatingPanes: boolean;
  hasMultiplePanes: boolean;
  hasMultipleTiledPanes: boolean;
  hasMultipleTabs: boolean;
};

export function buildCommands(actions: CommandActions): CommandDef[] {
  return [
    {
      id: 'tab.new',
      label: 'New Tab',
      category: 'Tab',
      shortcut: 'Ctrl+Shift+T',
      keywords: 'open create terminal',
      run: actions.newTab,
    },
    {
      id: 'tab.close',
      label: 'Close Tab',
      category: 'Tab',
      shortcut: 'Ctrl+Shift+W',
      run: actions.closeTab,
    },
    {
      id: 'tab.next',
      label: 'Next Tab',
      category: 'Tab',
      shortcut: 'Ctrl+Tab',
      disabled: !actions.hasMultipleTabs,
      run: actions.nextTab,
    },
    { id: 'tab.rename', label: 'Rename Tab', category: 'Tab', shortcut: 'Ctrl+Shift+R', run: actions.renameTab },
    { id: 'tab.moveLeft', label: 'Move Tab Left', category: 'Tab', shortcut: 'Ctrl+Shift+PageUp', disabled: !actions.canMoveTabLeft, run: actions.moveTabLeft },
    { id: 'tab.moveRight', label: 'Move Tab Right', category: 'Tab', shortcut: 'Ctrl+Shift+PageDown', disabled: !actions.canMoveTabRight, run: actions.moveTabRight },
    { id: 'tab.closeOthers', label: 'Close Other Tabs', category: 'Tab', disabled: !actions.hasMultipleTabs, run: actions.closeOtherTabs },
    { id: 'tab.closeRight', label: 'Close Tabs to the Right', category: 'Tab', disabled: !actions.canMoveTabRight, run: actions.closeTabsToRight },
    {
      id: 'tab.prev',
      label: 'Previous Tab',
      category: 'Tab',
      shortcut: 'Ctrl+Shift+Tab',
      disabled: !actions.hasMultipleTabs,
      run: actions.prevTab,
    },
    {
      id: 'pane.splitVertical',
      label: 'Split Right',
      category: 'Pane',
      shortcut: 'Ctrl+Shift+E',
      keywords: 'vertical side by side',
      run: actions.splitVertical,
    },
    {
      id: 'pane.splitHorizontal',
      label: 'Split Down',
      category: 'Pane',
      shortcut: 'Ctrl+Shift+O',
      keywords: 'horizontal top bottom stack',
      run: actions.splitHorizontal,
    },
    {
      id: 'pane.splitLeft',
      label: 'Split Left',
      category: 'Pane',
      keywords: 'vertical left',
      run: actions.splitLeft,
    },
    {
      id: 'pane.splitTop',
      label: 'Split Top',
      category: 'Pane',
      keywords: 'horizontal up top',
      run: actions.splitTop,
    },
    {
      id: 'pane.duplicate',
      label: 'Duplicate Pane (Same Directory)',
      category: 'Pane',
      shortcut: 'Ctrl+Shift+D',
      keywords: 'clone cwd directory',
      run: actions.duplicatePane,
    },
    {
      id: 'pane.maximize',
      label: actions.isMaximizedPane ? 'Restore Pane Size' : 'Maximize Pane',
      category: 'Pane',
      shortcut: 'Ctrl+Shift+Z',
      disabled: (!actions.hasMultipleTiledPanes && !actions.isMaximizedPane) || actions.isFloatingPane,
      run: actions.toggleMaximizePane,
    },
    {
      id: 'pane.balance',
      label: 'Balance Splits',
      category: 'Pane',
      keywords: 'equalize evenly distribute resize layout',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.balanceSplits,
    },
    {
      id: 'pane.float',
      label: actions.isFloatingPane ? 'Dock Pane' : 'Float Pane',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Enter',
      keywords: 'floating window overlay detach',
      disabled: !actions.canFloatPane && !actions.isFloatingPane,
      run: actions.toggleFloatPane,
    },
    {
      id: 'pane.newFloating',
      label: 'New Floating Pane',
      category: 'Pane',
      keywords: 'scratchpad popup floating',
      run: actions.newFloatingPane,
    },
    {
      id: 'pane.minimizeFloating',
      label: 'Minimize Floating Window',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+M',
      disabled: !actions.isFloatingPane,
      run: actions.minimizeFloatingPane,
    },
    {
      id: 'pane.minimizeAllFloating',
      label: 'Minimize Floating Windows',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Shift+Enter',
      disabled: !actions.hasFloatingPanes,
      run: actions.minimizeAllFloatingPanes,
    },
    {
      id: 'pane.moveToTab',
      label: 'Move Pane to Tab…',
      category: 'Pane',
      keywords: 'move send other tab',
      disabled: !actions.hasMultipleTabs,
      run: actions.movePaneToTab,
    },
    {
      id: 'pane.rename',
      label: 'Rename Pane…',
      category: 'Pane',
      keywords: 'title custom name',
      disabled: !actions.canSplitOrClosePane,
      run: actions.renamePane,
    },
    {
      id: 'pane.close',
      label: 'Close Pane',
      category: 'Pane',
      disabled: !actions.canSplitOrClosePane,
      run: actions.closePane,
    },
    {
      id: 'pane.closeOthers',
      label: 'Close Other Panes',
      category: 'Pane',
      disabled: !actions.hasMultiplePanes,
      run: actions.closeOtherPanes,
    },
    {
      id: 'pane.focusLeft',
      label: 'Focus Pane Left',
      category: 'Pane',
      shortcut: 'Alt+Left',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.focusLeft,
    },
    {
      id: 'pane.focusRight',
      label: 'Focus Pane Right',
      category: 'Pane',
      shortcut: 'Alt+Right',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.focusRight,
    },
    {
      id: 'pane.focusUp',
      label: 'Focus Pane Up',
      category: 'Pane',
      shortcut: 'Alt+Up',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.focusUp,
    },
    {
      id: 'pane.focusDown',
      label: 'Focus Pane Down',
      category: 'Pane',
      shortcut: 'Alt+Down',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.focusDown,
    },
    {
      id: 'pane.moveLeft',
      label: 'Move Pane Left',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Shift+Left',
      keywords: 'swap rearrange',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.movePaneLeft,
    },
    {
      id: 'pane.moveRight',
      label: 'Move Pane Right',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Shift+Right',
      keywords: 'swap rearrange',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.movePaneRight,
    },
    {
      id: 'pane.moveUp',
      label: 'Move Pane Up',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Shift+Up',
      keywords: 'swap rearrange',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.movePaneUp,
    },
    {
      id: 'nav.goToAnything',
      label: 'Go To Anything…',
      category: 'Tab',
      shortcut: 'Ctrl+P',
      keywords: 'quick open jump tab folder favorite',
      run: actions.goToAnything,
    },
    {
      id: 'nav.goToTab',
      label: 'Go to Tab…',
      category: 'Tab',
      keywords: 'switch jump tab',
      run: actions.goToTab,
    },
    {
      id: 'nav.goToFolder',
      label: 'Go to Folder…',
      category: 'Pane',
      shortcut: 'Ctrl+Shift+G',
      keywords: 'cd directory folder navigate',
      disabled: !actions.canSplitOrClosePane,
      run: actions.goToFolder,
    },
    {
      id: 'nav.insertPath',
      label: 'Insert Path…',
      category: 'Edit',
      shortcut: 'Ctrl+Shift+I',
      keywords: 'file path paste insert',
      disabled: !actions.canSplitOrClosePane,
      run: actions.insertPath,
    },
    {
      id: 'nav.goToFavorite',
      label: 'Go to Favorite…',
      category: 'Pane',
      shortcut: 'Ctrl+G',
      keywords: 'bookmark folder favorite cd',
      run: actions.goToFavorite,
    },
    {
      id: 'nav.toggleFavorite',
      label: actions.isCurrentFolderFavorite ? 'Unfavorite Current Folder' : 'Favorite Current Folder',
      category: 'Pane',
      keywords: 'bookmark star folder favorite',
      disabled: !actions.canSplitOrClosePane || !actions.hasCurrentFolder,
      run: actions.toggleFavoriteFolder,
    },
    {
      id: 'nav.back',
      label: 'Navigate Back',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Shift+[',
      keywords: 'history previous pane tab',
      disabled: !actions.canNavigateBack,
      run: actions.navigateBack,
    },
    {
      id: 'nav.forward',
      label: 'Navigate Forward',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Shift+]',
      keywords: 'history next pane tab',
      disabled: !actions.canNavigateForward,
      run: actions.navigateForward,
    },
    {
      id: 'pane.moveDown',
      label: 'Move Pane Down',
      category: 'Pane',
      shortcut: 'Ctrl+Alt+Shift+Down',
      keywords: 'swap rearrange',
      disabled: !actions.hasMultipleTiledPanes,
      run: actions.movePaneDown,
    },
    {
      id: 'edit.copy',
      label: 'Copy Selection',
      category: 'Edit',
      shortcut: 'Ctrl+Shift+C',
      run: actions.copy,
    },
    {
      id: 'edit.paste',
      label: 'Paste',
      category: 'Edit',
      shortcut: 'Ctrl+Shift+V',
      run: actions.paste,
    },
    {
      id: 'edit.selectAll',
      label: 'Select All',
      category: 'Edit',
      shortcut: 'Ctrl+Shift+A',
      run: actions.selectAll,
    },
    {
      id: 'edit.find',
      label: 'Find in Terminal…',
      category: 'Edit',
      shortcut: 'Ctrl+Shift+F',
      keywords: 'search grep',
      run: actions.find,
    },
    {
      id: 'edit.clear',
      label: 'Clear Terminal Buffer',
      category: 'Edit',
      keywords: 'cls reset scrollback',
      run: actions.clearBuffer,
    },
    {
      id: 'view.zoomIn',
      label: 'Increase Font Size',
      category: 'View',
      shortcut: 'Ctrl+=',
      run: actions.zoomIn,
    },
    {
      id: 'view.zoomOut',
      label: 'Decrease Font Size',
      category: 'View',
      shortcut: 'Ctrl+-',
      run: actions.zoomOut,
    },
    {
      id: 'view.zoomReset',
      label: 'Reset Font Size',
      category: 'View',
      shortcut: 'Ctrl+0',
      run: actions.zoomReset,
    },
    {
      id: 'view.activity',
      label: 'Show Activity',
      category: 'View',
      shortcut: 'Ctrl+.',
      keywords: 'activity working blocked failed done attention toggle',
      run: actions.showActivity,
    },
    {
      id: 'pane.viewActivity',
      label: 'View Activity…',
      category: 'Pane',
      keywords: 'activity working blocked failed done programs status',
      run: actions.viewActivityModal,
    },
    {
      id: 'view.sidebar',
      label: 'Toggle Sidebar',
      category: 'View',
      shortcut: 'Ctrl+/',
      keywords: 'collapse expand hide show tabs left',
      run: actions.toggleSidebar,
    },
    {
      id: 'pane.markUnread',
      label: 'Mark Pane Unread',
      category: 'Pane',
      keywords: 'unread attention badge',
      run: actions.markPaneUnread,
    },
    {
      id: 'app.settings',
      label: 'Settings…',
      category: 'App',
      shortcut: 'Ctrl+,',
      keywords: 'preferences theme font shell',
      run: actions.openSettings,
    },
    {
      id: 'app.about',
      label: 'About CoTerm',
      category: 'App',
      shortcut: 'F1',
      run: actions.openAbout,
    },
    {
      id: 'app.closeWindow',
      label: 'Close Window',
      category: 'App',
      shortcut: 'Alt+F4',
      run: actions.closeWindow,
    },
  ];
}

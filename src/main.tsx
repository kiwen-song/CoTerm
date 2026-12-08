import { isTauri } from '@tauri-apps/api/core';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyAppearanceAttrs, readConfig } from './model';
import './style.css';

applyAppearanceAttrs(readConfig().appearance, isTauri() ? 'tauri' : 'web');

createRoot(document.getElementById('root')!).render(<App />);

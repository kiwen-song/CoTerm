import { isTauri } from '@tauri-apps/api/core';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyAppAppearance, readConfig } from './model';
import './style.css';

applyAppAppearance(readConfig(), isTauri() ? 'tauri' : 'web');

createRoot(document.getElementById('root')!).render(<App />);

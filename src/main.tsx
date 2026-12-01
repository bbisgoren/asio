import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installBrowserDemoBridgeIfNeeded } from './data/demoData';
import './index.css';
import { useAppStore } from './store/useAppStore';

installBrowserDemoBridgeIfNeeded();
void useAppStore.getState().init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

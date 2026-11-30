import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { PontAppMac } from './components/PontAppMac';
import { ErreurEcran } from './components/ErreurEcran';
import { surveillerLesMorceaux } from './lib/rechargement';
import './index.css';
import { lireTheme, poserTheme } from './components/charte';

// Le thème choisi se pose avant le premier rendu, sans quoi la page clignote.
poserTheme(lireTheme());

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

surveillerLesMorceaux();
const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    {/* La page du pont de l'app Mac vit à part : elle n'a besoin de rien de la console (SPEC §17.2). */}
    <ErreurEcran>{window.location.pathname === '/app-mac' ? <PontAppMac /> : <App />}</ErreurEcran>
  </React.StrictMode>
);

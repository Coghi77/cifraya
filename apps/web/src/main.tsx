import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import { startMetaPixel } from './metaPixel';

startMetaPixel();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <React.Suspense fallback={<main className="coming-soon-screen"><p>Cargando…</p></main>}><App /></React.Suspense>
  </React.StrictMode>,
);

import './brand.css';
import './raffle-theme.css';
import './admin-theme.css';
import './surfaces.css';
import './battle-controls.css';

import './podium.css';
import './prize-carousel.css';

import './conversion.css';

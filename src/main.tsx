import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './app/App';
import './ui/product.css';
import './ui/access.css';
import './ui/personal.css';
import './ui/capabilities.css';
import './ui/branding.css';
import './ui/lobby.css';
import './ui/theme.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter><App /></BrowserRouter>
  </React.StrictMode>,
);

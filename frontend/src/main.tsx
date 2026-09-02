import React from 'react';
import ReactDOM from 'react-dom/client';
import 'highlight.js/styles/github.css';
import './styles/global.css';
import App from './app/App';
import { enableMocking } from './mocks';

enableMocking().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});

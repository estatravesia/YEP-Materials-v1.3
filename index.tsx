import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Register Service Worker for PWA functionality with enhanced error handling
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // Service Workers require HTTPS or localhost
    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const isSecure = window.location.protocol === 'https:';

    if (!isLocalhost && !isSecure) {
      console.debug('Service Worker registration skipped: Not a secure context.');
      return;
    }

    try {
      // Determine the correct path for the service worker relative to the current page.
      // We use a try-catch because in some sandboxed environments (like iframes), 
      // window.location.href can be 'about:srcdoc' which is not a valid base for the URL constructor.
      let swUrl: string;
      try {
        swUrl = new URL('./service-worker.js', window.location.href).href;
        
        // Safety check: ensure the resolved URL matches the current origin
        if (new URL(swUrl).origin !== window.location.origin) {
          console.warn('Service Worker origin mismatch. Falling back to relative path.');
          swUrl = './service-worker.js';
        }
      } catch (urlError) {
        // Fallback to simple relative path if URL construction fails
        swUrl = './service-worker.js';
      }

      navigator.serviceWorker.register(swUrl)
        .then((registration) => {
          console.log('SW registered successfully:', registration.scope);
        })
        .catch((error) => {
          // Log the error but don't break the app functionality
          console.debug('SW registration failed (this is expected in some development environments):', error.message);
        });
    } catch (err) {
      // Final catch-all to prevent any SW-related failure from crashing the main UI thread
      console.debug('Service Worker initialization error suppressed:', err);
    }
  });
}

import { render } from 'preact';
import './styles.css';
import { DEMO } from './demo/demo';
import { App } from './ui/app';

// The service worker keeps the app itself on the device, so it opens with no signal (public/sw.js).
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
if (DEMO) await (await import('./demo/start')).startDemo();
render(<App />, document.getElementById('app')!);

import { render } from 'preact';
import './styles.css';
import { App } from './ui/app';

// The service worker keeps the app itself on the device, so it opens with no signal (public/sw.js).
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
render(<App />, document.getElementById('app')!);

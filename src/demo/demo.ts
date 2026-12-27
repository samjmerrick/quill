// Whether this build is the demo that runs in the browser alone (npm run build:demo, docs/hosting.md). Any other build
// has nothing of src/demo/ in it.
export const DEMO = import.meta.env.MODE === 'demo';
/** Where "Get Quill" leads: VITE_GET_QUILL when it's built. */
export const GET_QUILL: string = import.meta.env.VITE_GET_QUILL || 'https://github.com/samjmerrick/quill';

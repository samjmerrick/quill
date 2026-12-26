// What the sign-in (session/) needs to know about Quill. The server's own settings are environment variables.
module.exports = {
  appName: 'Quill',
  tagline: 'Your notes in Markdown, the same on every device',
  cookieName: 'quill_session',
  icon: '/icon.svg?v=2',
  touchIcon: '/icon-180.png?v=2',
  manifest: '/manifest.webmanifest',
  accountRows: ({ user }) => [{ title: 'Connected agents', value: require(`${__hooks}/lib/agents.js`).count($app, user), href: '/auth/agents' }],
  removeNote: 'Their private notes and files are deleted too. Notes in workspaces stay.',
  theme: { // src/styles.css
    light: { bg: '#f6f6f5', card: '#ffffff', ink: '#1d1d1c', muted: '#6b6b69', line: '#d6d6d3', accent: '#1d1d1c', 'on-accent': '#ffffff' },
    dark: { bg: '#191919', card: '#232323', ink: '#d6d6d6', muted: '#a0a0a0', line: '#3d3d3d', accent: '#d6d6d6', 'on-accent': '#1e1e1e' },
  },
  // A device clears merged changes away one request each, hundreds in a row, so the API's own limit is only for floods.
  rateLimits: [
    { label: '*:auth', maxRequests: 2, duration: 3 },
    { label: '/api/', maxRequests: 5000, duration: 10 },
    { label: '/auth/', maxRequests: 100, duration: 10 },
  ],
};

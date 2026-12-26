module.exports = {
  appName: 'Test app', cookieName: 'test', limits: JSON.parse($os.getenv('TEST_LIMITS') || '{}'), roles: ['owner', 'editor', 'member'],
  accountPage: { off: false, app: 'app' }[$os.getenv('TEST_ACCOUNT_PAGE')] ?? true, removeNote: 'Their <notes> go too.',
  accountRows: ({ user }) => [{ title: 'Your notes', value: $app.countRecords('notes', $dbx.hashExp({ user: user.id })), href: '/auth/notes' }],
};

module.exports = {
  appName: 'Test app', cookieName: 'test', limits: JSON.parse($os.getenv('TEST_LIMITS') || '{}'), roles: ['owner', 'editor', 'member'],
  accountPage: $os.getenv('TEST_ACCOUNT_PAGE') !== 'off', removeNote: 'Their <notes> go too.',
  accountRows: ({ user }) => [{ title: 'Your notes', value: $app.countRecords('notes', $dbx.hashExp({ user: user.id })), href: '/auth/notes' }],
};

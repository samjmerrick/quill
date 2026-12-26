const { accountScreen, redirect, json, Problem } = require(`${__hooks}/session/lib/routes.js`);
exports.screen = (e) => accountScreen(e, ({ user, form, asData, ui: { screen, group, row, codeRow } }) => {
  const mine = () => $app.findRecordsByFilter('notes', 'user = {:user}', 'text', 0, 0, { user: user.id });
  if (form) {
    const note = mine().find((n) => n.id === form('id'));
    if (!note) throw new Problem('There is no such note.', { status: 404 });
    $app.delete(note);
    return redirect('/auth/notes');
  }
  if (asData) return json(200, { notes: mine().map((n) => n.getString('text')) });
  return screen('Your notes', `${group(mine().map((n) => row({
    title: n.getString('text'), strong: true, sub: 'A note',
    action: '/auth/notes', fields: { id: n.id }, button: 'Remove', label: `Remove ${n.getString('text')}`, tone: 'red',
  })))}
${group([codeRow('a <code>')], { after: 'That is all <of> them.' })}`, { back: { href: '/auth/account', to: 'Account' } });
});

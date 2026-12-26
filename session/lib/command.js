// The owner's jobs as a command, for when nobody can sign in: pocketbase people <command>
const people = require('./people.js');
const { settings } = require('./settings.js');
const { prepare } = require('./start.js');
const { Problem } = require('./util.js');

const HELP = `Commands:
  list                          everyone with an account
  add <email> [role] [name]     add a person and print a one-time link to set their password
  link <email>                  print a one-time link to set a new password
  role <email> <role>           change someone's role
  sign-out <email>              end all of someone's sign-ins
  remove <email>                remove someone's account and everything of theirs`;

/** Run one command. Returns the exit code. */
function run([command, email, ...rest], print) {
  const { roles } = settings();
  const person = () => {
    const found = email && people.byEmail($app, email);
    if (!found) throw new Problem(email ? `Nobody here has the address ${email}.` : 'Which email address?');
    return found;
  };
  const printLink = (user) => {
    const { url, until } = people.passwordLink($app, user);
    print(`${url}\nWorks once, until ${until} UTC.`);
  };
  try {
    prepare($app);
    switch (command) {
      case 'list':
        for (const p of people.list($app)) print([p.email, p.role, p.name, p.lacks && `(${p.lacks.toLowerCase()})`].filter(Boolean).join('  '));
        return 0;
      case 'add': {
        // The first person must be an owner, or nobody could manage the rest.
        const first = !people.count($app);
        const role = rest[0] ?? (first ? roles[0] : roles[roles.length - 1]);
        if (first && role !== roles[0]) throw new Problem(`The first account must be ${roles[0]}.`);
        printLink(people.add($app, { email, role, name: rest.slice(1).join(' ') }));
        return 0;
      }
      case 'link': printLink(person()); return 0;
      case 'role': people.setRole($app, person(), rest[0]); print('Done.'); return 0;
      case 'sign-out': people.endSignIns($app, person()); print('Done.'); return 0;
      case 'remove': people.remove($app, person()); print('Removed.'); return 0;
      default: print(HELP); return command && command !== 'help' ? 1 : 0;
    }
  } catch (err) {
    print(err.message ?? String(err));
    return 1;
  }
}

module.exports = { run };

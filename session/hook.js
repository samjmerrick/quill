// Sign-in for small self-hosted PocketBase apps. See README.md. An app's own *.pb.js file loads this with
//   require(`${__hooks}/session/hook.js`)
// PocketBase runs every handler on its own, without the variables around it, so each one loads what it needs.

// Before anything is served: check the settings, close what isn't used, and print the setup code on a new database.
// PocketBase leaves onServe out of what hooks get, but not out of $app. This runs once, before any handler can.
$app.onServe().bindFunc((e) => {
  require(`${__hooks}/session/lib/start.js`).start(e);
  return e.next();
});

// Every request. It has to come before PocketBase looks for a sign-in (-1020) and counts requests (-1000).
routerUse(new Middleware((e) => require(`${__hooks}/session/lib/request.js`).handle(e), -1025, 'session'));

// The parts of a batch may carry headers of their own. The visitor's address isn't theirs to choose.
onBatchRequest((e) => {
  const { ADDRESS_HEADER } = require(`${__hooks}/session/lib/request.js`);
  for (const part of e.batch) {
    for (const name of Object.keys(part.headers ?? {})) if (name.toLowerCase() === ADDRESS_HEADER.toLowerCase()) delete part.headers[name];
  }
  e.next();
});

routerAdd('GET', '/auth/{path...}', (e) => require(`${__hooks}/session/lib/routes.js`).handle(e), $apis.bodyLimit(10000));
routerAdd('POST', '/auth/{path...}', (e) => require(`${__hooks}/session/lib/routes.js`).handle(e), $apis.bodyLimit(10000));

$app.rootCmd.addCommand(new Command({
  use: 'people',
  short: 'Add people, make password links and change roles',
  run: (cmd, args) => {
    const print = (text) => cmd.outOrStdout().write(toBytes(`${text}\n`)); // console.log would add the time
    $os.exit(require(`${__hooks}/session/lib/command.js`).run(args, print));
  },
}));

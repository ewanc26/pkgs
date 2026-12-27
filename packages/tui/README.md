# @ewanc26/tui

The [Ink](https://github.com/vadimdemedes/ink) terminal interface shared by the
pkgs command-line importers: menus, text and password fields, confirmations,
progress with time left, and a countdown for rate-limit waits.

It does not take over a program. Logging through `console` keeps working and is
printed above the live area.

For a companion full-screen command, pass `fullScreen: true` to `createTui` or
`startTui`. It draws on the terminal's alternate screen and restores the previous
one on closing, on exit, on Ctrl+C and on an uncaught error. Lists too long for
the terminal scroll and say how many entries are above and below.

In full screen, `title` adds a heading, and `console` output fills a log above the
prompt that PgUp and PgDn scroll (Fn+↑ and Fn+↓ on a Mac laptop). On closing, the
log is printed to the previous screen, so results are not lost; the newest 10,000
lines are kept. It is not printed if a signal such as SIGTERM ends the process.
Text written straight to `process.stdout` bypasses the log and spoils the screen.

```ts
import { shouldUseTui } from '@ewanc26/tui/detect';

if (shouldUseTui()) {
  const { createTui } = await import('@ewanc26/tui');
  const tui = createTui({ onInterrupt: () => process.emit('SIGINT', 'SIGINT') });
  const target = await tui.select('Import to', [{ value: 'grain', label: 'Grain' }]);
  if (await tui.confirm(`Import to ${target}?`)) tui.progress({ label: 'Importing', done: 0, total: 10 });
  await tui.close(); // the process stays open until this is called
}
```

`shouldUseTui` is false for pipes, CI, `TERM=dumb`, `--no-tui` and
`--non-interactive`, and importing it does not load Ink or React.

Requires Node 22 or later.

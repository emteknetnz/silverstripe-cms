# cms

This module is the page and site tree admin. Its old JavaScript is replaced by the rebuilt screens. It is part of the Silverstripe CMS 7 admin rebuild: React over a REST JSON API, in strict TypeScript.

## Where the new code lives

`client/src/**/*.ts(x)`; PHP in `code/` with tests in `tests/php/`; Vitest tests in `client/src/**/tests/*.test.ts(x)`.

## Old code that remains

No `.js`, `.jsx` or `.scss` file is left in `client/src/`. `client/lang/*.js` are the translation files generated from `client/lang/src/`.

## Skills

Load the `js` skill before editing TypeScript or JavaScript, the `css` skill before editing styles, and the `php` and `phpunit` skills for PHP.

## Commands

Run commands as the root `CLAUDE.md` gives them; start with `node jig/bin/gate.mjs fast`.

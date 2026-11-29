# Contributing to SingSpree

Thanks for wanting to help! This repository is the app you see at [singspree.com](https://singspree.com). The backend (parties, songs, accounts) is not public, but you don't need it: the dev server can use the live site's API.

## Run it

You need [Bun](https://bun.sh) and a browser.

```sh
bun install
bun run dev:live
```

Then open http://localhost:3003. That is your copy of the app with singspree.com's songs behind it, and it updates as you save.

It talks to the real site, so a few things to know:

- **Parties you start are real parties** on singspree.com. Sing as much as you like, but please run no scripts or load tests against it.
- **Sign in with an e-mail code or a password.** Passkeys and Google sign-in belong to singspree.com and don't work on localhost.
- **Use `localhost`, not your computer's address in the network.** Browsers give the microphone and the party's cookie to secure pages only, so a phone that opens the dev server over Wi-Fi cannot join. A second browser window on the same computer can.

## What you can change

Everything in this repository: the pages, the note highway, pitch detection, the translations, the look.

Some changes need the backend too: a new API route, a new message between a party's devices, anything that is stored. Open an issue for those and say what you need, as that half has to come from us.

For anything bigger than a fix, an issue first is a good idea anyway, so we agree on the direction before you put work in.

## Before you open a pull request

```sh
bun run typecheck
bun run test
```

Both run on every pull request too, along with the build. A few tests listen to recordings that are not in the repository; they are skipped on your machine.

The end-to-end tests in `e2e/` expect a backend on the same machine, so leave them out.

## Translations

The interface texts are in `src/i18n/locales/`, one file per language, with `en.json` as the original. Corrections from native speakers are very welcome.

## License

The code is licensed under [AGPL-3.0-or-later](LICENSE).

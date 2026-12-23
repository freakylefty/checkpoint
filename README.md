# Checkpoint

Checkpoint is a local, two-player chess sandbox for experimenting with house
rules. Share one screen, take turns, and see how a new rule reshapes a game.

## House rules

- **Blink** — While not in check, the king can swap with a safe friendly piece.
  It cannot capture or move to an empty square. A pawn Blinked onto its
  promotion rank must promote; pawns cannot finish on their own back rank.
- **Castling** and **En passant** — Both are enabled by default and can be
  switched off independently.

Standard chess moves, check, promotion, and draws are otherwise in effect.
Choose local two-player or play as White against the computer as Black, with
three search-depth difficulty levels (two, three, or four plies).

![Checkpoint in the Neon theme after White used Blink to swap the king and knight; the previous move is highlighted.](docs/screenshots/neon-blink.png)

_The highlighted squares show White's previous move, a Blink from
e1 to b1._

## Run locally

```sh
npm install
npm run dev
npm test
npm run build
```

## Deploy

Pushes to `main` run the tests, build the app, and publish it to GitHub Pages.
Enable GitHub Actions as the Pages source in the repository's **Settings →
Pages**.

## Technical notes

The interface is a small JavaScript app built with Vite. [chess.js](https://github.com/jhlywa/chess.js)
handles standard chess rules; the custom rules are layered on top. Neon is the
default theme, with Classic and Terminal also available.

Game position, move history, theme, house rules, and panel state persist in
browser local storage. The app is licensed under MIT; chess.js is BSD-2-Clause
and its notice is included in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES).

Built with Copilot.

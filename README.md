# Card Lime

Card games with a regular deck, against the computer or with friends in online rooms. Plain HTML/CSS/JS, no engine.
Live at https://craigsubnarine.github.io/html-card-lime/ (on the Arcade).

**Games (step 1):** Hearts, Rummy, Texas Hold'em, Blackjack. Coming next: All Fours (Trinidad rules), Spades, five-card draw, then Kalooki and Suck the Well. Plan and design calls: `../card-lime-plan.md`.

## How to run

Any static server from this folder, e.g. the `gamedev` preview (http://localhost:8765/html-card-lime/) or the `arcade` preview (http://localhost:8766/html-card-lime/). Online rooms need `https` or `localhost` (they use WebCrypto).

- `node tools/check.js [games]`: rules check in Node. Computer players play whole games of every game; checks that no card or chip goes missing, that no view shows another player's hidden cards, plus poker hand ranks, side pots and rummy melds.
- `node tools/playtest.js`: Playwright, phone (upright and sideways) and desktop. Plays a whole game of each game through real taps, checks layout and menus, then a 2-player room (host and guest pages, `?net=local`). Add `--real` for the room over the real Supabase server. Needs `NODE_PATH` set as in `GameDev/CLAUDE.md`. About 4 minutes.

## How it's built

- `js/cards.js`: cards (`'QS'`), decks, crypto shuffling, a seeded RNG for tests, the poker hand ranker.
- `js/table.js`: the table runner. Each game is a pure rules object (`start`, `waiting`, `apply`, `advance`, `view`, `bot`); the table seats people and computer players, times the computer moves and the rules' pauses (`s.auto`), and builds each seat's **view**: everything the screen needs and nothing that seat mustn't see.
- `js/hearts.js`, `js/rummy.js`, `js/holdem.js`, `js/blackjack.js`: the rules, each with its own computer player (Hold'em's simulates the rest of the deal ~150 times to judge its hand).
- `js/net.js`: rooms over the Arcade's Supabase Realtime (no WebRTC: card games send few messages). The host's browser runs the table; guests only render the views it sends and send moves back. Each guest has its own channel with the host, encrypted (ECDH + AES-GCM), so nobody can read another hand off the network. A guest who drops out is played by the computer until they're back; a reload rejoins the same seat.
- `js/ui.js`: one table screen for every game (seats round the felt, cards in the middle, your hand, buttons), menus, sound, saves and accounts. Names only ever go in with `textContent`; cards are drawn from checked codes, so a host can't inject anything into a guest's page.
- `js/arcade.js`: the shared accounts file (same in every game).

## Replay and competition

- **Score:** games won in each game; Blackjack scores your chips after the last hand.
- **Leaderboards:** one per game (`hearts`, `rummy`, `holdem`: games won; `blackjack`: best chips).
- **Versus:** online rooms (2-6 players, computer players fill empty seats), joined by a 4-letter code or a share link. Friends can take over a computer player's seat mid-game.
- **Short or full games** for every game.

## Status

Step 1 live (2026-12-19). Next: Craig plays it (alone and in a room with a friend), then All Fours, Spades and five-card draw.

## Lessons

- A card game's screen can be one generic table: if every game's rules produce the same view format (seats, middle, hand, buttons), new games cost rules only, and online guests need no rules code at all.
- Turn-based games don't need WebRTC: a move is one message. Encrypt per guest, since Realtime broadcasts can be read by anyone who knows the channel name.
- A short table (a phone held sideways) needs compact seat boxes, and a row layout for the middle, or the cards spill over the players.

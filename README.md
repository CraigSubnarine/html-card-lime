# Card Lime

Card games with a regular deck, against the computer or with friends in online rooms. Plain HTML/CSS/JS, no engine.
Live at https://craigsubnarine.github.io/html-card-lime/ (on the Arcade).

**Games:** All Fours (Trinidad rules), Hearts, Spades, Rummy, Rommie (Craig's rules), Kalooki (Trinidad rules), President, Texas Hold'em, Five-card draw, Blackjack, Suck the Well. Plan and design calls: `../card-lime-plan.md`.

**Your own pack:** Texas Hold'em and Five-card draw can be played with real cards on the table and the phones as the chips (`js/realcards.js`). Rooms only. The dealer's phone says what to deal and marks who won; blinds, turns, side pots, splits, buy-ins and the final up/down are done for you. Blackjack too (`js/realblackjack.js`): one person deals, everyone else bets, doubles and splits on their phone, and the dealer taps how each hand did. Nothing from these games goes on the leaderboards.

## How to run

Any static server from this folder, e.g. the `gamedev` preview (http://localhost:8765/html-card-lime/) or the `arcade` preview (http://localhost:8766/html-card-lime/). Online rooms need `https` or `localhost` (they use WebCrypto).

- `node tools/check.js [matches] [games...]`: rules check (slow for all of them: run a few games each, side by side) in Node. Computer players play whole games of every game; checks that no card or chip goes missing, that no view shows another player's hidden cards, plus poker hand ranks, side pots and rummy melds.
- `node tools/playtest.js`: Playwright, phone (upright and sideways) and desktop. Plays a whole game of each game through real taps (and checks the special moves, like Kalooki's lay down, really work through the buttons), checks layout and menus, then 2-player rooms (Hearts, Blackjack, All Fours; host and guest pages, `?net=local`). `--real`: the rooms over the real Supabase server. `--new`: just the newest games. `real`: three phones playing with a real pack. Needs `NODE_PATH` set as in `GameDev/CLAUDE.md`. About 8 minutes.

## How it's built

- `js/cards.js`: cards (`'QS'`), decks, crypto shuffling, a seeded RNG for tests, the poker hand ranker.
- `js/table.js`: the table runner. Each game is a pure rules object (`start`, `waiting`, `apply`, `advance`, `view`, `bot`); the table seats people and computer players, times the computer moves and the rules' pauses (`s.auto`), and builds each seat's **view**: everything the screen needs and nothing that seat mustn't see.
- `js/hearts.js`, `js/allfours.js`, `js/spades.js`, `js/rummy.js`, `js/rommie.js`, `js/kalooki.js`, `js/president.js`, `js/holdem.js`, `js/draw.js`, `js/blackjack.js`, `js/well.js`: the rules, each with its own computer player (Hold'em's simulates the rest of the deal ~150 times to judge its hand). Five-card draw reuses Hold'em's betting and side pots. Kalooki's calls are moves out of turn: the table's `canAct`, `interrupt` (a computer player's call) and `delay` hooks.
- `js/net.js`: rooms over the Arcade's Supabase Realtime (no WebRTC: card games send few messages). The host's browser runs the table; guests only render the views it sends and send moves back. Each guest has its own channel with the host, encrypted (ECDH + AES-GCM), so nobody can read another hand off the network. A guest who drops out is played by the computer until they're back; a reload rejoins the same seat.
- `js/ui.js`: menus, rooms, sound, saves and accounts.
- `js/view.js`: one table screen for every game: an oval table with avatars (a half-moon for blackjack), the cards in the middle, your fanned hand (tap twice, drag, or the one-tap setting), poker's betting panel, blackjack's chip tray, the Spades bid picker, and the motion (dealing, flips, chips, call-outs for the moments the rules report with `fx()`, reactions, confetti). Names only ever go in with `textContent`; cards are drawn from checked codes, so a host can't inject anything into a guest's page.
- `js/arcade.js`: the shared accounts file (same in every game).

## Replay and competition

- **Score:** games won in each game; Blackjack scores your chips after the last hand.
- **Leaderboards:** one per game, named by the game's id (games won; `blackjack`: best chips).
- **Versus:** online rooms (up to 10 players in Hold'em, President and Blackjack, 8 in Five-card draw, 6 in the others; computer players fill empty seats), joined by a 4-letter code or a share link. Friends can take over a computer player's seat mid-game.
- **Short or full games** for every game, and house rules where a game has them (All Fours).
- **Teams:** All Fours and Spades are partner games (seats 0 and 2 against 1 and 3).

## Status

Step 1 live 2026-12-19 (Hearts, Rummy, Hold'em, Blackjack). Steps 2 and 3 live 2026-12-20: All Fours, Spades, Five-card draw, Kalooki, Suck the Well. Also 2026-12-20: the controls and feel pass after a review of popular card apps (`GameDev/reviews/2026-12-20-card-lime/`). Next: Craig plays them.

## Lessons

- A card game's screen can be one generic table: if every game's rules produce the same view format (seats, middle, hand, buttons), new games cost rules only, and online guests need no rules code at all.
- Turn-based games don't need WebRTC: a move is one message. Encrypt per guest, since Realtime broadcasts can be read by anyone who knows the channel name.
- A crowded table has three looks: `roomy` (big faces, when there's height), the plain small rows, and `tight` (initials and chips). `layout()` picks the biggest that leaves room for the cards.
- A short table (a phone held sideways) needs compact seat boxes, and a row layout for the middle, or the cards spill over the players.

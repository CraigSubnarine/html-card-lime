// Card Lime: cards, decks, shuffling and the poker hand ranker. Pure (no DOM), shared by every game and tools/check.js.
// A card is two characters, rank then suit: 'QS' is the queen of spades, 'TH' the ten of hearts.
const SUITS = 'SHCD'; // spades, hearts, clubs, diamonds: a sorted hand alternates black and red
const RANKS = '23456789TJQKA';
const SUIT_SYM = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const rankOf = c => RANKS.indexOf(c[0]) + 2; // 2..14, ace high
// Kalooki uses two packs and jokers: the second pack's cards have a lowercase suit ('Qs'), jokers are '*1' to '*4'.
const suitOf = c => c[1].toUpperCase();
const isJoker = c => c[0] === '*';
const isRed = c => !isJoker(c) && (suitOf(c) === 'H' || suitOf(c) === 'D');
const rankText = c => (c[0] === 'T' ? '10' : c[0]);
const cardName = c => (isJoker(c) ? 'Joker' : rankText(c) + SUIT_SYM[suitOf(c)]);

const newDeck = (packs = 1) => {
  const d = [];
  for (let p = 0; p < packs; p++) for (const s of SUITS) for (const r of RANKS) d.push(r + s);
  return d;
};
// The seat that takes a trick ([{ s: seat, c: card }]): the highest trump, or else the highest card of the suit led.
function trickWinner(trick, trump = null) {
  const suit = trick.some(t => t.c[1] === trump) ? trump : trick[0].c[1];
  return trick.filter(t => t.c[1] === suit).reduce((a, b) => (rankOf(b.c) > rankOf(a.c) ? b : a)).s;
}
// Fair dealing: the browser's crypto random numbers, not Math.random. Tests pass a seeded one instead.
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
function seeded(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
function shuffle(a, rnd = rand) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// By suit, then by rank. aceLow puts aces first in their suit (rummy).
const sortCards = (cs, aceLow = false) => [...cs].sort((a, b) => isJoker(a) - isJoker(b) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || low(a, aceLow) - low(b, aceLow) || (a > b) - (a < b));
const low = (c, aceLow) => (aceLow && c[0] === 'A' ? 1 : rankOf(c));
const byRank = (cs, aceLow = false) => [...cs].sort((a, b) => isJoker(a) - isJoker(b) || low(a, aceLow) - low(b, aceLow) || SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)));
const without = (cs, gone) => { const out = [...cs]; for (const g of gone) { const i = out.indexOf(g); if (i >= 0) out.splice(i, 1); } return out; };
const hasAll = (cs, want) => without(cs, want).length === cs.length - want.length;

// ---------- Poker hands ----------
const HAND_NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];
// Scores 5 cards: a bigger number is a better hand. category, then up to 5 tie-break ranks, in base 15.
function score5(cs) {
  const r = cs.map(rankOf).sort((a, b) => b - a);
  const flush = cs.every(c => c[1] === cs[0][1]);
  const count = {};
  for (const x of r) count[x] = (count[x] || 0) + 1;
  const groups = Object.keys(count).map(Number).sort((a, b) => count[b] - count[a] || b - a); // pairs before kickers
  const top = count[groups[0]], second = count[groups[1]];
  let high = 0;
  if (groups.length === 5) high = r[0] - r[4] === 4 ? r[0] : r[0] === 14 && r[1] === 5 ? 5 : 0; // A-2-3-4-5 is a 5-high straight
  let cat, kick = groups;
  if (high && flush) { cat = 8; kick = [high]; }
  else if (top === 4) cat = 7;
  else if (top === 3 && second === 2) cat = 6;
  else if (flush) { cat = 5; kick = r; }
  else if (high) { cat = 4; kick = [high]; }
  else if (top === 3) cat = 3;
  else if (top === 2 && second === 2) cat = 2;
  else if (top === 2) cat = 1;
  else cat = 0;
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 15 + (kick[i] || 0);
  return v;
}
const handCategory = score => Math.floor(score / 15 ** 5);
// The best 5 of 5-7 cards: { score, cards, name }.
function bestHand(cs) {
  let best = { score: -1 };
  const five = [];
  const pick = start => {
    if (five.length === 5) { const score = score5(five); if (score > best.score) best = { score, cards: [...five] }; return; }
    for (let i = start; i <= cs.length - (5 - five.length); i++) { five.push(cs[i]); pick(i + 1); five.pop(); }
  };
  pick(0);
  best.name = HAND_NAMES[handCategory(best.score)];
  return best;
}

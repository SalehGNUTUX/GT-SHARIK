// Games: one session at a time, of three kinds.
//  - 'peer':  two contacts, over the same encrypted, authenticated channel as the messages (the protocol of 1.2).
//  - 'group': several members of a group. Games for many (dots, odd one out) are played by all at once, in turn;
//             two-player games are played two at a time while the others watch: the winner stays, the other
//             goes to the back of the queue.
//  - 'local': on this device only, against the computer (four levels) or two people taking turns.
// Each device keeps the board and checks every move with the same rules (game-rules.js): a move the rules refuse
// ends the game rather than being applied, so nobody can cheat by sending one.
//
// Where a game needs chance (the pictures of "odd one out"), the devices make the seed together: the inviter
// commits to a secret (sends only its hash), the others send their own, then the inviter reveals its secret,
// checked against the hash. Nobody can steer the seed.
//
// Seats: the rules number the players of a round 0, 1, … ("seats"); s.seats[k] is the index in s.players of
// whoever sits at seat k. A colour belongs to a seat, so every device shows the same player in the same colour.
import { GAMES, MULTI, peerKnows, verCmp } from './game-rules.js';
import { randomId, hex, random, sha256, enc } from './crypto.js';
import { oddPlan, memMove, memSee, memMind, LEVELS } from './game-ai.js';
import * as S from './store.js';

const HISTORY_MAX = 2000;          // sittings kept in the game history (the oldest go first)

const ID_RE = /^[0-9a-f]{24}$/, HEX64 = /^[0-9a-f]{64}$/, HEX32 = /^[0-9a-f]{32}$/, PEER_RE = /^[0-9a-f]{32}$/, GRP_RE = /^g:[0-9a-f]{24}$/;
const INVITE_TIMEOUT = 60000;
// a player who does not play (since 1.3.8): out of reach or out of the app this long, or this long past the shot
// clock, and the other may take the round; the late one's device is first asked to say "time" itself
const AWAY_CLAIM = 45000, LATE_GRACE = 8000, LATE_CLAIM = 20000, CLAIM_SINCE = '1.3.8';
const MAX_MULTI = 6, MAX_TABLE = 8;
const known = g => typeof g === 'string' && Object.hasOwn(GAMES, g);   // never an inherited name such as "constructor"
/** Quick reactions sent during a game: only these, by their number, so nothing else can be shown. */
export const EMOTES = ['😀', '😂', '😮', '😢', '😡', '👍', '👏', '🔥', '❤️', '🎉', '🤔', '😎'];

export class Games {
  constructor(core) {
    this.core = core;
    this.s = null;                     // the current session
    this.handlers = {};
    this.aiSeq = 0;
    core.on('game', (from, m) => this._signal(from, m).catch(e => console.error(e)));
    core.on('conn-lost', id => {
      const s = this.s; if (!s) return;
      if (s.kind === 'peer' && s.peer === id) this._finish('left');
      else if (s.kind === 'group' && s.players.includes(id)) this._gGone(id);
    });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  _state() { this.emit('state', this.s); }

  // ------------------------------------------------------------------ questions the screen asks
  /** The player (id) at seat k this round; 'ai' / 'guest' on this device. */
  seatId(s, k) { return s.players[s.seats[k]]; }
  /** This device's seat this round, or -1 when only watching. Two people on one device: the seat whose turn it is. */
  mySeat(s = this.s) {
    if (!s || !s.st) return -1;
    if (s.kind === 'local') return s.ai ? 0 : s.st.turn;
    return s.seats.findIndex(i => s.players[i] === this.core.myId);
  }
  myTurn() {
    const s = this.s;
    if (!s || s.step !== 'playing' || !s.st || s.st.over) return false;
    if (s.kind === 'local') return !s.ai || s.st.turn === 0;
    return this.seatId(s, s.st.turn) === this.core.myId;
  }
  isHost(s = this.s) { return !!s && (s.kind !== 'group' || s.host === this.core.myId); }

  // ------------------------------------------------------------------ two contacts
  /** Invite a contact. Returns 'ok', 'busy', 'offline' or 'bad'. */
  async invite(peer, g, opts) {
    if (this.s) return 'busy';
    if (!known(g)) return 'bad';
    if (!this.core.isDirect(peer)) return 'pairFirst';
    if (!this.core.isOnline(peer)) return 'offline';
    if (!this.knows(peer, g, opts)) return 'old';
    const secret = hex(random(16));
    const s = this.s = { kind: 'peer', gid: randomId(), t0: Date.now(), peer, players: [this.core.myId, peer], seats: [0, 1], g, o: this._newer(g, opts, [peer]), me: 0, step: 'inviting', secret, score: [0, 0], rounds: 0 };
    s.timer = setTimeout(() => { if (this.s === s && s.step === 'inviting') { this._send({ t: 'game-end' }); this._finish('noanswer'); } }, INVITE_TIMEOUT);
    this._state();
    this._send({ t: 'game-inv', g, o: s.o, h: hex(await sha256(enc.encode(secret))) });
    return 'ok';
  }

  accept() {
    const s = this.s;
    if (!s) return;
    if (s.kind === 'group') return this._gJoin();
    if (s.step !== 'invited') return;
    clearTimeout(s.timer);
    s.mine = hex(random(16));
    s.step = 'starting';
    this._send({ t: 'game-ok', s: s.mine });
    this._state();
  }
  decline() {
    const s = this.s; if (!s) return;
    if (s.kind === 'group') { this.core.sendTo(s.host, { t: 'game-gno', gid: s.gid }); this._finish('declined'); return; }
    this._send({ t: 'game-no' }); this._finish('declined');
  }
  /** Leave (or cancel the invitation). */
  leave() {
    const s = this.s; if (!s) return;
    if (s.kind === 'local') { this._finish('done'); return; }
    if (s.kind === 'group') {
      if (s.step === 'ginvited') { this.decline(); return; }
      this._gBroadcast({ t: 'game-gleave' });
      this._finish(s.step === 'lobby' && this.isHost(s) ? 'cancelled' : 'done');
      return;
    }
    this._send({ t: 'game-end' }); this._finish(s.step === 'inviting' ? 'cancelled' : 'done');
  }

  /** A move by this device: checked by the rules, applied, then sent. */
  play(mv) {
    const s = this.s;
    if (!this.myTurn()) return false;
    const seat = s.st.turn;
    const next = GAMES[s.g].move(s.st, seat, mv);
    if (!next) return false;
    if (s.kind === 'peer') this._send({ t: 'game-mv', r: s.round, n: s.st.n, mv });
    else if (s.kind === 'group') this._gBroadcast({ t: 'game-gmv', r: s.round, n: s.st.n, mv });
    this._apply(next);
    return true;
  }

  /**
   * When the other player does not play (a game with one person on another device): why — 'off' (out of reach),
   * 'away' (they left the app), 'late' (past the shot clock) — and in how many ms this device may take the round
   * (0: now; -1: never, their version does not know it). null while all is well, or on this device's turn.
   */
  stall() {
    const s = this.s;
    if (!s || s.kind !== 'peer' || s.step !== 'playing' || s.st.over || this.myTurn()) return null;
    const now = Date.now(), base = s.movedAt || s.t0;
    let why = null, at = 0;
    if (!this.core.isOnline(s.peer)) { s.offSince ||= now; why = 'off'; at = s.offSince + AWAY_CLAIM; } else s.offSince = 0;
    if (!why && s.peerAway) { why = 'away'; at = Math.max(s.peerAway, base) + AWAY_CLAIM; }
    if (!why && s.st.clock) {
      const due = base + ((s.st.last && s.st.last.ms) || 0) + s.st.clock * 1000;
      if (now > due + LATE_GRACE) {
        why = 'late'; at = due + LATE_GRACE + LATE_CLAIM;
        if (s.lateSent !== s.round + ':' + s.st.n) { s.lateSent = s.round + ':' + s.st.n; this._send({ t: 'game-late', r: s.round, n: s.st.n }); }
      }
    }
    if (!why) return null;
    const v = this.core.peerApp(s.peer);
    return { why, claim: v && verCmp(String(v), CLAIM_SINCE) >= 0 ? Math.max(0, at - now) : -1 };
  }

  /** Take the round from a player who does not play (see stall). */
  claim() {
    const s = this.s, st = this.stall();
    if (!st || st.claim !== 0) return false;
    this._send({ t: 'game-claim', r: s.round });
    this._roundOver(s.me, 'away');
    return true;
  }

  /** Where this player aims (billiards): shown to the other one as it moves; not part of the game, not kept. */
  aim(o) {
    const s = this.s;
    if (!s || s.kind !== 'peer' || s.step !== 'playing' || s.st.over || !this.myTurn()) return;
    this._send({ t: 'game-aim', r: s.round, a: o });
  }

  /** This device's game is out of sight (the app left) or back: said to the other player. */
  away(on) {
    const s = this.s;
    if (!s || s.kind !== 'peer' || s.step !== 'playing' || !!s.iAway === !!on) return;
    s.iAway = !!on;
    this._send({ t: 'game-away', on: !!on });
  }

  resign() {
    const s = this.s;
    if (!s || s.step !== 'playing' || s.st.over) return;
    if (s.kind === 'local') { this._roundOver(s.ai ? 1 : 1 - s.st.turn, 'resign'); return; }
    const seat = this.mySeat(s);
    if (seat < 0) return;
    if (s.kind === 'peer') this._send({ t: 'game-resign', r: s.round });
    else this._gBroadcast({ t: 'game-gresign', r: s.round });
    this._resigned(seat);
  }

  /** Another round. Two contacts: when both have asked. A group: the host starts it. Here: at once. */
  again() {
    const s = this.s;
    if (!s || s.step !== 'playing' || !s.st.over) return;
    if (s.kind === 'local') { this._round(s.round + 1); return; }
    if (s.kind === 'group') {
      if (!this.isHost(s) || this._active(s).length < 2) return;
      this._gBroadcast({ t: 'game-gnext', r: s.round + 1 });
      this._round(s.round + 1);
      return;
    }
    if (s.wantMe) return;
    s.wantMe = true;
    this._send({ t: 'game-again', r: s.round + 1 });
    if (s.wantThem) this._round(s.round + 1); else this._state();
  }

  /** A quick reaction, shown for two seconds in the middle of every player's screen. */
  emote(i) {
    const s = this.s;
    if (!s || !Number.isInteger(i) || i < 0 || i >= EMOTES.length || s.kind === 'local') return;
    if (s.kind === 'peer') this._send({ t: 'game-emo', e: i }); else this._gBroadcast({ t: 'game-gemo', e: i });
    this.emit('emote', { from: this.core.myId, e: i });
  }

  /** Whether the device of contact id has game g (with these options): an older version is never invited to one it lacks. */
  /** The options, with what only newer devices understand when every one of `ids` has it (matching cards' themed sets). */
  _newer(g, opts, ids) {
    const o = GAMES[g].options(opts);
    if (g !== 'mem' && g !== 'pool') return o;
    const all = x => ids.every(id => id === 'ai' || id === 'guest' || this.knows(id, g, x));
    if (g === 'mem') { const deck = { ...o, deck: 1 }; return all(deck) ? GAMES[g].options(deck) : o; }
    // billiards: each newer rule only when every device has it; an older one plays the rules it knows, the same on both
    const old8 = x => { const y = { ...x, black: 'call' }; delete y.any8; return y; };
    const deck = { ...o, two: 1 };
    if (all(deck)) return GAMES[g].options(deck);
    if (all(old8(deck))) return GAMES[g].options(old8(deck));
    return GAMES[g].options(old8(o));
  }
  knows(id, g, opts) { return peerKnows(g, GAMES[g].options(opts), this.core.peerApp(id), String((this.core.info && this.core.info.version) || '')); }

  // ------------------------------------------------------------------ on this device
  /** ai: null for two people taking turns, or a level ('easy' … 'pro') to play the computer. */
  startLocal(g, opts, ai) {
    if (this.s || !known(g)) return 'busy';
    const s = this.s = { kind: 'local', gid: randomId(), t0: Date.now(), players: [this.core.myId, ai ? 'ai' : 'guest'], seats: [0, 1], g, o: this._newer(g, opts, []), me: 0, ai: ai || null,
      step: 'playing', seed: hex(random(16)), score: [0, 0], rounds: 0 };
    this._round(1);
    return 'ok';
  }

  /** Playing the computer: another level, from the next move on. */
  setLevel(level) {
    const s = this.s;
    if (!s || s.kind !== 'local' || !s.ai || !LEVELS.includes(level)) return;
    s.ai = level; this.aiSeq++;
    this._state(); this._aiMaybe();
  }

  _aiMaybe() {
    const s = this.s;
    if (!s || s.kind !== 'local' || !s.ai || s.step !== 'playing' || s.st.over || s.st.turn !== 1) return;
    const key = s.round + ':' + s.st.n, seq = ++this.aiSeq, started = Date.now();
    const done = mv => {
      if (this.s !== s || s.st.over || seq !== this.aiSeq || s.round + ':' + s.st.n !== key) return;      // over: given up while it was thinking
      let next = mv && GAMES[s.g].move(s.st, 1, mv);
      if (!next) { this._finish('error'); return; }
      this._apply(next);
    };
    if (s.g === 'mem') {
      const reveal = s.st.last && s.st.last.b >= 0 && !s.st.last.match ? 1300 : 0;
      setTimeout(() => done(memMove(s.st, s.aiMem, s.ai)), 700 + reveal + Math.random() * 500);
      return;
    }
    if (s.g === 'odd') {
      const q = s.st.q, plan = oddPlan(s.ai, q.n);
      const other = (q.at + 1 + Math.floor(Math.random() * (q.n - 1))) % q.n;
      setTimeout(() => done({ i: plan.hit ? q.at : other }), plan.after + (s.st.last ? 1600 : 0));
      return;
    }
    // never instant: it looks like thinking; at billiards, not before the last shot has rolled to a stop on screen
    const least = s.g === 'pool' ? (s.st.last ? s.st.last.ms : 0) + 1100 + Math.random() * 700 : 500;
    const live = () => this.s === s && !s.st.over && seq === this.aiSeq && s.round + ':' + s.st.n === key;
    const wait = mv => setTimeout(() => { if (!live()) return; if (s.g === 'pool' && mv) this._aiCue(s, mv, live, () => done(mv)); else done(mv); }, Math.max(0, least - (Date.now() - started)));
    this._think(s.g, s.st, s.ai).then(wait, () => done(null));
  }

  /**
   * Billiards against the computer: its cue is seen as a person's would be. It turns towards the shot, settles,
   * pulls back as hard as the shot needs, holds a moment, then strikes (shown through the same 'aim' as a player's).
   */
  _aiCue(s, mv, live, shoot) {
    const l = Math.hypot(mv.dx, mv.dy) || 1, tx = mv.dx / l, ty = mv.dy / l;
    const a1 = Math.atan2(ty, tx), off = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.6), a0 = a1 + off;
    const T1 = 900 + Math.random() * 700, T2 = 350 + Math.random() * 450, T3 = 550 + mv.p * 6 + Math.random() * 300, T4 = 250 + Math.random() * 300, T5 = 110;
    const total = T1 + T2 + T3 + T4 + T5, t0 = Date.now(), ease = t => t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    const base = { n: s.st.n, call: Number.isInteger(mv.call) ? mv.call : -1 };
    if (Number.isFinite(mv.cx)) { base.px = Math.round(mv.cx); base.py = Math.round(mv.cy); }
    const tick = () => {
      if (!live()) return;
      const t = Date.now() - t0;
      let a = a1, p = 0;
      if (t < T1) a = a0 + (a1 - a0) * ease(t / T1) + Math.sin(t / 140) * 0.02 * (1 - t / T1);       // turning, a hand's small tremble
      else if (t < T1 + T2) a = a1 + Math.sin((t - T1) / 90) * 0.004;                               // settling on the line
      else if (t < T1 + T2 + T3) p = mv.p * ease((t - T1 - T2) / T3);                               // pulling back
      else if (t < T1 + T2 + T3 + T4) p = mv.p;                                                     // holding
      else p = mv.p * Math.max(0, 1 - (t - T1 - T2 - T3 - T4) / T5);                                // the strike
      this.emit('aim', { ...base, x: Math.round(Math.cos(a) * 1e4) / 1e4, y: Math.round(Math.sin(a) * 1e4) / 1e4, p: Math.round(p) });
      if (t >= total) { shoot(); return; }
      setTimeout(tick, 33);
    };
    tick();
  }

  /** The computer's move, worked out in a background worker (the screen never freezes), or here if there is none. */
  async _think(g, st, level) {
    if (this.worker === undefined) {
      try {
        const w = this.worker = new Worker(new URL('./game-ai-worker.js', import.meta.url), { type: 'module' });
        this.workerWait = new Map();
        w.onmessage = e => { const f = this.workerWait.get(e.data.id); if (f) { this.workerWait.delete(e.data.id); f(e.data.mv); } };
        // the worker failed: the waiting moves are worked out here instead
        w.onerror = () => { this.worker = null; for (const [k, f] of this.workerWait) { this.workerWait.delete(k); f(undefined); } };
      } catch (e) { this.worker = null; }
    }
    if (this.worker) {
      const id = this.askSeq = (this.askSeq || 0) + 1;      // its own counter: aiSeq says which move is still wanted
      const mv = await new Promise(res => { this.workerWait.set(id, res); this.worker.postMessage({ id, g, st, p: 1, level }); });
      if (mv !== undefined) return mv;
    }
    const { bestMove } = await import('./game-ai.js');
    return bestMove(g, st, 1, level);
  }

  // ------------------------------------------------------------------ a group
  /** Invite the online members of a group; the game starts when the host presses Start. */
  async inviteGroup(grp, g, opts) {
    if (this.s) return 'busy';
    if (!known(g)) return 'bad';
    const group = this.core.groups.get(grp);
    if (!group) return 'bad';
    const reach = group.members.filter(id => id !== this.core.myId && this.core.isOnline(id));
    if (!reach.length) return 'offline';
    const online = reach.filter(id => this.knows(id, g, opts));      // a member on an older version is not invited to a game it lacks
    if (!online.length) return 'old';
    const secret = hex(random(16));
    const s = this.s = { kind: 'group', grp, gid: randomId(), t0: Date.now(), host: this.core.myId, players: [this.core.myId], seats: [0], g, o: this._newer(g, opts, online), me: 0, step: 'lobby',
      secret, rnds: {}, invited: online, declined: [], score: [0], rounds: 0, gone: [], pend: new Map() };
    this._state();
    const h = hex(await sha256(enc.encode(secret)));
    for (const id of online) this.core.sendTo(id, { t: 'game-ginv', gid: s.gid, grp, g, o: s.o, h });
    return 'ok';
  }

  _gJoin() {
    const s = this.s;
    if (!s || s.kind !== 'group' || s.step !== 'ginvited') return;
    clearTimeout(s.timer);
    s.mine = hex(random(16));
    s.step = 'lobby';
    this.core.sendTo(s.host, { t: 'game-gjoin', gid: s.gid, s: s.mine });
    this._state();
  }

  /** The host starts the game with whoever has joined. */
  gStart() {
    const s = this.s;
    if (!s || s.kind !== 'group' || s.step !== 'lobby' || !this.isHost(s) || s.players.length < 2) return;
    const cap = MULTI.has(s.g) ? MAX_MULTI : MAX_TABLE;
    s.players = s.players.slice(0, cap);
    s.score = s.players.map(() => 0);
    s.seed = this._seed(s.secret, s.players.slice(1).map(id => s.rnds[id]));
    for (const id of s.players.slice(1)) this.core.sendTo(id, { t: 'game-gstart', gid: s.gid, players: s.players, s: s.secret, rnds: s.players.slice(1).map(id => s.rnds[id]) });
    s.queue = s.players.map((_, i) => i);
    this._round(1);
  }

  _seed(secret, rnds) { return secret + rnds.join(''); }
  _gBroadcast(o) { const s = this.s; if (!s) return; for (const id of s.players) if (id !== this.core.myId && !s.gone.includes(s.players.indexOf(id))) this.core.sendTo(id, { ...o, gid: s.gid }); }
  _active(s) { return s.players.map((_, i) => i).filter(i => !s.gone.includes(i)); }

  /** A player left or lost the connection. */
  _gGone(id) {
    const s = this.s, i = s.players.indexOf(id);
    if (i < 0 || s.gone.includes(i)) return;
    if (id === s.host) { this._finish('hostleft'); return; }
    if (s.step === 'lobby') { s.players.splice(i, 1); this._state(); return; }
    s.gone.push(i);
    s.queue = (s.queue || []).filter(x => x !== i);
    this.emit('gone', { s, id });
    if (this._active(s).length < 2) { this._finish('alone'); return; }
    if (s.step === 'playing' && !s.st.over && s.seats.includes(i)) {
      // a player of this round left: the round stops without a winner
      s.st = { ...s.st, over: true, winner: -2 };
      s.result = { winner: -2, why: 'left' };
      s.rounds++;
      this._state();
    } else this._state();
  }

  // ------------------------------------------------------------------ rounds
  _send(o) { const s = this.s; if (s && s.kind === 'peer') this.core.sendTo(s.peer, { ...o, gid: s.gid }); }

  _round(r) {
    const s = this.s;
    s.round = r; s.wantMe = s.wantThem = false; s.result = null;
    let np = 2;
    if (s.kind === 'group') {
      const act = this._active(s);
      if (MULTI.has(s.g)) { np = act.length; const k = (r - 1) % np; s.seats = [...act.slice(k), ...act.slice(0, k)]; s.first = 0; }
      else { s.queue = (s.queue || act).filter(i => act.includes(i)); s.seats = [s.queue[0], s.queue[1]]; s.first = r % 2 === 1 ? 0 : 1; }
    } else {
      // the first round: the one who invited (or you) begins; then the winner of the last round, or after a draw the other one
      s.first = r === 1 ? 0 : s.lastWinner === 0 || s.lastWinner === 1 ? s.lastWinner : 1 - s.first;
    }
    s.st = GAMES[s.g].init(s.o, s.first, s.seed + ':' + r, np);
    s.movedAt = Date.now();
    // matching cards against the computer: a new round, new cards; it remembers nothing of the last one
    if (s.kind === 'local' && s.ai) s.aiMem = memMind();
    s.step = 'playing';
    this._state();
    this._flushPending();
    this._aiMaybe();
  }

  _apply(next) {
    const s = this.s;
    s.st = next;
    s.movedAt = Date.now();
    // matching cards against the computer: only what it saw turned (this round), and it forgets as a player does
    if (s.kind === 'local' && s.ai && s.g === 'mem') memSee(s.aiMem, next, s.ai);
    if (next.over) this._roundOver(next.winner, next.why || 'end'); else { this._state(); this._flushPending(); this._aiMaybe(); }
  }

  _resigned(seat) {
    const s = this.s;
    const np = s.seats.length;
    if (np === 2) { this._roundOver(1 - seat, 'resign'); return; }
    // several at once: the best of the others wins the round
    const pts = (s.st.pts || []).map((v, k) => k === seat ? -1 : v);
    const best = Math.max(...pts), top = pts.map((v, k) => v === best ? k : -1).filter(k => k >= 0);
    this._roundOver(top.length === 1 ? top[0] : -1, 'resign');
  }

  _roundOver(winner, why) {
    const s = this.s;
    if (!s.st.over) s.st = { ...s.st, over: true, winner };
    s.result = { winner, why };
    s.lastWinner = winner;
    if (winner >= 0) s.score[s.seats[winner]]++;
    s.rounds++;
    // this device's own tally, for the history: won, lost, drawn (a void round counts for nothing)
    s.wld ||= [0, 0, 0];
    if (winner === -1) s.wld[2]++; else if (winner >= 0) s.wld[s.seats[winner] === s.players.indexOf(this.core.myId) ? 0 : 1]++;
    this._record(s);
    if (s.kind === 'group' && !MULTI.has(s.g) && s.queue && s.queue.length > 2) {
      // the winner stays at the table; the other (both after a draw, the one who sat longer first) waits at the back
      const [a, b, ...rest] = s.queue;
      s.queue = winner === 0 ? [a, ...rest, b] : [b, ...rest, a];
    }
    this._state();
    this.emit('round', s);
  }

  /**
   * The game history (kept apart from the chat: clearing a chat does not clear it). One entry per sitting, updated
   * after every round: with whom, which game and options, when it began and ended, and the rounds won, lost, drawn.
   */
  _record(s) {
    if (!s.rounds) return;
    const name = s.kind === 'peer' ? this.core.contacts.get(s.peer)?.name : s.kind === 'group' ? this.core.groups.get(s.grp)?.name : '';
    const e = { id: s.gid, kind: s.kind === 'local' ? (s.ai ? 'ai' : 'guest') : s.kind, with: s.kind === 'peer' ? s.peer : s.kind === 'group' ? s.grp : (s.ai ? 'ai' : 'guest'),
      name: String(name || '').slice(0, 40), level: s.ai || null, g: s.g, o: s.o, t0: s.t0 || Date.now(), ts: Date.now(), rounds: s.rounds, wld: [...(s.wld || [0, 0, 0])],
      players: s.players.length };
    this._log = (this._log || Promise.resolve()).then(async () => {
      const list = (await S.kv.get('gamelog')) || [];
      const i = list.findIndex(x => x.id === e.id);
      if (i >= 0) list[i] = e; else list.push(e);
      await S.kv.set('gamelog', list.slice(-HISTORY_MAX));
      this.emit('history');
    }).catch(err => console.error(err));
    return this._log;
  }

  /** The history, newest first; `withId` keeps only the sittings with one contact, group, 'ai' or 'guest'. */
  async history(withId) {
    await this._log;
    const list = (await S.kv.get('gamelog')) || [];
    return list.filter(e => !withId || e.with === withId).sort((a, b) => b.ts - a.ts);
  }

  _finish(reason) {
    const s = this.s;
    if (!s) return;
    this.s = null;
    this.aiSeq++;
    clearTimeout(s.timer);
    if (s.kind === 'peer' && (s.rounds > 0 || s.step === 'playing')) this.core.logGame(s.peer, { g: s.g, o: s.o, me: s.me, score: [s.score[s.me], s.score[1 - s.me]], rounds: s.rounds, ts: Date.now() });
    if (s.kind === 'group' && s.rounds > 0) {
      const me = s.players.indexOf(this.core.myId), best = Math.max(0, ...s.score.filter((_, i) => i !== me));
      this.core.logGame(s.grp, { g: s.g, o: s.o, me: 0, score: [s.score[me] || 0, best], rounds: s.rounds, players: s.players.length, ts: Date.now() });
    }
    this.emit('ended', { ...s, reason });
    this._state();
  }

  // moves that arrive early (a group: from a player whose message overtook the one before)
  _flushPending() {
    const s = this.s;
    if (!s || !s.pend || !s.pend.size || s.step !== 'playing') return;
    const k = s.round + ':' + s.st.n, m = s.pend.get(k);
    if (!m) return;
    s.pend.delete(k);
    this._gMove(m.from, m);
  }

  _gMove(from, m) {
    const s = this.s;
    if (!Number.isInteger(m.r) || !Number.isInteger(m.n)) return this._bad();
    if (m.r === s.round && s.st.over) return;                          // crossed with a resignation or a departure
    if (m.r > s.round || (m.r === s.round && m.n > s.st.n)) { if (s.pend.size < 64) s.pend.set(m.r + ':' + m.n, { ...m, from }); return; }
    if (m.r < s.round || m.n < s.st.n) return;                         // old news
    if (this.seatId(s, s.st.turn) !== from) return this._bad();
    const next = GAMES[s.g].move(s.st, s.st.turn, m.mv);
    if (!next) return this._bad();                                     // the rules refuse it: never applied
    this._apply(next);
  }

  _bad() { const s = this.s; if (s.kind === 'peer') this._send({ t: 'game-end' }); else this._gBroadcast({ t: 'game-gleave' }); this._finish('error'); }

  // ------------------------------------------------------------------ from the network
  async _signal(from, m) {
    if (!ID_RE.test(m.gid || '')) return;
    const s = this.s;
    if (m.t === 'game-inv') {
      if (s) { if (s.gid !== m.gid) this.core.sendTo(from, { t: 'game-busy', gid: m.gid }); return; }
      if (!known(m.g) || !HEX64.test(m.h || '')) return;
      const n = this.s = { kind: 'peer', gid: m.gid, t0: Date.now(), peer: from, players: [from, this.core.myId], seats: [0, 1], g: m.g, o: GAMES[m.g].options(m.o), me: 1, step: 'invited', commit: m.h, score: [0, 0], rounds: 0 };
      n.timer = setTimeout(() => { if (this.s === n && n.step === 'invited') this._finish('missed'); }, INVITE_TIMEOUT + 5000);
      this._state();
      this.emit('invite', n);
      return;
    }
    if (m.t === 'game-ginv') {
      if (s) { if (s.gid !== m.gid) this.core.sendTo(from, { t: 'game-gno', gid: m.gid }); return; }
      const group = this.core.groups.get(m.grp);
      if (!GRP_RE.test(m.grp || '') || !group || !group.members.includes(from) || !known(m.g) || !HEX64.test(m.h || '')) return;
      const n = this.s = { kind: 'group', grp: m.grp, gid: m.gid, t0: Date.now(), host: from, players: [from], seats: [0], g: m.g, o: GAMES[m.g].options(m.o), me: -1, step: 'ginvited', commit: m.h,
        score: [0], rounds: 0, gone: [], pend: new Map() };
      n.timer = setTimeout(() => { if (this.s === n && n.step === 'ginvited') this._finish('missed'); }, INVITE_TIMEOUT + 5000);
      this._state();
      this.emit('invite', n);
      return;
    }
    if (!s || s.gid !== m.gid) return;
    if (s.kind === 'group') return this._gSignal(from, m);
    if (s.peer !== from) return;
    const bad = () => this._bad();
    switch (m.t) {
      case 'game-ok':                                        // to the inviter: the other's half of the seed
        if (s.me !== 0 || s.step !== 'inviting' || !HEX32.test(m.s || '')) return bad();
        clearTimeout(s.timer);
        s.seed = s.secret + m.s;
        this._send({ t: 'game-seed', s: s.secret });
        this._round(1);
        return;
      case 'game-seed': {                                    // to the invited: the revealed secret, checked against its hash
        if (s.me !== 1 || s.step !== 'starting' || !HEX32.test(m.s || '')) return bad();
        if (hex(await sha256(enc.encode(m.s))) !== s.commit) return bad();
        if (this.s !== s) return;
        s.seed = m.s + s.mine;
        this._round(1);
        return;
      }
      case 'game-no': this._finish('declined'); return;
      case 'game-busy': this._finish('busy'); return;
      case 'game-end': this._finish(s.step === 'invited' ? 'missed' : 'left'); return;
      case 'game-mv': {
        if (s.step === 'playing' && m.r === s.round && s.st.over) {          // crossed with a resignation: dropped
          // this device took the round while they were gone: they must hear it again, or they wait forever
          if (s.result && s.result.why === 'away' && s.result.winner === s.me) this._send({ t: 'game-claim', r: s.round });
          return;
        }
        if (s.step !== 'playing' || m.r !== s.round || m.n !== s.st.n) return bad();
        s.peerAway = 0;                                      // they play: they are here
        const next = GAMES[s.g].move(s.st, 1 - s.me, m.mv);
        if (!next) return bad();                             // the rules refuse it: never applied
        this._apply(next);
        return;
      }
      case 'game-resign':
        if (s.step !== 'playing' || m.r !== s.round || s.st.over) return;
        this._roundOver(s.me, 'resign');
        return;
      case 'game-claim':                                     // the other took the round: this device did not play in time
        if (s.step !== 'playing' || m.r !== s.round || s.st.over || s.st.turn !== s.me) return;
        this._roundOver(1 - s.me, 'away');
        return;
      case 'game-late':                                      // the other says this device's shot clock ran out
        if (s.step === 'playing' && m.r === s.round && m.n === s.st.n && s.st.turn === s.me && !s.st.over && GAMES[s.g].move(s.st, s.me, { timeout: 1 })) this.play({ timeout: 1 });
        return;
      case 'game-aim':
        if (s.step === 'playing' && m.r === s.round && !s.st.over && s.st.turn !== s.me && m.a && typeof m.a === 'object') this.emit('aim', m.a);
        return;
      case 'game-away':
        s.peerAway = m.on ? Date.now() : 0;
        this._state();
        return;
      case 'game-again':
        if (s.step !== 'playing' || !s.st.over || m.r !== s.round + 1) return;
        s.wantThem = true;
        if (s.wantMe) this._round(s.round + 1); else this._state();
        return;
      case 'game-emo':
        if (Number.isInteger(m.e) && m.e >= 0 && m.e < EMOTES.length) this.emit('emote', { from, e: m.e });
        return;
    }
  }

  async _gSignal(from, m) {
    const s = this.s, host = this.isHost(s), member = s.players.includes(from);
    switch (m.t) {
      case 'game-gjoin': {                                   // to the host: someone joins, with their half of the seed
        if (!host || s.step !== 'lobby' || !s.invited.includes(from) || s.players.includes(from) || !HEX32.test(m.s || '')) return;
        if (s.players.length >= (MULTI.has(s.g) ? MAX_MULTI : MAX_TABLE)) { this.core.sendTo(from, { t: 'game-gfull', gid: s.gid }); return; }
        s.players.push(from); s.rnds[from] = m.s;
        for (const id of s.players.slice(1)) this.core.sendTo(id, { t: 'game-globby', gid: s.gid, players: s.players });
        this._state();
        return;
      }
      case 'game-gno': if (host && s.step === 'lobby' && !s.declined.includes(from)) { s.declined.push(from); this._state(); } return;
      case 'game-gfull': if (from === s.host) this._finish('full'); return;
      case 'game-globby':
        if (from !== s.host || s.step !== 'lobby' || !Array.isArray(m.players) || m.players.length > MAX_TABLE || !m.players.every(x => PEER_RE.test(x))) return;
        s.players = m.players; this._state();
        return;
      case 'game-gstart': {                                  // from the host: who plays, and its secret (checked against its hash)
        if (from !== s.host || s.step !== 'lobby' || !Array.isArray(m.players) || m.players[0] !== from || m.players.length < 2 || m.players.length > MAX_TABLE) return;
        if (!m.players.every(x => PEER_RE.test(x)) || new Set(m.players).size !== m.players.length || !m.players.includes(this.core.myId)) return;
        if (!Array.isArray(m.rnds) || m.rnds.length !== m.players.length - 1 || !m.rnds.every(x => HEX32.test(x || '')) || !HEX32.test(m.s || '')) return this._bad();
        if (m.rnds[m.players.indexOf(this.core.myId) - 1] !== s.mine) return this._bad();
        if (hex(await sha256(enc.encode(m.s))) !== s.commit || this.s !== s) return this._bad();
        s.players = m.players; s.me = m.players.indexOf(this.core.myId); s.score = s.players.map(() => 0);
        s.seed = this._seed(m.s, m.rnds);
        s.queue = s.players.map((_, i) => i);
        this._round(1);
        return;
      }
      case 'game-gmv': if (member && s.step === 'playing') this._gMove(from, m); return;
      case 'game-gresign': {
        if (!member || s.step !== 'playing' || m.r !== s.round || s.st.over) return;
        const seat = s.seats.indexOf(s.players.indexOf(from));
        if (seat >= 0) this._resigned(seat);
        return;
      }
      case 'game-gnext':
        if (from !== s.host || s.step !== 'playing' || !s.st.over || m.r !== s.round + 1) return;
        this._round(s.round + 1);
        return;
      case 'game-gleave':
        if (s.step === 'ginvited' && from === s.host) { this._finish('missed'); return; }
        if (member) this._gGone(from);
        return;
      case 'game-gemo':
        if (member && Number.isInteger(m.e) && m.e >= 0 && m.e < EMOTES.length) this.emit('emote', { from, e: m.e });
        return;
    }
  }
}

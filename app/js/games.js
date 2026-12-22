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
// Watching and booking a turn (2.4.0): a member who comes late (or was not invited) watches the game live, from a
// snapshot the host sends (the seed, the moves of this round) and then every move the host passes on; "book your
// turn" makes them a player, at the back of the queue (in the order asked). When the host leaves, the next player
// in the list becomes the host. Members outside the game see that it is going on (the host says so now and then).
// In a game for many (2.4.2) the one who books chooses: sit in as one more player from the next round ('join'), or
// wait for a place ('swap'): after each round the one with the fewest points gives theirs to the first who waits, and
// waits in turn at the back (as in a two-player game, where booking always means the loser's place).
// Teams (2.4.2), in a game for two only, unless the group's owner turned them off: a member joins a player's side (at
// most TEAM_MAX on one side). The side keeps its two seats: its members take the side's turns one after another
// (s.tt counts the side's turns this round), and any of them may make the move, so one who is slow or gone never
// stops the game; the screen invites only the one whose turn it is. Who joins (or leaves) a side counts from the next
// round, the same on every device (the host says which). A side goes to the back of the queue together, and if its
// first player leaves, the next of the side takes the place.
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
const SAY_EVERY = 20000, FRESH = 60000, MAX_WATCH = 16;   // a game going on in a group: said this often, forgotten after; watchers at most
// a player who does not play (since 1.3.8): out of reach or out of the app this long, or this long past the shot
// clock, and the other may take the round; the late one's device is first asked to say "time" itself
const AWAY_CLAIM = 45000, LATE_GRACE = 8000, LATE_CLAIM = 20000, CLAIM_SINCE = '1.3.8';
const MAX_MULTI = 6, MAX_TABLE = 8, TEAM_MAX = 3;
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
    this.going = new Map();            // group → { gid, host, g, who, at }: a game going on there, this device not in it
    core.on('conn-lost', id => {
      const s = this.s; if (!s) return;
      if (s.kind === 'peer' && s.peer === id) this._finish('left');
      else if (s.kind === 'group' && s.players.includes(id)) this._gGone(id);
      else if (s.kind === 'group' && s.watch) s.watch = s.watch.filter(x => x !== id);
    });
    core.on('presence', (id, on) => { if (on) this._say(id); });
    this.sayTimer = setInterval(() => { this._say(); this._expire(); }, SAY_EVERY);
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
    const me = s.players.indexOf(this.core.myId), cap = s.kind === 'group' && me >= 0 ? this.capOf(s, me) : me;
    return s.seats.findIndex(i => i === cap);
  }
  myTurn() {
    const s = this.s;
    if (!s || s.step !== 'playing' || !s.st || s.st.over) return false;
    if (s.kind === 'local') return !s.ai || s.st.turn === 0;
    return this.mover(s, s.st.turn) === this.core.myId;
  }
  /** A side of a game for two (indices in s.players): its first player, then those who joined it, from round r. */
  teamOf(s, cap, r = s.round) {
    const out = [cap];
    for (const x of s.mates || []) if (x.cap === cap && x.r <= r && !(x.end <= r) && !s.gone.includes(x.i)) out.push(x.i);
    return out;
  }
  /** The side this player is on now (its first player), or the player itself. */
  capOf(s, i) { const x = (s.mates || []).find(x => x.i === i && x.r <= s.round && !(x.end <= s.round)); return x ? x.cap : i; }
  /** Whose turn it is at seat k: the side's members one after another. */
  mover(s, k) {
    if (s.kind !== 'group' || MULTI.has(s.g) || !(s.mates || []).length) return this.seatId(s, k);
    const team = this.teamOf(s, s.seats[k]);
    return s.players[team[((s.tt || [])[k] || 0) % team.length]];
  }
  /** May this member move for seat k (any of its side: nobody waits for one who is slow or gone). */
  _mayMove(s, k, id) {
    if (s.kind !== 'group' || MULTI.has(s.g)) return this.seatId(s, k) === id;
    return this.teamOf(s, s.seats[k]).includes(s.players.indexOf(id));
  }
  /** Teams allowed in this group's games (its owner may turn them off). */
  teamsOk(s = this.s) { if (!s || s.kind !== 'group' || MULTI.has(s.g)) return false; const g = this.core.groups.get(s.grp); return !!g && g.teams !== false; }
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
    if (s.kind === 'group' && s.watchAsk) { this.core.sendTo(s.host, { t: 'game-gunwatch', gid: s.gid }); this._finish('done'); return; }
    if (s.kind === 'group') { this.core.sendTo(s.host, { t: 'game-gno', gid: s.gid }); this._finish('declined'); return; }
    this._send({ t: 'game-no' }); this._finish('declined');
  }
  /** Leave (or cancel the invitation). */
  leave() {
    const s = this.s; if (!s) return;
    if (s.kind === 'local') { this._finish('done'); return; }
    if (s.kind === 'group') {
      if (s.step === 'ginvited') { this.decline(); return; }
      if (this.watching(s)) { this.core.sendTo(s.host, { t: 'game-gunwatch', gid: s.gid }); this._finish('done'); return; }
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
    else if (s.kind === 'group') { this._gBroadcast({ t: 'game-gmv', r: s.round, n: s.st.n, mv }); s.mvs.push(mv); }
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
    if (!s || s.kind !== 'group' || s.step !== 'ginvited' || s.watchAsk) return;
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
    s.watch = [];
    this._round(1);
    this._say();
  }

  /** The host: someone who came late or asked to watch gets the table, then everything that happens at it. */
  _gWatcher(id, late) {
    const s = this.s;
    s.watch = (s.watch || []).filter(x => x !== id);
    if (s.watch.length >= MAX_WATCH) { this.core.sendTo(id, { t: 'game-gfull', gid: s.gid }); return; }
    s.watch.push(id);
    this.core.sendTo(id, this._snap(s));
    this._state();
  }
  /** A new player (booked a turn): at the back of the queue, no rounds won yet. as: 'join' | 'swap' (games for many). */
  _added(id, as, cap, r) {
    const s = this.s;
    let i = s.players.indexOf(id);
    if (i >= 0) s.gone = s.gone.filter(x => x !== i);
    else { s.players.push(id); s.score.push(0); i = s.players.length - 1; }
    s.mates = (s.mates || []).filter(x => x.i !== i);
    if (as === 'team' && cap >= 0) { s.queue = (s.queue || []).filter(x => x !== i); s.bench = (s.bench || []).filter(x => x !== i); s.mates.push({ i, cap, r }); }
    else if (MULTI.has(s.g)) this._seatAs(i, as); else s.queue.push(i);
    if (id === this.core.myId) { s.me = i; s.booking = false; }
    this._state(); this._say();
    // two at the table and nobody else had come: the next round can start
  }

  _seed(secret, rnds) { return secret + rnds.join(''); }
  _gBroadcast(o) {
    const s = this.s; if (!s) return;
    for (const id of s.players) if (id !== this.core.myId && !s.gone.includes(s.players.indexOf(id))) this.core.sendTo(id, { ...o, gid: s.gid });
    this._relay(this.core.myId, o);
  }
  /** The host passes what happens at the table on to those watching. */
  _relay(by, o) {
    const s = this.s;
    if (!s || !this.isHost(s) || !s.watch || !s.watch.length) return;
    for (const id of s.watch) this.core.sendTo(id, { t: 'game-grelay', gid: s.gid, by, m: { ...o, gid: s.gid } });
  }
  /** Watching only: in the group's game but not (or no longer) one of its players. */
  watching(s = this.s) { return !!s && s.kind === 'group' && s.step === 'playing' && !this._isIn(s, this.core.myId); }
  /** Still at this game's table (a player who has not left). */
  _isIn(s, id) { const i = s.players.indexOf(id); return i >= 0 && !s.gone.includes(i); }
  /** Where this device is in the queue (0, 1: at the table), or -1. */
  myPlace(s = this.s) { if (!s || !s.queue) return -1; return s.queue.indexOf(s.players.indexOf(this.core.myId)); }

  /** Watch the game going on in a group (asked of its host). */
  watch(grp) {
    if (this.s) return 'busy';
    const a = this.going.get(grp);
    if (!a || !this.core.isOnline(a.host)) return 'none';
    this.s = { kind: 'group', grp, gid: a.gid, t0: Date.now(), host: a.host, players: [a.host], seats: [0], g: a.g, o: GAMES[a.g].options({}), me: -1, step: 'ginvited', watchAsk: true,
      score: [0], rounds: 0, gone: [], pend: new Map() };
    const n = this.s;
    n.timer = setTimeout(() => { if (this.s === n && n.step === 'ginvited') this._finish('missed'); }, 15000);
    this.core.sendTo(a.host, { t: 'game-gwatch', gid: a.gid });
    this._state();
    return 'ok';
  }
  /** Book a turn: play the next round against the winner, after those who booked before. In a game for many,
   *  as: 'join' (one more at the table) or 'swap' (the place of the one with the fewest points). */
  book(as = 'join', cap) {
    const s = this.s;
    if (!s || s.kind !== 'group' || s.step !== 'playing') return;
    if (as === 'team') { if (!this.teamsOk(s) || !PEER_RE.test(cap || '')) return; }
    else as = MULTI.has(s.g) && as === 'swap' ? 'swap' : 'join';
    if (this.watching(s)) { s.booking = true; this.core.sendTo(s.host, { t: 'game-gbook', gid: s.gid, as, cap: as === 'team' ? cap : undefined }); this._state(); return; }
    const i = s.players.indexOf(this.core.myId);
    if (as === 'team') return;                                 // a side is joined from watching (the host keeps the count)
    if (i >= 0 && (s.bench || []).includes(i) && !(s.wait || []).includes(i)) { this._gBroadcast({ t: 'game-gsit', on: true, as }); this._sit(i, true, as); }
  }
  /** The sides one may join: the players of the queue, with how many are on each side (next round). */
  sides(s = this.s) {
    if (!this.teamsOk(s)) return [];
    return (s.queue || []).filter(i => !s.gone.includes(i)).map(i => ({ id: s.players[i], n: this.teamOf(s, i, s.round + 1).length })).filter(x => x.n < TEAM_MAX);
  }
  /** This device on a side (not its first player): that player's id, or null. */
  myCap(s = this.s) { const i = s ? s.players.indexOf(this.core.myId) : -1; const x = i < 0 ? null : (s.mates || []).find(x => x.i === i && !(x.end <= s.round + 1)); return x ? s.players[x.cap] : null; }
  /** A game for many: 'join' sits at the table from the next round; 'swap' waits (benched) for a loser's place. */
  /** Off a side from round r: watching again (it may book once more). */
  _leaveSide(i, r) {
    const s = this.s;
    for (const x of s.mates || []) if (x.i === i && !(x.end <= r)) { if (x.r >= r) x.end = x.r; else x.end = r; }
    s.mates = (s.mates || []).filter(x => !(x.end <= x.r));
    s.bench = (s.bench || []).filter(x => x !== i); s.bench.push(i);
    this._state(); this._say();
  }
  _seatAs(i, as) {
    const s = this.s;
    s.bench = (s.bench || []).filter(x => x !== i); s.wait = (s.wait || []).filter(x => x !== i);
    if (as === 'swap') { s.bench.push(i); s.wait.push(i); }
  }
  /** Waiting for a loser's place: how many wait before this device (0: next), or -1. */
  myWait(s = this.s) { const i = s ? s.players.indexOf(this.core.myId) : -1; return i < 0 ? -1 : (s.wait || []).indexOf(i); }
  /** Give the booked turn back (still watching). Only while not at the table. */
  unbook() {
    const s = this.s, i = s ? s.players.indexOf(this.core.myId) : -1;
    if (i >= 0 && s.step === 'playing' && this.myCap(s)) { const r = s.round + 1; this._gBroadcast({ t: 'game-gsit', on: false, team: 1, r }); this._leaveSide(i, r); return; }
    if (i < 0 || s.step !== 'playing' || s.seats.includes(i) && !s.st.over) return;
    if ((s.bench || []).includes(i) && !(s.wait || []).includes(i)) return;
    this._gBroadcast({ t: 'game-gsit', on: false }); this._sit(i, false);
  }
  _sit(i, on, as) {
    const s = this.s;
    s.bench = (s.bench || []).filter(x => x !== i);
    s.queue = (s.queue || []).filter(x => x !== i);
    s.wait = (s.wait || []).filter(x => x !== i);
    if (on) { s.queue.push(i); if (MULTI.has(s.g) && as === 'swap') { s.bench.push(i); s.wait.push(i); } } else s.bench.push(i);
    this._state(); this._say();
  }
  _sitting(s) { return this._active(s).filter(i => !(s.bench || []).includes(i)).length; }

  /** The host tells the online members outside the game that it is going on (and who plays). */
  _say(to) {
    const s = this.s;
    if (!s || s.kind !== 'group' || s.step !== 'playing' || !this.isHost(s)) return;
    const g = this.core.groups.get(s.grp); if (!g) return;
    const who = this._active(s).filter(i => !(s.bench || []).includes(i)).map(i => s.players[i]);
    const msg = { t: 'game-gon', gid: s.gid, grp: s.grp, g: s.g, who };
    for (const id of g.members) if ((!to || id === to) && id !== this.core.myId && !this._isIn(s, id) && !(s.watch || []).includes(id) && this.core.isOnline(id)) this.core.sendTo(id, msg);
  }
  _sayOff(s) {
    const g = this.core.groups.get(s.grp); if (!g) return;
    for (const id of g.members) if (id !== this.core.myId && this.core.isOnline(id)) this.core.sendTo(id, { t: 'game-goff', gid: s.gid, grp: s.grp });
  }
  _expire() { for (const [k, a] of this.going) if (Date.now() - a.at > FRESH) { this.going.delete(k); this.emit('going', k); } }
  /** The game going on in a group, this device not in it: { gid, host, g, who } or null. */
  goingIn(grp) { const a = this.going.get(grp); return a && Date.now() - a.at <= FRESH && !(this.s && this.s.gid === a.gid) ? a : null; }

  /** What a watcher needs to see the table as it is: the seed, the queue, the score, and the moves of this round. */
  _snap(s) {
    return { t: 'game-gsnap', gid: s.gid, grp: s.grp, g: s.g, o: s.o, players: s.players, seed: s.seed, round: s.round, seats: s.seats, first: s.first, queue: s.queue,
      score: s.score, gone: s.gone, bench: s.bench || [], wait: s.wait || [], mates: s.mates || [], tt: s.tt || [], rounds: s.rounds, mvs: s.mvs, result: s.st.over ? s.result : null, lastWinner: s.lastWinner ?? null };
  }
  async _fromSnap(from, m) {
    const s = this.s;
    const idx = a => Array.isArray(a) && a.length <= MAX_TABLE && a.every(i => Number.isInteger(i) && i >= 0 && i < m.players.length);
    if (!Array.isArray(m.players) || m.players.length < 2 || m.players.length > MAX_TABLE || !m.players.every(x => PEER_RE.test(x)) || new Set(m.players).size !== m.players.length) return this._finish('error');
    if (!m.players.includes(from) || !known(m.g) || m.g !== s.g || typeof m.seed !== 'string' || m.seed.length > 400 || !Number.isInteger(m.round) || m.round < 1) return this._finish('error');
    if (!idx(m.seats) || m.seats.length < 2 || !idx(m.queue) || !idx(m.gone) || !idx(m.bench) || !idx(m.wait || []) || !Array.isArray(m.score) || m.score.length !== m.players.length || !m.score.every(Number.isInteger)) return this._finish('error');
    if (!Array.isArray(m.mvs) || m.mvs.length > 5000 || ![0, 1].includes(m.first) && !MULTI.has(m.g)) return this._finish('error');
    const o = GAMES[m.g].options(m.o);
    let st = GAMES[m.g].init(o, m.first, m.seed + ':' + m.round, m.seats.length);
    for (const mv of m.mvs) { const nx = GAMES[m.g].move(st, st.turn, mv); if (!nx) return this._finish('error'); st = nx; }
    const okMate = x => x && Number.isInteger(x.i) && Number.isInteger(x.cap) && x.i !== x.cap && x.i >= 0 && x.cap >= 0 && x.i < m.players.length && x.cap < m.players.length && Number.isInteger(x.r) && (x.end === undefined || Number.isInteger(x.end));
    const mates = Array.isArray(m.mates) && m.mates.length <= MAX_TABLE * 2 && m.mates.every(okMate) ? m.mates.map(x => ({ i: x.i, cap: x.cap, r: x.r, end: x.end })) : [];
    const tt = Array.isArray(m.tt) && m.tt.length <= m.seats.length && m.tt.every(n => n == null || (Number.isInteger(n) && n >= 0 && n < 1e6)) ? m.tt.map(n => n || 0) : [];
    clearTimeout(s.timer);
    Object.assign(s, { host: from, o, players: m.players, seed: m.seed, round: m.round, seats: m.seats, first: m.first, queue: m.queue, score: m.score, gone: m.gone, bench: m.bench, wait: (m.wait || []).filter(i => m.bench.includes(i)), mates, tt,
      rounds: Number.isInteger(m.rounds) ? m.rounds : 0, mvs: [...m.mvs], st, me: m.players.indexOf(this.core.myId), lastWinner: Number.isInteger(m.lastWinner) ? m.lastWinner : undefined,
      step: 'playing', movedAt: Date.now(), result: null, pend: new Map() });
    s.late = !s.watchAsk;
    if (m.result && !st.over && Number.isInteger(m.result.winner) && m.result.winner >= -2 && m.result.winner < m.seats.length) { s.st = { ...st, over: true, winner: m.result.winner }; s.result = { winner: m.result.winner, why: String(m.result.why || 'end').slice(0, 12) }; }
    else if (st.over) s.result = { winner: st.winner, why: st.why || 'end' };
    this.going.delete(s.grp); this.emit('going', s.grp);
    this._state();
    this.emit('watch', s);
  }
  _active(s) { return s.players.map((_, i) => i).filter(i => !s.gone.includes(i)); }

  /** A player left or lost the connection. */
  _gGone(id) {
    const s = this.s, i = s.players.indexOf(id);
    if (i < 0 || s.gone.includes(i)) return;
    if (id === s.host && s.step !== 'playing') { this._finish('hostleft'); return; }
    if (s.step === 'lobby') { s.players.splice(i, 1); this._state(); return; }
    s.gone.push(i);
    const side = (s.mates || []).filter(x => x.cap === i && !(x.end <= s.round + 1) && !s.gone.includes(x.i));
    if (side.length) {
      // the first player of a side left: the next of the side takes its place (in the queue and at the table)
      const nx = side[0].i;
      s.mates = s.mates.filter(x => x !== side[0]);
      for (const x of s.mates) if (x.cap === i) x.cap = nx;
      s.queue = (s.queue || []).map(x => x === i ? nx : x);
      s.seats = s.seats.map(x => x === i ? nx : x);
    }
    s.queue = (s.queue || []).filter(x => x !== i);
    if (id === s.host) {
      // the host left a game going on: the next player in the list hosts it now (every device works out the same one)
      const next = this._active(s)[0];
      if (next === undefined) { this._finish('hostleft'); return; }
      s.host = s.players[next];
      if (this.isHost(s)) { s.watch = []; this._say(); }
      // a watcher asks the new host for the table (it does not know who was watching)
      else if (this.watching(s)) this.core.sendTo(s.host, { t: 'game-gwatch', gid: s.gid, again: true });
    }
    this.emit('gone', { s, id });
    if (this._active(s).length < 2) { this._finish('alone'); return; }
    if (this._sitting(s) < 2) { const b = (s.bench || []).find(x => !s.gone.includes(x)); if (b !== undefined) this._sit(b, true); }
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
    s.round = r; s.wantMe = s.wantThem = false; s.result = null; s.tt = [];
    let np = 2;
    if (s.kind === 'group') {
      const act = this._active(s);
      if (MULTI.has(s.g)) { const sit = act.filter(i => !(s.bench || []).includes(i)); np = sit.length; const k = (r - 1) % np; s.seats = [...sit.slice(k), ...sit.slice(0, k)]; s.first = 0; }
      else { s.queue = (s.queue || act).filter(i => act.includes(i)); s.seats = [s.queue[0], s.queue[1]]; s.first = r % 2 === 1 ? 0 : 1; }
      s.mvs = [];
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
    if (s.kind === 'group' && s.st && next.turn !== s.st.turn) { s.tt ||= []; s.tt[s.st.turn] = (s.tt[s.st.turn] || 0) + 1; }   // a side's turn passed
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
    const meI = s.players.indexOf(this.core.myId), mine = s.kind === 'group' && meI >= 0 ? this.capOf(s, meI) : meI;   // on a side: its result
    if (s.kind === 'group' && !s.seats.includes(mine)) { /* watching this round: not this device's result */ }
    else if (winner === -1) s.wld[2]++; else if (winner >= 0) s.wld[s.seats[winner] === mine ? 0 : 1]++;
    this._record(s);
    if (s.kind === 'group' && !MULTI.has(s.g) && s.queue && s.queue.length > 2) {
      // the winner stays at the table; the other (both after a draw, the one who sat longer first) waits at the back
      const [a, b, ...rest] = s.queue;
      s.queue = winner === 0 ? [a, ...rest, b] : [b, ...rest, a];
    }
    if (s.kind === 'group' && MULTI.has(s.g) && winner !== -2 && Array.isArray(s.st.pts)) {
      // a game for many: the first who waits for a place takes the one of the fewest points (the last of them after
      // a tie), who waits in turn at the back; every device does the same, so all agree
      const act = this._active(s);
      s.wait = (s.wait || []).filter(i => act.includes(i));
      if (s.wait.length) {
        const pts = s.st.pts, low = Math.min(...pts);
        let seat = -1; for (let k = 0; k < s.seats.length; k++) if (pts[k] === low) seat = k;
        const out = s.seats[seat], w = s.wait.shift();
        if (out !== undefined) { s.bench = (s.bench || []).filter(x => x !== w && x !== out); s.bench.push(out); s.wait.push(out); }
      }
    }
    this._state();
    this.emit('round', s);
  }

  /**
   * The game history (kept apart from the chat: clearing a chat does not clear it). One entry per sitting, updated
   * after every round: with whom, which game and options, when it began and ended, and the rounds won, lost, drawn.
   */
  _record(s) {
    if (!s.rounds || (s.kind === 'group' && !(s.wld || []).some(Boolean))) return;           // only watched: nothing of this device's to keep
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
    if (s.kind === 'group' && s.step === 'playing' && s.host === this.core.myId) {
      for (const id of s.watch || []) this.core.sendTo(id, { t: 'game-grelay', gid: s.gid, by: this.core.myId, m: { t: 'game-gleave', gid: s.gid } });
      if (this._active(s).length < 2 || reason !== 'done') this._sayOff(s);
    }
    if (s.kind === 'peer' && (s.rounds > 0 || s.step === 'playing')) this.core.logGame(s.peer, { g: s.g, o: s.o, me: s.me, score: [s.score[s.me], s.score[1 - s.me]], rounds: s.rounds, ts: Date.now() });
    if (s.kind === 'group' && s.rounds > 0 && s.players.includes(this.core.myId)) {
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
    if (!this._mayMove(s, s.st.turn, from)) return this._bad();
    const next = GAMES[s.g].move(s.st, s.st.turn, m.mv);
    if (!next) return this._bad();                                     // the rules refuse it: never applied
    s.mvs.push(m.mv);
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
    if (m.t === 'game-gon' || m.t === 'game-goff') {
      const group = this.core.groups.get(m.grp);
      if (!GRP_RE.test(m.grp || '') || !group || group.removed || !group.members.includes(from)) return;
      if (m.t === 'game-goff') { if (this.going.get(m.grp)?.gid === m.gid) { this.going.delete(m.grp); this.emit('going', m.grp); } return; }
      if (!known(m.g) || !Array.isArray(m.who) || m.who.length > MAX_TABLE || !m.who.every(x => PEER_RE.test(x) && group.members.includes(x))) return;
      this.going.set(m.grp, { gid: m.gid, host: from, g: m.g, who: m.who, at: Date.now() });
      this.emit('going', m.grp);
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
    const s = this.s, host = this.isHost(s), member = s.players.includes(from), seated = this._isIn(s, from);
    const inGroup = id => { const g = this.core.groups.get(s.grp); return !!g && !g.removed && g.members.includes(id); };
    // the host passes on to the watchers what the players send it
    if (host && member && s.step === 'playing' && ['game-gmv', 'game-gresign', 'game-gnext', 'game-gleave', 'game-gemo', 'game-gsit'].includes(m.t)) this._relay(from, m);
    switch (m.t) {
      case 'game-gjoin':                                     // to the host: someone joins, with their half of the seed
        if (host && s.step === 'playing' && inGroup(from) && !seated) { this._gWatcher(from, true); return; }   // too late to sit down: watches
      {
        if (!host || s.step !== 'lobby' || !s.invited.includes(from) || s.players.includes(from) || !HEX32.test(m.s || '')) return;
        if (s.players.length >= (MULTI.has(s.g) ? MAX_MULTI : MAX_TABLE)) { this.core.sendTo(from, { t: 'game-gfull', gid: s.gid }); return; }
        s.players.push(from); s.rnds[from] = m.s;
        for (const id of s.players.slice(1)) this.core.sendTo(id, { t: 'game-globby', gid: s.gid, players: s.players });
        this._state();
        return;
      }
      case 'game-gwatch':                                    // to the host: a member asks to watch
        if (host && s.step === 'playing' && inGroup(from) && !seated) this._gWatcher(from, false);
        return;
      case 'game-gunwatch': if (host && s.watch) { s.watch = s.watch.filter(x => x !== from); this._say(from); } return;
      case 'game-gbook': {                                   // to the host: a watcher books a turn
        if (!host || s.step !== 'playing' || seated || !(s.watch || []).includes(from)) return;
        const back = s.players.indexOf(from);                  // a player who had left comes back, in the same place
        if (back < 0 && s.players.length >= (MULTI.has(s.g) ? MAX_MULTI : MAX_TABLE)) { this.core.sendTo(from, { t: 'game-gfull', gid: s.gid }); return; }
        const as = m.as === 'team' ? 'team' : MULTI.has(s.g) && m.as === 'swap' ? 'swap' : 'join';
        if (as === 'join' && MULTI.has(s.g) && this._sitting(s) >= MAX_MULTI) { this.core.sendTo(from, { t: 'game-gfull', gid: s.gid }); return; }
        let cap = -1;
        if (as === 'team') {
          cap = s.players.indexOf(m.cap);
          // a side of a player in the queue (not itself on a side), not full, teams allowed in this group
          if (!this.teamsOk(s) || cap < 0 || s.gone.includes(cap) || !(s.queue || []).includes(cap) || this.teamOf(s, cap, s.round + 1).length >= TEAM_MAX) { this.core.sendTo(from, { t: 'game-gfull', gid: s.gid }); return; }
        }
        const m2 = { t: 'game-gadd', id: from, n: back >= 0 ? back : s.players.length, as, cap: as === 'team' ? m.cap : undefined, r: s.round + 1 };
        this._gBroadcast(m2);                                // to the players (and passed on to the watchers)
        this._added(from, as, cap, s.round + 1);
        s.watch = s.watch.filter(x => x !== from);
        this.core.sendTo(from, { ...m2, gid: s.gid });
        return;
      }
      case 'game-gadd':                                      // from the host: a new player, at the back of the queue
        if (from !== s.host || s.step !== 'playing' || !PEER_RE.test(m.id || '') || !inGroup(m.id) || this._isIn(s, m.id)) return;
        if (!(m.n === s.players.length && !s.players.includes(m.id) && s.players.length < MAX_TABLE) && !(s.players[m.n] === m.id)) return;
        if (m.as === 'team') {
          const cap = s.players.indexOf(m.cap);
          if (cap < 0 || !Number.isInteger(m.r) || m.r < s.round || m.r > s.round + 2 || !this.teamsOk(s)) return;
          this._added(m.id, 'team', cap, m.r);
          return;
        }
        this._added(m.id, m.as === 'swap' ? 'swap' : 'join');
        return;
      case 'game-gsit':                                      // a player gives back (or books again) a turn
        if (seated && s.step === 'playing' && m.team && !m.on) { const i = s.players.indexOf(from); if (Number.isInteger(m.r) && m.r >= s.round && m.r <= s.round + 2) this._leaveSide(i, m.r); return; }
        if (seated && s.step === 'playing') { const i = s.players.indexOf(from); if (m.on ? (s.bench || []).includes(i) && !(s.wait || []).includes(i) : !s.seats.includes(i) || s.st.over) this._sit(i, !!m.on, m.as === 'swap' ? 'swap' : 'join'); }
        return;
      case 'game-gsnap':
        if (from === s.host && (s.step === 'ginvited' || s.step === 'lobby' || this.watching(s))) await this._fromSnap(from, m);
        return;
      case 'game-gno': if (host && s.step === 'lobby' && !s.declined.includes(from)) { s.declined.push(from); this._state(); } return;
      case 'game-gfull': if (from === s.host) { if (s.booking) { s.booking = false; this.emit('full', s); this._state(); } else this._finish('full'); } return;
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
      case 'game-grelay': {                                  // to a watcher, from the host: what happened at the table
        if (from !== s.host || !this.watching(s) || !m.m || typeof m.m !== 'object' || m.m.gid !== s.gid) return;
        const t = m.m.t;
        if (!['game-gmv', 'game-gresign', 'game-gnext', 'game-gleave', 'game-gemo', 'game-gadd', 'game-gsit'].includes(t) || !s.players.includes(m.by)) return;
        if (t === 'game-gadd') { if (m.by === s.host) return this._gSignal(from, m.m); return; }
        return this._gSignal(m.by, m.m);
      }
      case 'game-gemo':
        if (member && Number.isInteger(m.e) && m.e >= 0 && m.e < EMOTES.length) this.emit('emote', { from, e: m.e });
        return;
    }
  }
}

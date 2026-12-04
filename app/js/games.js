// Two-player games between two contacts, over the same encrypted, authenticated channel as the messages.
// One game at a time. Each device keeps the board and checks every move with the same rules (game-rules.js):
// a move the rules refuse ends the game rather than being applied, so neither side can cheat by sending one.
//
// Where a game needs chance (the pictures of "odd one out"), both devices make the seed together:
// the inviter commits to a secret (sends only its hash), the other sends its own, then the inviter reveals
// its secret, which is checked against the hash. Neither side can steer the seed.
import { GAMES } from './game-rules.js';
import { randomId, hex, random, sha256, enc } from './crypto.js';

const ID_RE = /^[0-9a-f]{24}$/, HEX64 = /^[0-9a-f]{64}$/, HEX32 = /^[0-9a-f]{32}$/;
const INVITE_TIMEOUT = 60000;
const known = g => typeof g === 'string' && Object.hasOwn(GAMES, g);   // never an inherited name such as "constructor"

export class Games {
  constructor(core) {
    this.core = core;
    this.s = null;                     // the current session
    this.handlers = {};
    core.on('game', (from, m) => this._signal(from, m).catch(e => console.error(e)));
    core.on('conn-lost', id => { if (this.s && this.s.peer === id) this._finish('left'); });
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  _state() { this.emit('state', this.s); }

  /** Invite a contact. Returns 'ok', 'busy', 'offline' or 'bad'. */
  async invite(peer, g, opts) {
    if (this.s) return 'busy';
    if (!known(g)) return 'bad';
    if (!this.core.isOnline(peer)) return 'offline';
    const secret = hex(random(16));
    const s = this.s = { gid: randomId(), peer, g, o: GAMES[g].options(opts), me: 0, step: 'inviting', secret, score: [0, 0], rounds: 0 };
    s.timer = setTimeout(() => { if (this.s === s && s.step === 'inviting') { this._send({ t: 'game-end' }); this._finish('noanswer'); } }, INVITE_TIMEOUT);
    this._state();
    this._send({ t: 'game-inv', g, o: s.o, h: hex(await sha256(enc.encode(secret))) });
    return 'ok';
  }

  accept() {
    const s = this.s;
    if (!s || s.step !== 'invited') return;
    clearTimeout(s.timer);
    s.mine = hex(random(16));
    s.step = 'starting';
    this._send({ t: 'game-ok', s: s.mine });
    this._state();
  }
  decline() { const s = this.s; if (!s) return; this._send({ t: 'game-no' }); this._finish('declined'); }
  /** Leave (or cancel the invitation). */
  leave() { const s = this.s; if (!s) return; this._send({ t: 'game-end' }); this._finish(s.step === 'inviting' ? 'cancelled' : 'done'); }

  myTurn() { const s = this.s; return !!s && s.step === 'playing' && !s.st.over && s.st.turn === s.me; }

  /** A move by this device: checked by the rules, applied, then sent. */
  play(mv) {
    const s = this.s;
    if (!this.myTurn()) return false;
    const next = GAMES[s.g].move(s.st, s.me, mv);
    if (!next) return false;
    this._send({ t: 'game-mv', r: s.round, n: s.st.n, mv });
    this._apply(next);
    return true;
  }

  resign() {
    const s = this.s;
    if (!s || s.step !== 'playing' || s.st.over) return;
    this._send({ t: 'game-resign', r: s.round });
    this._roundOver(1 - s.me, 'resign');
  }

  /** Ask for another round; it starts when both sides have asked. */
  again() {
    const s = this.s;
    if (!s || s.step !== 'playing' || !s.st.over || s.wantMe) return;
    s.wantMe = true;
    this._send({ t: 'game-again', r: s.round + 1 });
    if (s.wantThem) this._round(s.round + 1); else this._state();
  }

  // ------------------------------------------------------------------ inside
  _send(o) { const s = this.s; if (s) this.core.sendTo(s.peer, { ...o, gid: s.gid }); }

  _round(r) {
    const s = this.s;
    // the first round: the one who invited begins; then the winner of the last round, or after a draw the other one
    s.first = r === 1 ? 0 : s.lastWinner === 0 || s.lastWinner === 1 ? s.lastWinner : 1 - s.first;
    s.round = r; s.wantMe = s.wantThem = false; s.result = null;
    s.st = GAMES[s.g].init(s.o, s.first, s.seed + ':' + r);
    s.step = 'playing';
    this._state();
  }

  _apply(next) {
    const s = this.s;
    s.st = next;
    if (next.over) this._roundOver(next.winner, next.why || 'end'); else this._state();
  }

  _roundOver(winner, why) {
    const s = this.s;
    if (!s.st.over) s.st = { ...s.st, over: true, winner };
    s.result = { winner, why };
    s.lastWinner = winner;
    if (winner === 0 || winner === 1) s.score[winner]++;
    s.rounds++;
    this._state();
    this.emit('round', s);
  }

  _finish(reason) {
    const s = this.s;
    if (!s) return;
    this.s = null;
    clearTimeout(s.timer);
    if (s.rounds > 0 || (s.step === 'playing')) this.core.logGame(s.peer, { g: s.g, o: s.o, me: s.me, score: [s.score[s.me], s.score[1 - s.me]], rounds: s.rounds, ts: Date.now() });
    this.emit('ended', { ...s, reason });
    this._state();
  }

  async _signal(from, m) {
    if (!ID_RE.test(m.gid || '')) return;
    const s = this.s;
    if (m.t === 'game-inv') {
      if (s) { if (s.gid !== m.gid) this.core.sendTo(from, { t: 'game-busy', gid: m.gid }); return; }
      if (!known(m.g) || !HEX64.test(m.h || '')) return;
      const n = this.s = { gid: m.gid, peer: from, g: m.g, o: GAMES[m.g].options(m.o), me: 1, step: 'invited', commit: m.h, score: [0, 0], rounds: 0 };
      n.timer = setTimeout(() => { if (this.s === n && n.step === 'invited') this._finish('missed'); }, INVITE_TIMEOUT + 5000);
      this._state();
      this.emit('invite', n);
      return;
    }
    if (!s || s.gid !== m.gid || s.peer !== from) return;
    const bad = () => { this._send({ t: 'game-end' }); this._finish('error'); };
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
        if (s.step === 'playing' && m.r === s.round && s.st.over) return;   // crossed with a resignation: dropped
        if (s.step !== 'playing' || m.r !== s.round || m.n !== s.st.n) return bad();
        const next = GAMES[s.g].move(s.st, 1 - s.me, m.mv);
        if (!next) return bad();                             // the rules refuse it: never applied
        this._apply(next);
        return;
      }
      case 'game-resign':
        if (s.step !== 'playing' || m.r !== s.round || s.st.over) return;
        this._roundOver(s.me, 'resign');
        return;
      case 'game-again':
        if (s.step !== 'playing' || !s.st.over || m.r !== s.round + 1) return;
        s.wantThem = true;
        if (s.wantMe) this._round(s.round + 1); else this._state();
        return;
    }
  }
}

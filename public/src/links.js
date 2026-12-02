// Ladders and lifts of set pieces (the TV tower). The server moves the player (server/gametower.go): E at either end of a ladder
// asks to climb it; in a lift, E offers its stops. While the server keeps the player on the ladder the browser slides them along
// it (no walking, no weapons); a lift ride holds them still behind its doors until they arrive.
export class Links {
  constructor(game) { this.g = game; this.pending = null; }
  get W() { return this.g.world; }
  pickTest(test) {
    const G = this.g, P = G.player, W = this.W; if (!W || !W.nearTiles || P.climb) return;
    const feet = P.pos.y || 0;
    for (const t of W.nearTiles) for (const l of (t.nd && t.nd.links) || []) {
      if (l.type === 'ladder') {
        for (const [end, q] of [['foot', l.a], ['top', l.b]]) {
          if (Math.hypot(q[0] - P.pos.x, q[2] - P.pos.z) > 1.6 || Math.abs(q[1] - feet) > 1.2) continue;
          test(q[0], q[1] + (end === 'foot' ? 1.2 : 0.3), q[2], 0.55, () => ({ type: 'ladder', o: l, end, title: 'Ladder' }));
        }
      } else if (l.type === 'lift') {
        if (Math.hypot(l.a[0] - P.pos.x, l.a[2] - P.pos.z) > 2.4) continue;
        const stop = (l.stops || []).find((s) => Math.abs(s - feet) < 1.2); if (stop === undefined) continue;
        test(l.a[0], stop + 1.2, l.a[2], 1.0, () => ({ type: 'lift', o: l, stop, title: 'Lift' }));
      }
    }
  }
  actions(tg) {
    const l = tg.o, A = [];
    if (tg.type === 'ladder') A.push([tg.end === 'foot' ? 'Climb up the ladder' : 'Climb down the ladder', () => this.go(l)]);
    if (tg.type === 'lift') {
      const base = l.stops[0];
      for (const s of l.stops) if (Math.abs(s - tg.stop) > 0.6) A.push([s === base ? 'Lift down to the ground floor' : `Lift to ${Math.round(s - base)} m`, () => this.go(l, s)]);
    }
    return A;
  }
  go(l, to) {
    const G = this.g; if (!G.mp || G.player.climb) return;
    this.pending = l; G.mp.send({ t: 'link', id: l.id, to });
  }
  // the server's answer: start the climb / ride (it moves me at the end with a fix)
  onLinked(m) {
    const G = this.g, P = G.player;
    if (!m.ok) { G.msg(m.why || 'You cannot.', 'warn'); this.pending = null; return; }
    P.climb = { kind: m.kind, t: 0, dur: m.dur, from: [P.pos.x, P.pos.y, P.pos.z], to: [m.x, m.y, m.z] };
    G.msg(m.kind === 'ladder' ? (m.y > P.pos.y ? 'You climb the ladder.' : 'You climb down.') : 'The lift doors close.', '');
    if (m.kind === 'lift') G.audio.play('doorClose', P.pos.x, P.pos.z);
  }
  // the server put me at the end
  arrive() { const P = this.g.player; if (P.climb && P.climb.kind === 'lift') this.g.msg('The lift doors open.', ''); P.climb = null; this.pending = null; }
}

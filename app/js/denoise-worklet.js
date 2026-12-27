// Voice isolation (2.4.5): RNNoise (xiph.org, BSD-3-Clause; built from its source by tools/rnnoise/build.sh) on the
// audio thread. Unlike the gate before it, it takes the noise out from under the words too, frame by frame (10 ms).
// The compiled module comes from the page (voice.js); nothing is fetched here. At 48 kHz, one channel.
//   processorOptions: { module: WebAssembly.Module, floor: 0..0.2 }
//     floor: how much of the sound as it was is kept under the cleaned one (0.03 = −30 dB): the voice keeps its body,
//     and no "underwater" sound when the noise is loud.

const N = 480;              // RNNoise's frame: 10 ms at 48 kHz
const SCALE = 32768;        // RNNoise works on the 16-bit range

class Denoise extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = (o && o.processorOptions) || {};
    this.floor = Math.min(0.2, Math.max(0, Number(p.floor) || 0));
    // 2.5.2: while someone speaks, more of the voice as it was comes back under the cleaned one (its body, its breath),
    // hidden by the voice itself; between words only the floor, as before. g follows RNNoise's voice probability.
    this.voiced = Math.min(0.5, Math.max(this.floor, Number(p.voiced) || this.floor)); this.g = this.floor;
    const imp = {};
    for (const i of WebAssembly.Module.imports(p.module)) (imp[i.module] = imp[i.module] || {})[i.name] = () => 0;
    const x = this.x = new WebAssembly.Instance(p.module, imp).exports;
    if (x._initialize) x._initialize();
    this.st = x.rnnoise_create(0);
    if (!this.st || x.rnnoise_get_frame_size() !== N) throw new Error('rnnoise');
    this.pin = x.malloc(N * 4); this.pout = x.malloc(N * 4);
    this.acc = new Float32Array(N); this.n = 0;                  // the input, gathered to a frame
    this.prev = [new Float32Array(N), new Float32Array(N)];        // the two frames before: RNNoise gives each frame two frames (20 ms) late
    this.q = new Float32Array(N * 8); this.qr = 0; this.qw = 0;   // what is ready to go out
    this.vad = 0; this.tick = 0;
    this.port.onmessage = e => { if (e.data && e.data.floor !== undefined) this.floor = Math.min(0.2, Math.max(0, Number(e.data.floor) || 0)); };
  }

  frame() {
    const x = this.x, inp = new Float32Array(x.memory.buffer, this.pin, N);
    for (let i = 0; i < N; i++) inp[i] = this.acc[i] * SCALE;
    this.vad = x.rnnoise_process_frame(this.st, this.pout, this.pin);
    const out = new Float32Array(x.memory.buffer, this.pout, N), q = this.q, L = q.length, old = this.prev[0];
    const want = this.floor + (this.voiced - this.floor) * Math.max(0, Math.min(1, (this.vad - 0.35) / 0.4));
    const g0 = this.g, g1 = want > g0 ? g0 + (want - g0) * 0.5 : g0 + (want - g0) * 0.12;    // quick in, slow out
    this.g = g1;
    for (let i = 0; i < N; i++) {
      let v = out[i] / SCALE + (g0 + (g1 - g0) * i / N) * old[i];
      // 2.5.6: rounded near the top instead of cut flat (a hard cut is heard as a crackle)
      const a = v < 0 ? -v : v;
      if (a > 0.85) v = (v < 0 ? -1 : 1) * (0.85 + 0.15 * Math.tanh((a - 0.85) / 0.15));
      q[this.qw] = v; this.qw = (this.qw + 1) % L;
    }
    this.prev[0] = this.prev[1]; this.prev[1] = old; old.set(this.acc);
  }

  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0], out = outputs[0][0];
    if (!out) return true;
    const len = out.length;
    if (inp) {
      for (let i = 0; i < inp.length; i++) {
        this.acc[this.n++] = inp[i];
        if (this.n === N) { this.frame(); this.n = 0; }
      }
    }
    const L = this.q.length, have = (this.qw - this.qr + L) % L;
    if (have >= len) { for (let i = 0; i < len; i++) { out[i] = this.q[this.qr]; this.qr = (this.qr + 1) % L; } }
    else out.fill(0);                                             // the first 10 ms only
    if (++this.tick % 25 === 0) this.port.postMessage({ vad: this.vad });   // a few times a second: is someone speaking
    return true;
  }
}

registerProcessor('sharik-denoise', Denoise);

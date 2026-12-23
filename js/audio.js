// Small synthesized cues. Nothing loads from the network.

let ctx = null;
let noise = null;
let stepAt = 0;

export function unlockAudio() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  if (!ctx) {
    ctx = new AudioCtx();
    const length = Math.floor(ctx.sampleRate * 0.5);
    noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume();
}

function tone(freq, duration, gain, type = "sine") {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(gain, ctx.currentTime);
  amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

function noiseBurst(duration, gain, freq) {
  if (!ctx || !noise) return;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = freq;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, ctx.currentTime);
  amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  src.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  src.start();
  src.stop(ctx.currentTime + duration);
}

function footstep(hear) {
  noiseBurst(0.09, 0.05 + hear * 0.16, 180 + hear * 220);
  tone(70 + hear * 40, 0.08, 0.03 + hear * 0.05, "triangle");
}

function spotSting() {
  tone(540, 0.12, 0.08, "square");
  tone(780, 0.16, 0.05, "sawtooth");
}

function alarm() {
  tone(660, 0.18, 0.07, "square");
  tone(880, 0.22, 0.05, "square");
}

function snare() {
  noiseBurst(0.12, 0.12, 900);
  tone(140, 0.1, 0.06, "triangle");
}

function groan() {
  noiseBurst(0.35, 0.08, 140);
  tone(55, 0.4, 0.06, "sine");
}

function ringTurn() {
  if (!ctx || !noise) return;
  const now = ctx.currentTime;
  const duration = 2.6;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(95, now);
  filter.frequency.linearRampToValueAtTime(210, now + duration * 0.45);
  filter.frequency.linearRampToValueAtTime(85, now + duration);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.001, now);
  amp.gain.linearRampToValueAtTime(0.11, now + 0.35);
  amp.gain.setValueAtTime(0.11, now + duration - 0.55);
  amp.gain.exponentialRampToValueAtTime(0.001, now + duration);
  src.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration);

  const osc = ctx.createOscillator();
  const oscAmp = ctx.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(46, now);
  osc.frequency.linearRampToValueAtTime(58, now + duration * 0.5);
  osc.frequency.linearRampToValueAtTime(42, now + duration);
  oscAmp.gain.setValueAtTime(0.001, now);
  oscAmp.gain.linearRampToValueAtTime(0.06, now + 0.3);
  oscAmp.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(oscAmp);
  oscAmp.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration);
}

function strike() {
  noiseBurst(0.08, 0.14, 400);
  tone(180, 0.12, 0.08, "sawtooth");
  tone(90, 0.2, 0.07, "triangle");
}

function lureChime() {
  tone(880, 0.14, 0.05, "sine");
  tone(1320, 0.2, 0.04, "sine");
}

function shove() {
  noiseBurst(0.16, 0.1, 240);
  tone(70, 0.14, 0.06, "triangle");
}

export function playEar(sim, now) {
  if (!ctx) return;
  if (sim.spotEdge) spotSting();
  if (sim.turnEdge) ringTurn();
  if (sim.cue === "alarm") alarm();
  if (sim.cue === "snare") snare();
  if (sim.cue === "groan") groan();
  if (sim.cue === "strike") strike();
  if (sim.cue === "lure") lureChime();
  if (sim.cue === "shove") shove();
  if (sim.cue === "call") tone(420, 0.12, 0.045, "sine");
  const hear = sim.hear || 0;
  if (hear < 0.05) return;
  const gap = 760 - hear * 500;
  if (now < stepAt) return;
  stepAt = now + gap;
  footstep(hear);
}

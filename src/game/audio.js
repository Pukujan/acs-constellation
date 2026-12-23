let stop = false;
const sound = document.querySelector("#sound");
function musicBox() {
  // A two-part eight-bar round with a short bell decay.
  const rate = ac.sampleRate,
    beat = 0.375;
  const buffer = ac.createBuffer(1, Math.round(rate * beat * 64), rate),
    data = buffer.getChannelData(0);
  const tune = [
    0, 4, 7, 11, 9, 7, 4, 2, -3, 0, 4, 7, 9, 12, 11, 7, -5, 2, 5, 9, 7, 5, 2, 0,
    -7, 0, 2, 4, 7, 4, 2, 0,
  ];
  function bell(n, start, amp) {
    let freq = 523.25 * 2 ** (n / 12);
    for (let i = 0; i < rate * 1.8; i++) {
      let t = i / rate,
        p = 2 * Math.PI * freq * t;
      data[(Math.round(start * rate) + i) % data.length] +=
        amp *
        Math.min(1, t * 90) *
        Math.exp(-4 * t) *
        (Math.sin(p) + 0.23 * Math.sin(2.01 * p) + 0.06 * Math.sin(3.98 * p));
    }
  }
  tune.forEach((n, i) => {
    if (i % 4 === 0) bell(n - 12, i * beat * 2, 0.35);
    if (i % 8 !== 7) bell(n, i * beat * 2, 0.32);
    if (i % 4 === 1) bell(n + 7, (i * 2 + 1) * beat, 0.16);
  });
  return buffer;
}
let ac,
  master,
  noiseBuf,
  musicBus,
  fxBus,
  theme,
  silenced = !sound.hasAttribute("checked"),
  lastSweep = -Infinity;
function audioStart() {
  if (!ac) {
    const Engine = window.AudioContext || window.webkitAudioContext;
    if (!Engine) return;
    ac = new Engine();
    master = ac.createGain();
    master.gain.value = 0.76;
    let limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -13;
    limiter.ratio.value = 5;
    master.connect(limiter);
    limiter.connect(ac.destination);
    musicBus = ac.createGain();
    musicBus.gain.value = 0.135;
    musicBus.connect(master);
    fxBus = ac.createGain();
    fxBus.gain.value = 0.65;
    fxBus.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate);
    let d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = 2 * Math.random() - 1;
    theme = ac.createBufferSource();
    theme.buffer = musicBox();
    theme.loop = true;
    theme.connect(musicBus);
    theme.start();
  }
  if (ac.state !== "running" && !document.hidden && !stop && !silenced)
    ac.resume();
}
function syncAudio() {
  if (!ac) return;
  if (stop || document.hidden || silenced) ac.suspend();
  else ac.resume();
}
function volToggle() {
  silenced = !silenced;
  audioStart();
  syncAudio();
}
sound.addEventListener("change", volToggle);
function activate(e) {
  if (e.target === sound || silenced || stop) return;
  audioStart();
}
for (let ev of ["pointerdown", "keydown", "touchend"])
  document.addEventListener(ev, activate, true);
document.addEventListener("visibilitychange", syncAudio);
function note(kind, from, to, delay, duration, amp, attack = 0.01, pan = 0) {
  if (!ac || silenced || stop) return;
  let now = ac.currentTime + delay,
    n = kind === "noise",
    src = n ? ac.createBufferSource() : ac.createOscillator();
  let gain = ac.createGain(),
    out = gain,
    frequency;
  if (n) {
    src.buffer = noiseBuf;
    let filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.88;
    src.connect(filter);
    filter.connect(gain);
    frequency = filter.frequency;
  } else {
    src.type = kind;
    frequency = src.frequency;
    src.connect(gain);
  }
  frequency.setValueAtTime(from, now);
  frequency.exponentialRampToValueAtTime(to, now + duration);
  gain.gain.setValueAtTime(0.00001, now);
  gain.gain.exponentialRampToValueAtTime(amp, now + attack);
  gain.gain.exponentialRampToValueAtTime(0.00001, now + duration);
  if (ac.createStereoPanner) {
    out = ac.createStereoPanner();
    out.pan.value = Math.max(-1, Math.min(1, pan));
    gain.connect(out);
  }
  out.connect(fxBus);
  src.start(now);
  src.stop(now + duration + 0.02);
}
function twinkle(tones, delay = 0, level = 0.092) {
  tones.forEach((f, i) => {
    let a = delay + i * 0.102;
    note("sine", f * 1.012, f, a, 0.85, level, 0.008, (i - 1) * 0.22);
    note("sine", f * 2, f * 2.005, a, 0.42, level * 0.18);
  });
}
function scorePower(k, x, wind) {
  if (!ac || silenced || stop) return;
  const p = (x / innerWidth) * 1.5 - 0.75,
    d = wind / 1000;
  let tone = (a, b, t, l, v, kind = "sine", attack = 0.012) =>
    note(kind, a, b, t, l, v, attack, p);
  let air = (a, b, t, l, v, attack = 0.02) =>
    tone(a, b, t, l, v, "noise", attack);
  const at = ac.currentTime;
  musicBus.gain.cancelScheduledValues(at);
  musicBus.gain.setTargetAtTime(0.057, at, 0.065);
  musicBus.gain.setTargetAtTime(0.135, at + d + 0.74, 0.29);
  if (d) {
    if (k === 0) {
      for (let j = 0; j < 5; j++)
        tone(100 + j * 4, 34 + j * 3, 0.04 * j, 1.3, 0.07, "sawtooth", 0.18);
      air(300, 4000, 0.22, 1.7, 0.58, 0.48);
      air(1800, 135, 0.72, 1.15, 0.6);
    } else if (k === 1) {
      for (let i = 0; i < 10; i++) {
        let u = i * 0.086;
        note(
          "sine",
          1780 - i * 83,
          162,
          u,
          0.52,
          0.073,
          0.076,
          ((i % 3) - 1) * 0.65,
        );
        air(6000, 720, u, 0.51, 0.12);
      }
    } else if (k === 2) {
      for (let f of [54, 81, 109, 162])
        tone(f, 26, 0, 1.68, 0.126, "triangle", 0.88);
      air(78, 1450, 0.05, 1.8, 0.72, 0.97);
    } else if (k === 3) {
      for (let j = 0; j < 3; j++) {
        tone(114, 31, j * 0.29, 0.58, 0.35);
        air(390, 61, j * 0.29, 0.59, 0.56);
      }
      tone(212, 48, 0.08, 1, 0.092, "sawtooth", 0.13);
    } else if (k === 4) {
      tone(117, 1410, 0, 0.62, 0.14, "sine", 0.37);
      tone(126, 1434, 0, 0.62, 0.09, "sine", 0.38);
    } else if (k === 5) {
      for (let i = 0; i < 3; i++) {
        air(4900, 470, i * 0.125, 0.48, 0.53, 0.054);
        tone(1690, 290, 0.05 + i * 0.125, 0.27, 0.065);
      }
    } else {
      for (let j = 0; j < 8; j++) {
        air(8500, 1300, j * 0.083, 0.14, 0.35);
        tone(1800, 58, j * 0.081, 0.12, 0.05, "triangle");
      }
    }
  }
  tone(170, 29, d, 0.83, 0.63);
  tone(71, 32, d + 0.018, 1.52, 0.36);
  air(3100, 290, d, 0.47, 0.8, 0.003);
  air(380, 58, d + 0.014, 2, 0.95, 0.043);
  for (let j = 0; j < 21; j++) {
    let u = d + 0.09 + Math.random() * 0.67;
    note(
      "noise",
      280 + Math.random() * 1800,
      140,
      u,
      0.1 + Math.random() * 0.21,
      0.17,
      0.003,
      Math.random() * 2 - 1,
    );
  }
  twinkle([659.26, 987.77, 1318.51], d + 0.83, 0.061);
}
function swish(v) {
  if (ac && !silenced && v > 1.12 && performance.now() - lastSweep > 360) {
    lastSweep = performance.now();
    note("noise", 450, 2800, 0, 0.31, 0.11, 0.095);
  }
}

export { scorePower, swish, twinkle };
export function setPaused(paused) {
  stop = paused;
  syncAudio();
}

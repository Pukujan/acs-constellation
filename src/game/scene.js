import copy from "../../content/acs.json";
import { scorePower, setPaused, swish, twinkle } from "./audio.js";
import vision from "../../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs?url";
import model from "./gesture.task?url";
import loader from "../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url";
import wasm from "../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url";
const [
  cam,
  pause,
  allow,
  consent,
  reset,
  statusMsg,
  gyro,
  hint,
  count,
  announce,
] = "cam pause allow consent reset statusMsg gyro hint count announce"
  .split(" ")
  .map((id) => document.getElementById(id));
const ink = "#1d1a4a";
function printDots(ctx, spacing, radius, color) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = spacing;
  const c = tile.getContext("2d");
  c.fillStyle = color;
  c.beginPath();
  c.arc(spacing / 2, spacing / 2, radius, 0, 7);
  c.fill();
  ctx.fillStyle = ctx.createPattern(tile, "repeat");
  ctx.fillRect(0, 0, W, H);
}

const C = document.querySelector(".home > canvas"),
  g = C.getContext("2d"),
  { sin, cos, PI, exp } = Math;
let seed = 349,
  r = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  W,
  H,
  S,
  mobile,
  t = 0,
  stop = false,
  reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
function layer() {
  let c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  return c.getContext("2d", { willReadFrequently: true });
}
let sky,
  land,
  particles = [],
  events = [],
  fired = -5000,
  hands = [{ side: -1 }, { side: 1 }],
  historyCuts = [];
function poly(c, color, ...v) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(v[0], v[1]);
  for (let i = 2; i < v.length; i += 2) c.lineTo(v[i], v[i + 1]);
  c.fill();
}
function build() {
  W = innerWidth;
  H = innerHeight;
  mobile = W <= H || W < 700;
  S = Math.min(W, H);
  seed = 329;
  let d = Math.min(devicePixelRatio, 2);
  C.width = W * d;
  C.height = H * d;
  g.setTransform(d, 0, 0, d, 0, 0);
  sky = layer();
  land = layer();
  let grad = sky.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.52, "#f1f0ff");
  grad.addColorStop(0.82, "#dddafe");
  grad.addColorStop(1, "#8f8df7");
  sky.fillStyle = grad;
  sky.fillRect(0, 0, W, H);
  printDots(sky, 8, 1.35, "#8f8df726");
  let sunX = W * (mobile ? 0.74 : 0.8),
    sunY = H * (mobile ? 0.46 : 0.31);
  sky.fillStyle = "#b8b3ff";
  sky.beginPath();
  sky.arc(sunX, sunY, S * 0.092, 0, 7);
  sky.fill();
  sky.strokeStyle = ink;
  sky.lineWidth = 3;
  sky.stroke();
  for (const [u, v, size] of [
    [0.025, 0.28, 0.13],
    [0.94, 0.37, 0.1],
    [0.31, 0.405, 0.102],
    [0.68, 0.33, 0.061],
    [0.16, 0.46, 0.09],
    [0.99, 0.19, 0.08],
  ]) {
    let x = u * W,
      y = v * H,
      w = size * S;
    sky.beginPath();
    sky.moveTo(x - w, y);
    sky.bezierCurveTo(
      x - w * 1.38,
      y - w * 0.37,
      x - w * 0.8,
      y - w * 0.54,
      x - w * 0.57,
      y - w * 0.4,
    );
    sky.bezierCurveTo(
      x - w * 0.28,
      y - w * 1.29,
      x + w * 0.59,
      y - w * 0.91,
      x + w * 0.54,
      y - w * 0.41,
    );
    sky.bezierCurveTo(
      x + w * 0.87,
      y - w * 0.6,
      x + w * 1.33,
      y - w * 0.3,
      x + w,
      y,
    );
    sky.closePath();
    sky.fillStyle = "#ffffff";
    sky.fill();
    sky.lineWidth = 2.6;
    sky.strokeStyle = ink;
    sky.stroke();
  }
  for (let j = 0; j < 5; j++) {
    let pts = [];
    for (let x = 0; x < W + 5; x += 3) {
      let u = (x / W) * 17 + 3 * j;
      pts.push(
        x,
        H *
          ((mobile ? 0.56 : 0.48) +
            j * 0.103 +
            0.065 * sin(u) +
            0.029 * sin(2.7 * u) +
            0.014 * sin(7 * u) +
            0.012 * r()),
      );
    }
    poly(
      sky,
      ["#dddafe", "#b8b3ff", "#8f8df7", "#56529e", "#1d1a4a"][j],
      0,
      H,
      ...pts,
      W,
      H,
    );
  }
  const X = (u) => u * W,
    Y = (u) => H * (mobile ? 0.1 + 0.83 * u : u);
  function peak(cx, top, width, j) {
    let c = land,
      base = Y(1.09),
      a = X(cx),
      b = Y(top),
      w = X(width),
      faces = [];
    for (let i = -12; i <= 12; i++) {
      let u = i / 12,
        l = Math.abs(u),
        y =
          b +
          (base - b) *
            (0.37 * l + 0.61 * l * l + 0.04 * r() + 0.035 * sin(i * 1.25)),
        x = a + w * u;
      faces.push([x, y, x + w * (u * 0.51 - 0.13 + (r() - 0.5) * 0.17), base]);
    }
    const rock = ["#b8b3ff", "#ffffff", "#8f8df7", ink];
    poly(
      c,
      rock[0],
      a - w * 1.8,
      base,
      ...faces.flatMap((f) => f.slice(0, 2)),
      a + w * 1.8,
      base,
    );
    for (let i = 0; i < 24; i++) {
      let [x, y, m] = faces[i],
        [q, z, n] = faces[i + 1],
        light = i < 12 ? r() < 0.87 : r() < 0.19;
      let h = light ? rock[1] : rock[2];
      poly(c, h, x, y, q, z, n, base, m, base);
      poly(c, light ? rock[0] : rock[3], x, y, m, base, n, base);
      for (let k = 0; k < 5; k++) {
        let f = r() * 0.7,
          u = x + (m - x) * f,
          v = y + (base - y) * f;
        poly(
          c,
          light ? "#ffffff40" : "#1d1a4a42",
          u,
          v,
          u + (q - x) * r(),
          v + 3,
          u + (m - x) * 0.27,
          v + (base - y) * 0.27,
        );
      }
      if (Math.abs(i - 12) < (j ? 4 : 5)) {
        let depth = (base - y) * r() * 0.31;
        poly(
          c,
          light ? "#ffffff" : "#dddafe",
          x,
          y,
          q,
          z,
          q + (n - q) * 0.06,
          z + 18,
          x + (m - x) * 0.19,
          y + depth,
          x,
          y + 4,
        );
      }
    }
    c.save();
    c.globalCompositeOperation = "source-atop";
    printDots(c, 7, 1.45, "#1d1a4a22");
    c.restore();
    c.strokeStyle = ink;
    c.lineWidth = 4;
    c.beginPath();
    for (let [u, v] of faces) c.lineTo(u, v);
    c.stroke();
  }
  mountains = [];
  let configs = mobile
    ? [
        [0.33, 0.23, 0.53, 0],
        [0.72, 0.39, 0.48, 1],
        [0.3, 0.56, 0.6, 2],
      ]
    : [
        [0.5, 0.3, 0.263, 1],
        [0.16, 0.39, 0.235, 0],
        [0.845, 0.37, 0.226, 2],
      ];
  for (let [idx, [cx, top, width, j]] of configs.entries()) {
    land = layer();
    peak(cx, top, width, j);
    let x = W * cx,
      y = H * (mobile ? [0.335, 0.515, 0.715][idx] : [0.46, 0.56, 0.535][idx]);
    mountains.push({
      x,
      y,
      idx,
      c: land,
      open: 0,
      form: 0,
      tip: Y(top),
      w: width * W,
    });
  }
  trees = layer();
  for (let j = 0; j < 3; j++) {
    let col = ["#8f8df7", "#56529e", "#1d1a4a"][j];
    for (let x = 0; x < W; x++) {
      let y =
        H *
        ((mobile ? 0.85 : 0.83) +
          j * 0.044 +
          0.024 * sin((x / W) * 8 + j) +
          0.013 * cos((x / W) * 19));
      trees.fillStyle = col;
      trees.fillRect(x, y, 1, H - y);
      let h = S * (0.009 + r() ** 5 * 0.056);
      poly(trees, col, x - h * 0.17, y + 2, x, y - h, x + h * 0.17, y + 2);
    }
  }
  if (active !== -1 && fx) {
    fx.m = mountains[active];
    fx.m.form = 0;
    fx.m.hx = fx.m.x;
    fx.m.hy = fx.m.y;
  }
}
let active = -1,
  mountains = [],
  trees,
  held = null,
  beam = null,
  seen = new Set(),
  visits = [0, 0, 0];
const texts = copy.peaks;
function lines(m) {
  return texts[m.idx][(visits[m.idx] + 1) % 2];
}
let trace = [],
  deck = [],
  lastKind = -1,
  fx = null,
  clock = 0,
  closing = [],
  lastSlot;
const names = [
  "Dragon fire!",
  "Starfall!",
  "Planet fall!",
  "Titan stomp!",
  "Solar blast!",
  "Sky split!",
  "Thunderbolt!",
];
const tone = [
  "#1d1a4a",
  "#8f8df7",
  "#56529e",
  "#56529e",
  "#1d1a4a",
  "#56529e",
  "#1d1a4a",
];
const fire = [
  "#ff5fa8",
  "#8f8df7",
  "#ff5fa8",
  "#dcd9ff",
  "#b8b3ff",
  "#dcd9ff",
  "#b8b3ff",
];
const clamp = (a) => Math.max(0, Math.min(1, a)),
  out = (a) => 1 - (1 - clamp(a)) ** 3;
function sample(x, y, slot) {
  let now = performance.now();
  if (slot !== lastSlot && slot != null) trace = [];
  lastSlot = slot;
  trace = trace.filter((p) => now - p.at < 5000);
  let a = trace.at(-1);
  if (!a || Math.hypot(a.x - x, a.y - y) > S * 0.018)
    trace.push({ x, y, at: now });
}
function predict(source = trace) {
  let path = source.filter((p) => performance.now() - p.at < 5000);
  if (path.length < 5) return -1;
  let a = path[0],
    b = path.at(-1),
    dx = b.x - a.x,
    dy = b.y - a.y,
    D = Math.hypot(dx, dy),
    len = 0,
    turn = 0,
    prev,
    flips = 0,
    s = 0,
    edge = a.x;
  let xs = path.map((p) => p.x),
    ys = path.map((p) => p.y),
    w = Math.max(...xs) - Math.min(...xs),
    h = Math.max(...ys) - Math.min(...ys);
  for (let i = 1; i < path.length; i++) {
    let x = path[i].x - path[i - 1].x,
      y = path[i].y - path[i - 1].y,
      ang = Math.atan2(y, x);
    len += Math.hypot(x, y);
    if (i > 1) turn += Math.atan2(sin(ang - prev), cos(ang - prev));
    prev = ang;
    if (Math.abs(path[i].x - edge) > S * 0.085) {
      let side = Math.sign(path[i].x - edge);
      if (s && s !== side) flips++;
      s = side;
      edge = path[i].x;
    }
  }
  if (len < S * 0.17) return -1;
  if (
    w > S * 0.11 &&
    h > S * 0.11 &&
    D < Math.max(w, h) * 0.65 &&
    Math.abs(turn) > 4
  )
    return 2;
  if (flips >= 2) return 0;
  if (D / len > 0.79) {
    if (dy > S * 0.15 && Math.abs(dx) < dy * 0.48) return 3;
    if (dy > S * 0.12 && Math.abs(dx) > S * 0.11) return 1;
    if (Math.abs(dx) > S * 0.24 && Math.abs(dy) < S * 0.1) return 5;
    if (dy < -S * 0.17) return 6;
  }
  return -1;
}
function randomKind() {
  if (!deck.length) {
    deck = names.map((_, i) => i);
    for (let i = 6; i; i--) {
      let k = Math.floor(Math.random() * (i + 1));
      [deck[k], deck[i]] = [deck[i], deck[k]];
    }
  }
  if (deck.at(-1) === lastKind) deck.unshift(deck.pop());
  return deck.pop();
}
function rebuild(m) {
  if (m) twinkle([493.88, 659.26, 783.99, 987.77], 0.08, 0.074);
  if (!m) return;
  m.closing = clock;
  m.from = m.open;
  m.saved = lines(m);
}
function unlock(m, x, y, command = null) {
  if (!m || active === m.idx || stop || (fx && clock - fx.start < 1650)) return;
  let kind = command?.kind ?? predict();
  trace = [];
  fired = performance.now();
  if (kind === -1) kind = randomKind();
  lastKind = kind;
  if (active !== -1) rebuild(mountains[active]);
  active = m.idx;
  visits[active]++;
  seen.add(active);
  m.closing = null;
  m.open = 0;
  m.form = [0, 0, 0, 0, 0, 1, 2][kind];
  m.hx = x;
  m.hy = y;
  m.angle = (Math.random() - 0.5) * 0.42;
  fx = {
    x,
    y,
    kind,
    command,
    start: clock,
    wind: reduced ? 0 : [1060, 850, 1270, 980, 510, 480, 680][kind],
    m,
  };
  scorePower(kind, x, fx.wind);
  if (!reduced)
    hint.animate(
      [
        { transform: "scale(.4) rotate(8deg)" },
        { transform: "scale(1.18) rotate(-4deg)" },
        { transform: "none" },
      ],
      { duration: 400 },
    );
  hint.textContent = names[kind];
  count.textContent = seen.size + " / 3 peaks";
  announce.textContent = lines(m).join(" ");
  particles = Array.from({ length: 240 }, (_, i) => {
    let a = r() * 6.28,
      s = S * (0.23 + r() * 1.01);
    return {
      vx: cos(a) * s,
      vy: sin(a) * s - S * 0.52,
      w: S * (0.002 + r() ** 4 * 0.04),
      a,
      col: ["#ffffff", fire[kind], "#1d1a4a", "#56529e", "#ffffff"][i % 5],
      delay: r() * 0.19,
    };
  });
}
function orb(x, y, s, color) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(x, y, Math.max(0, s), 0, 7);
  g.fill();
}
function halo(x, y, d, color) {
  if (d <= 0) return;
  let f = g.createRadialGradient(x, y, 0, x, y, d);
  f.addColorStop(0, "white");
  f.addColorStop(0.22, color);
  f.addColorStop(1, color + "00");
  g.fillStyle = f;
  g.fillRect(x - d, y - d, d * 2, d * 2);
}
function stroke(x, y, u, v, w, c) {
  g.lineWidth = w;
  g.strokeStyle = c;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(u, v);
  g.stroke();
}
function path(d, c, w = 0) {
  let p = new Path2D(d);
  g.fillStyle = c;
  g.fill(p);
  if (w) {
    g.lineWidth = w;
    g.strokeStyle = "#1d1a4a";
    g.stroke(p);
  }
}
function dragon(x, y, dir, a) {
  g.save();
  g.translate(x, y);
  g.scale((dir * S) / 780, S / 780);
  g.rotate(0.19 + 0.08 * sin(a * 4));
  const black = "#1d1a4a",
    red = "#ff5fa8",
    light = "#ff5fa8";
  for (let k of [1, -1]) {
    g.save();
    g.translate(-246, -25);
    g.scale(k === 1 ? 0.77 : 1, 0.74 + sin(a * 9 + k) * 0.36);
    g.rotate(k * 0.21);
    path(
      "M0 48 Q-81 -198 -277 -260 L-213 -209 Q-360 -249 -468 -132 Q-340 -181 -295 -95 Q-190 -151 -137 -54 Q-79 -90 -28 60Z",
      k === 1 ? "#56529e" : black,
      4,
    );
    path(
      "M-18 5 Q-105 -183 -260 -196 L-150 -103 -216 -143 -140 -65 Q-83 -96 -18 5 M-266 -197 L-162 -99 Q-251 -153 -293 -110 L-331 -173Z",
      red,
    );
    path("M-46 -46 L-202 -202 -104 -132Z", light);
    g.restore();
  }
  path(
    "M-82 -61 Q-155 -140 -216 -54 C-308 61 -353 -80 -531 19 C-353 -34 -305 165 -180 15 Q-121 -52 -72 11 L-40 -27Z",
    black,
    3,
  );
  for (let i = 0; i < 8; i++) {
    let xx = -102 - i * 16,
      yy = -78 + Math.cos(i * 0.56) * 15;
    poly(g, black, xx, yy, xx - 45, yy - 51, xx - 20, yy + 16);
  }
  path("M-238 25 Q-171 -99 -93 -34 L-97 -20 Q-177 -65 -238 25", red);
  path(
    "M-119 -41 L-209 -116 -116 -84 -175 -145 -61 -76 -30 -67 6 -28 -4 -4 -69 -21 -23 34 -61 27 -121 -21 -165 -25Z",
    black,
    3,
  );
  path(
    "M-135 -110 L-74 -70 -49 -64 -91 -60 -120 -76 -95 -74Z M-94 -39 L-42 -57 -20 -34 -45 -44Z",
    red,
  );
  path("M-96 -62 L-51 -51 -65 -44Z M-18 -27 L-8 -24 -11 -19Z", "#ffffff");
  for (let i = 0; i < 6; i++)
    poly(
      g,
      "#ffffff",
      -8 - i * 9,
      -7 - i * 2,
      -13 - i * 9,
      5 - i * 2,
      -17 - i * 9,
      -10 - i * 2,
    );
  g.restore();
}
function titan(x, y, dir, a) {
  g.save();
  g.translate(x, y);
  g.scale((dir * S) / 670, S / 670);
  let ink = "#1d1a4a",
    green = "#8f8df7",
    lit = "#b8b3ff";
  path(
    "M-36 -127 Q-92 -230 -202 -155 C-303 -99 -411 -56 -555 -139 Q-428 -8 -231 -63 Q-157 -18 -64 -62Z",
    ink,
    5,
  );
  for (let j = 0; j < 9; j++)
    poly(
      g,
      ink,
      -115 - j * 22,
      -153 + j * 8,
      -165 - j * 22,
      -203 + j * 10,
      -145 - j * 22,
      -117 + j * 9,
    );
  path("M-230 -89 Q-190 -193 -104 -157 L-140 -126 -96 -131 -169 -94Z", green);
  for (let i of [-1, 1]) {
    g.save();
    g.translate(-150 + i * 53, -98);
    g.rotate(i * 0.39 * sin(a * 5));
    path(
      "M-38 -21 Q-74 23 -15 44 L-25 90 -5 102 67 96 39 78 7 70 28 34 19 -15Z",
      ink,
      3,
    );
    path("M-38 -18 L-19 19 5 29 -19 34 -46 14Z", green);
    for (let j = 0; j < 3; j++)
      poly(g, "#ffffff", 20 + j * 12, 87, 43 + j * 12, 96, 26 + j * 12, 95);
    g.restore();
  }
  g.save();
  g.translate(-60, -132);
  g.rotate(-0.18 + 0.16 * sin(a * 4));
  path(
    "M-69 6 L-62 -60 -5 -95 83 -78 125 -54 123 -17 109 -12 8 -27 46 14 115 10 95 38 5 39 -36 19Z",
    ink,
    4,
  );
  path("M-48 -53 L0 -84 83 -69 109 -47 19 -56 43 -41 -10 -42 -40 -3Z", green);
  path("M-40 -48 L8 -64 24 -54 -9 -45Z", ink);
  path("M-22 -56 L10 -57 1 -50Z", lit);
  for (let i = 0; i < 9; i++) {
    let xx = 18 + i * 11;
    poly(g, "#ffffff", xx, -26 + i, xx + 6, -10 + i, xx + 11, -25 + i);
    poly(g, "#ffffff", xx, 15, xx + 4, 5, xx + 10, 15);
  }
  g.restore();
  path("M-93 -93 L-61 -51 -18 -62 -8 -49 -24 -70 -59 -65 -68 -112Z", ink);
  g.restore();
}
function comet(x, y, d, ang, col) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  poly(g, col, 0, -d, -14 * d, 0, 0, d);
  poly(g, "#ffffff", 0, -d * 0.55, -10 * d, 0, 0, d * 0.55);
  halo(0, 0, 3 * d, col);
  orb(0, 0, d * 0.65, "#ffffff");
  g.restore();
}
function planet(x, y, d) {
  g.save();
  g.translate(x, y);
  g.rotate(-0.34);
  halo(0, 0, d * 1.48, "#ff5fa8");
  orb(0, 0, d, "#8f8df7");
  g.save();
  g.clip();
  for (let i = 0; i < 52; i++) {
    let v = -d + (i * d) / 26;
    stroke(
      -d,
      v,
      d,
      v,
      d * (0.016 + 0.05 * Math.abs(sin(i * 54))),
      ["#dcd9ff", "#ff5fa8", "#1d1a4a", "#b8b3ff"][i % 4],
    );
  }
  let grad = g.createLinearGradient(-d, -d, d, d);
  grad.addColorStop(0, "#ffffff80");
  grad.addColorStop(0.5, "#1d1a4a20");
  grad.addColorStop(0.88, "#1d1a4aed");
  g.fillStyle = grad;
  g.fillRect(-d, -d, 2 * d, 2 * d);
  g.restore();
  for (let i = 0; i < 9; i++) {
    g.strokeStyle = i % 2 ? "#ffffff" : "#ff5fa8";
    g.lineWidth = (i === 3 ? 0.07 : 0.009) * d;
    g.beginPath();
    g.ellipse(0, 0, d * (1.56 + i * 0.042), d * 0.32 + i * 1.5, 0, 0, PI);
    g.stroke();
  }
  g.restore();
}
function action(f, a) {
  let { x, y, kind: k } = f,
    c = fire[k],
    dir = x > W * 0.5 ? 1 : -1,
    q = clamp(1 + a / (f.wind / 1000));
  g.save();
  g.globalAlpha = clamp(1 - a * 1.85);
  if (k === 0) {
    let u = x - dir * S * (0.21 + 0.94 * (1 - out(q * 1.45))),
      v = y - S * (0.16 + 0.03 * sin(q * 6));
    dragon(u, v, dir, q);
    if (q > 0.55) {
      let b = clamp((q - 0.55) / 0.43);
      for (let i = 0; i < 54; i++) {
        let l = (i / 54) * b,
          w = S * (0.012 + l * 0.088) * (1 + 0.22 * sin(i * 12 + q * 57));
        orb(
          u + l * (x - u),
          v + l * (y - v) + w * sin(i * 73) * 0.42,
          w,
          i % 3 ? "#ff5fa8" : "#ffffff",
        );
      }
      stroke(u, v, u + (x - u) * b, v + (y - v) * b, S * 0.017, "#ffffff");
    }
  } else if (k === 1) {
    let vx = f.command?.dx ?? -W * 0.58,
      vy = f.command?.dy ?? H;
    let angle = Math.atan2(vy, vx),
      ux = cos(angle),
      uy = sin(angle);
    for (let i = 0; i < 54; i++) {
      let j = (q * 1.3 + i * 0.614) % 1;
      let u = W * ((i * 0.727) % 1) + H * ux * (j - 0.5),
        v = H * (uy < 0 ? 1 - j : j);
      comet(u, v, S * (0.004 + (0.009 * (i % 5)) / 4), angle, c);
    }
    for (let i = 0; i < 95; i++) {
      let u = W * ((i * 0.705 + q * ux * 1.4 + 2) % 1),
        v = H * ((i * 0.397 + q * uy * 1.4 + 2) % 1);
      stroke(u, v, u + ux * 26, v + uy * 26, 1.5, "#dcd9ff");
    }
    comet(x - (1 - q) * W * ux, y - (1 - q) * W * uy, S * 0.056, angle, c);
  } else if (k === 2)
    planet(
      x + (1 - q) * S * 0.18,
      y - S * 0.18 - (1 - q * q) * H * 0.83,
      S * (0.12 + 0.18 * q),
    );
  else if (k === 3)
    titan(
      x + dir * S * 0.13,
      Math.max(0.49 * S, y) -
        S * (0.124 + 0.085 * sin(q * PI) + 1.22 * (1 - out(q * 2))),
      dir,
      q,
    );
  else if (k === 4) {
    halo(x, y, S * (0.07 + q * 0.29), c);
    orb(x, y, S * 0.07 * q, "white");
  } else if (k === 5) {
    g.translate(x, y);
    for (let i = 0; i < 4; i++) {
      g.rotate(1.29);
      let j = clamp(q * 3 - i * 0.46);
      stroke(-W, 0, -W + 2 * W * j, 0, S * 0.019, c);
      stroke(-W, 0, -W + 2 * W * j, 0, S * 0.007, "white");
    }
  } else
    for (let i = -2; i <= 2; i++) {
      let u = x + i * S * 0.22,
        v = 0;
      for (let j = 1; j <= 24 * q; j++) {
        let l = j / 24,
          z =
            x +
            (1 - l) *
              (i * S * 0.22 +
                S * 0.094 * sin(i * 43 + j * 75 + Math.floor(q * 11))),
          b = l * y;
        stroke(u, v, z, b, S * 0.024, c);
        stroke(u, v, z, b, S * 0.008, "white");
        u = z;
        v = b;
      }
    }
  g.restore();
}
function impact(f, a) {
  let { x, y, kind: k } = f,
    c = fire[k];
  if (a < 0) return;
  g.save();
  g.translate(x, y);
  if (a < 0.065) {
    g.fillStyle = "#1d1a4a";
    g.fillRect(-W, -H, 2 * W, 2 * H);
    for (let i = 0; i < 120; i++) {
      g.rotate(2.4);
      let l = S * (0.12 + ((i * 17) % 31) / 18),
        w = S * (i % 7 === 0 ? 0.051 : 0.004);
      poly(g, "white", 0, 0, l, -w, l * 0.51, 0, l, w);
    }
    orb(0, 0, S * 0.08, "white");
  } else {
    g.globalAlpha = clamp(1 - a * 1.38);
    halo(0, 0, S * (0.18 + 0.47 * a), c);
    for (let i = 0; i < 24; i++) {
      let z = i * 2.4,
        d = S * (0.12 + (0.25 * (i % 9)) / 9) * out(a * 2),
        w = S * (0.031 + (0.063 * (i % 7)) / 7) * (1 - a);
      orb(cos(z) * d, sin(z) * d - S * a * 0.18, w, i % 3 ? c : "#ffffff");
    }
    for (let i = 0; i < 4; i++) {
      let j = clamp((a - 0.055 * i) * 1.56);
      g.lineWidth = S * 0.029 * (1 - j) + 1;
      g.strokeStyle = i % 2 ? "white" : c;
      g.beginPath();
      g.ellipse(
        0,
        0,
        S * out(j),
        S * out(j) * (i % 2 ? 0.34 : 0.88),
        0.16 * i,
        0,
        7,
      );
      g.stroke();
    }
    for (let p of particles) {
      let b = a - p.delay;
      if (b < 0) continue;
      g.save();
      g.globalAlpha = clamp((1.53 - b) * 2);
      let u = p.vx * b,
        v = p.vy * b + S * 1.06 * b * b,
        w = p.w;
      if (w < S * 0.01)
        stroke(
          u,
          v,
          u - p.vx * 0.09,
          v - (p.vy + S * 2 * b) * 0.09,
          w * 0.47,
          p.col,
        );
      g.translate(u, v);
      g.rotate(p.a + b * 7);
      poly(g, p.col, -w, 0, w * 0.4, -w, w, w * 0.7);
      poly(g, "#1d1a4a", -w, 0, w, w * 0.7, -w * 0.2, w);
      g.restore();
    }
  }
  g.restore();
}
function draw(now) {
  let dt = Math.min(3, (now - (draw.prev || now)) / 16.67);
  draw.prev = now;
  requestAnimationFrame(draw);
  if (stop || document.querySelector("dialog[open]")) {
    draw.tick = now;
    return;
  }
  clock += Math.min(200, now - (draw.tick || now));
  draw.tick = now;
  t += dt * 0.014;
  let a = fx ? (clock - fx.start - fx.wind) / 1000 : 999;
  if (fx && a > 8) {
    rebuild(fx.m);
    active = -1;
    fx = null;
    hint.textContent = "Strike any mountain again.";
  }
  for (let m of mountains) {
    if (m.idx === active) m.open = reduced ? 1 : clamp(a / 0.72);
    else if (m.closing != null) {
      let q = clamp((clock - m.closing) / 1170);
      m.open = reduced ? 0 : m.from * (1 - q);
      if (q === 1) m.closing = null;
    }
  }
  g.save();
  let loud = fx && !reduced && a < 1.78;
  document.body.classList.toggle("night", !!(loud && a < 1.12));
  if (loud) {
    let { x, y } = fx,
      shake = a < 0 ? 0 : Math.max(0, 1 - a * 1.8),
      zoom =
        0.085 * clamp((clock - fx.start) / 500) * clamp(1 - a) + shake * 0.135;
    g.translate(
      x + shake * S * 0.022 * sin(a * 134),
      y + shake * S * 0.025 * cos(a * 178),
    );
    g.scale(1 + zoom, 1 + zoom);
    g.translate(-x, -y);
  }
  g.drawImage(sky.canvas, 0, 0, W, H);
  if (loud) {
    let v = clamp((clock - fx.start) / 320) * clamp(1.5 - a);
    g.save();
    g.globalAlpha = v;
    let grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#1d1a4a");
    grad.addColorStop(0.53, tone[fx.kind]);
    grad.addColorStop(0.95, fire[fx.kind]);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 170; i++) {
      let x = W * ((i * 0.618) % 1),
        y = H * ((i * 0.747) % 1);
      orb(x, y, 1 + 0.84 * sin(t * 8 + i), "#ffffff");
    }
    g.restore();
  }
  for (let m of mountains)
    if (m.idx !== active) {
      if (m.open) reveal(m);
      mountain(m);
    }
  if (active !== -1 && mountains[active].open < 1) {
    reveal(mountains[active]);
    mountain(mountains[active]);
  }
  g.drawImage(trees.canvas, 0, 0);
  if (loud) {
    if (a < 0.54) action(fx, a);
    impact(fx, a);
    if (a >= 0 && !fx.inked) {
      fx.inked = true;
      const kit = window.SakugaFX;
      kit.sfx("don", fx.x, fx.y - S * 0.08, {
        size: Math.min(248, S * 0.33),
        dots: true,
        life: 1.08,
      });
      kit.burst(fx.x, fx.y, { r: S * 0.21, spikes: 17 });
    }
  }
  g.restore();
  for (let m of mountains)
    if (!reduced && m.closing != null) {
      let j = clamp((clock - m.closing) / 1170);
      g.save();
      g.globalAlpha = sin(j * PI);
      for (let i = 0; i < 110; i++) {
        let s = (j + i * 0.731) % 1;
        let x = m.x + sin(i * 42) * m.w * (1 - s),
          y = H * 0.87 - (H * 0.87 - m.tip) * s;
        stroke(x, y, x, y + S * 0.035, 1 + (i % 3), "#ffffff");
      }
      g.restore();
    }
  if (fx && a > 1.5) {
    const msg = "Rebuilding in " + Math.ceil(8 - a) + "s · Strike another peak";
    if (hint.textContent !== msg) hint.textContent = msg;
  }
  paintTrace(now);
  for (let h of hands)
    if (!mobile || h.side === 1) {
      let lead =
        stream && now - h.at < 85 ? Math.min(29, Math.max(0, now - h.at)) : 0;
      glove(
        {
          ...h,
          tx: h.tx + (h.vx || 0) * lead,
          ty: h.ty + (h.vy || 0) * lead,
          origin: h,
        },
        now,
        dt,
      );
    }
  if (active !== -1 && mountains[active].open === 1) reveal(mountains[active]);
}
function target(x, y) {
  if (y > H * 0.85 || x < 0 || x >= W || y < 0) return;
  return [...mountains]
    .reverse()
    .find(
      (m) => active !== m.idx && m.c.getImageData(x, y, 1, 1).data[3] > 100,
    );
}
function start(x, y, h) {
  held = { x, y, h, now: clock };
  unlock(target(x, y), x, y);
}
function end() {
  held = null;
}
function aim(e) {
  if (stream && !held) return;
  let h = cut(e.clientX, e.clientY);
  if (held && clock - held.now < 400) unlock(target(h.tx, h.ty), h.tx, h.ty);
}
C.onpointerdown = (e) => {
  C.setPointerCapture(e.pointerId);
  cut(e.clientX, e.clientY, true);
};
C.onpointermove = aim;
C.onpointerup = C.onpointercancel = end;
window.onkeydown = (e) => {
  if (
    document.querySelector("dialog[open]") ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey
  )
    return;
  let m = mountains[+e.key - 1];
  if (m) unlock(m, m.x, m.y);
};
function label() {
  clearPose();
  pause.querySelector("span").textContent = stop ? "Play" : "Pause";
  pause.classList.toggle("stopped", stop);
}
pause.onclick = () => {
  stop = !stop;
  setPaused(stop);
  held = null;
  label();
};
reset.onclick = () => {
  clearPose();
  fx = null;
  trace = [];
  for (let m of mountains) {
    m.open = 0;
    m.closing = null;
  }
  active = -1;
  hint.textContent = "Strike a mountain to uncover its story.";
  seen.clear();
  count.textContent = "0 / 3 peaks";
  visits.fill(0);
  particles = [];
  events = [];
  announce.textContent = "";
  stop = false;
  setPaused(stop);
  label();
};
function reveal(m) {
  if (m.open <= 0) return;
  let [title, a, b] = m.closing != null ? m.saved : lines(m);
  const w = mobile ? Math.min(W - 32, 425) : Math.min(W * 0.345, 510);
  const font = Math.min(23, Math.max(15, w * 0.052)),
    titleSize = Math.min(51, w * 0.111);
  let x = Math.max(w / 2 + 12, Math.min(W - w / 2 - 12, m.x)),
    y = Math.min(H * (mobile ? 0.665 : 0.635), Math.max(m.y, H * 0.36));
  const h = titleSize + font * 3.15 + 30;
  g.save();
  g.translate(x, y);
  g.globalAlpha = clamp((m.open - 0.06) * 1.6);
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(-w / 2 + 14, -h / 2);
  g.lineTo(w / 2, -h / 2);
  g.lineTo(w / 2, h / 2 - 14);
  g.lineTo(w / 2 - 14, h / 2);
  g.lineTo(-w / 2, h / 2);
  g.lineTo(-w / 2, -h / 2 + 14);
  g.closePath();
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 4;
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = ink;
  g.font = "italic 900 " + titleSize + "px Nunito";
  g.fillText(title, 0, -font * 1.38, w - 30);
  g.font = "800 " + font + "px Nunito";
  g.fillStyle = ink;
  g.fillText(a, 0, font * 0.43, w - 28);
  g.fillText(b, 0, font * 1.77, w - 28);
  g.restore();
}
function mountain(m) {
  let { open: o, c, form, x, y, w, hx, hy } = m;
  if (o === 1) return;
  if (!o) {
    g.drawImage(c.canvas, 0, 0);
    return;
  }
  let k = o * o * (3 - 2 * o);
  g.save();
  if (form === 0) {
    g.beginPath();
    g.rect(0, 0, W, H);
    for (let i = 0; i < 90; i++) {
      let a = (i * PI) / 45,
        d = k * (W + H) * 0.83 * (1 + 0.065 * sin(i * 73));
      let u = hx + d * cos(a),
        v = hy + d * sin(a);
      if (i === 0) g.moveTo(u, v);
      else g.lineTo(u, v);
    }
    g.closePath();
    g.clip("evenodd");
    g.drawImage(c.canvas, 0, 0);
  } else if (form === 1) {
    for (let sign of [-1, 1]) {
      g.save();
      g.translate(-sign * k * W * 0.22, sign * k * H * 1.22);
      g.translate(hx, hy);
      g.rotate(sign * k * 0.24);
      g.translate(-hx, -hy);
      g.beginPath();
      g.moveTo(0, hy - hx * m.angle);
      g.lineTo(W, hy + (W - hx) * m.angle);
      g.lineTo(W, sign > 0 ? H : 0);
      g.lineTo(0, sign > 0 ? H : 0);
      g.clip();
      g.drawImage(c.canvas, 0, 0);
      g.restore();
    }
  } else {
    for (let sign of [-1, 1]) {
      g.save();
      g.translate(sign * k * W, H * k * k * 0.5);
      g.beginPath();
      g.rect(sign < 0 ? 0 : hx, 0, sign < 0 ? hx : W - hx, H);
      g.clip();
      g.drawImage(c.canvas, 0, 0);
      g.restore();
    }
  }
  g.restore();
}
function cut(x, y, down = false, slot = null) {
  let h = hands[slot ?? (mobile || x > W / 2 ? 1 : 0)],
    now = performance.now();
  if (!stream) sample(x, y, h.side);
  h.tx = x;
  h.ty = y;
  h.at = now;
  if (down) start(x, y, h);
  return h;
}
function glove(h, now, dt) {
  let side = h.side,
    active = now - h.at < 1050,
    s = Math.min(W / (mobile ? 475 : 1220), H / 790),
    x = active ? h.tx : W * (side < 0 ? 0.14 : mobile ? 0.735 : 0.84),
    y = active
      ? h.ty
      : H * (mobile ? 0.71 : 0.76) + (reduced ? 0 : sin(t * 1.5 + side) * 5);
  let ease = stop ? 1 : 1 - 0.48 ** dt;
  h.x = (h.x ?? x) + (x - (h.x ?? x)) * ease;
  h.y = (h.y ?? y) + (y - (h.y ?? y)) * ease;
  h.origin.x = h.x;
  h.origin.y = h.y;
  let fold = (h.origin.fold =
    (h.fold || 0) + ((h.grip ? 1 : 0) - (h.fold || 0)) * (1 - 0.52 ** dt));
  let angle = Math.atan2((side > 0 ? W : 0) - h.x, H + 70 - h.y) * side;
  let kick = active && !stop ? Math.max(0, 1 - (now - fired) / 380) : 0;
  g.save();
  g.translate(h.x, h.y);
  g.scale(side * s, s);
  g.rotate(-angle);
  g.translate(0, 122 + kick * 14 - fold * 55);
  const ink = "#1d1a4a",
    white = "#ffffff",
    shade = "#b8b3ff",
    red = "#ff5fa8";
  function shape(path, c, w = 2.3) {
    let p = new Path2D(path);
    g.fillStyle = c;
    g.fill(p);
    if (w) {
      g.lineWidth = w;
      g.strokeStyle = ink;
      g.stroke(p);
    }
  }
  g.lineJoin = "round";
  shape("M-30 12 L-39 60 -79 170 -150 1800 H150 L72 162 36 50 27 12Z", ink);
  shape("M-35 72 L-67 180 -22 122 -30 158 7 90 -21 103Z", "#8f8df7", 0);
  shape("M32 59 L61 149 37 113 43 144 13 84Z", "#1d1a4a", 0);
  shape("M-38 43 L-34 17 28 15 42 49 27 77 -18 83 -42 68Z", white);
  shape("M-42 55 L-9 65 40 48 40 58 -9 78 -42 66Z", red);
  shape(
    "M-27 32 L-34 -6 -52 -28 -64 -51 Q-64 -61 -54 -59 L-43 -45 -29 -38 -31 -68 -10 -76 16 -71 36 -55 35 -13 24 32Z",
    ink,
  );
  g.save();
  g.translate(0, fold * 22);
  g.rotate(-fold * 0.41);
  shape("M-31 -14 L-51 -30 -61 -50 -55 -57 -45 -43 -33 -39 -23 -23Z", white);
  shape("M-52 -29 L-48 -39 -38 -36 -24 -17 -30 -11Z", shade);
  g.restore();
  for (let [i, [u, v, len, a]] of [
    [-22, -61, 57, -0.32],
    [-6, -67, 60, -0.04],
    [11, -63, 52, 0.23],
    [27, -51, 41, 0.53],
  ].entries()) {
    g.save();
    g.translate(u * (1 - fold * 0.12), v);
    g.rotate(a * (1 - fold) * (1 + kick * 0.48) + 0.05 * sin(t * 1.7 + i));
    g.scale(i === 3 ? 0.83 : 1, (len / 60) * (1 - fold * 0.78));
    shape("M-8 7 L-8 -24 -6 -43 -4 -57 Q1 -64 6 -56 L8 -44 7 -23 9 6Z", ink);
    shape("M-6 -24 L-6 -40 6 -40 6 -25 0 -21Z", white, 1.4);
    shape("M-5 -45 L-3 -56 1 -59 5 -54 6 -45Z", red, 1.4);
    shape("M-7 -17 L0 -19 7 -16 7 -2 2 3 -6 0Z", white, 1.4);
    shape("M1 -18 L7 -16 7 -3 2 2Z", shade, 0);
    g.restore();
  }
  shape("M-30 -50 L-14 -57 11 -54 31 -41 27 -12 15 17 -20 19 -29 -12Z", white);
  shape("M7 -52 L31 -41 27 -12 15 17 -14 18 10 7 21 -31Z", shade, 0);
  shape("M-15 -16 L0 -36 15 -18 1 3Z", ink);
  shape("M-9 -16 L0 -29 9 -17 1 -5Z", red, 0);
  if (active) {
    g.shadowColor = red;
    g.shadowBlur = 15;
    shape("M-4 -17 L0 -26 4 -17 0 -9Z", "white", 0);
  }
  g.restore();
}
let base = null,
  watch = false,
  timer,
  tilted = false;
function sensor(e) {
  if (!watch || e.gamma == null || e.beta == null) return;
  clearTimeout(timer);
  base ??= [e.gamma, e.beta];
  let clamp = (x) => Math.min(0.96, Math.max(0.04, x));
  if (stop || document.querySelector("dialog[open]")) return;
  const dx = e.gamma - base[0],
    dy = e.beta - base[1];
  const h = cut(W * clamp(0.5 + dx / 48), H * clamp(0.52 + dy / 58));
  if (dy < 5) tilted = false;
  if (dy > 12 && !tilted) {
    tilted = true;
    unlock(target(h.tx, h.ty), h.tx, h.ty);
  }
}
function disable() {
  watch = false;
  tilted = false;
  clearTimeout(timer);
  removeEventListener("deviceorientation", sensor);
  base = null;
  gyro.querySelector("span").textContent = "Tilt";
}
gyro.onclick = async () => {
  if (watch) return disable();
  if (stream) off();
  try {
    if (!window.DeviceOrientationEvent || !isSecureContext) throw Error();
    if (
      DeviceOrientationEvent.requestPermission &&
      (await DeviceOrientationEvent.requestPermission()) !== "granted"
    )
      throw Error();
    watch = true;
    stop = false;
    setPaused(stop);
    label();
    gyro.querySelector("span").textContent = "Stop tilt";
    addEventListener("deviceorientation", sensor);
    timer = setTimeout(() => {
      disable();
      gyro.querySelector("span").textContent = "Retry tilt";
    }, 2500);
  } catch {
    gyro.querySelector("span").textContent = "Tilt unavailable";
  }
};
addEventListener("pagehide", disable);
let worker,
  busy = false,
  frameID,
  lastTime = -1,
  stream,
  session = 0;
const video = document.createElement("video");
video.muted = video.playsInline = true;
const demoCamera = document.getElementById("demoCamera");
video.className = "camera-preview";
video.setAttribute("aria-label", "Your camera");
function previewCamera(show) {
  if (show) cam.closest(".home").append(video);
  else video.remove();
  // A capturing tab only needs to know that the picture already includes video.
  try {
    navigator.mediaDevices?.setCaptureHandleConfig?.({
      handle: show ? "camera-in-tab-v1" : "",
      exposeOrigin: false,
      permittedOrigins: show ? ["*"] : [],
    });
  } catch {
    // Embeds and browsers without tab capture can still show the preview.
  }
}
function off() {
  clearPose();
  session++;
  worker?.terminate();
  worker = null;
  busy = false;
  cancelAnimationFrame(frameID);
  held = beam = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  if (video.isConnected) previewCamera(false);
  video.srcObject = null;
  cam.querySelector("span").textContent = "Hand control";
  statusMsg.hidden = true;
}
window.onpagehide = off;
function message(s) {
  statusMsg.hidden = false;
  statusMsg.textContent = s;
}
function runWorker() {
  const w = new Worker("/vision.worker.js");
  const url = (asset) => new URL(asset, location.href).href;
  w.postMessage({
    init: true,
    vision: url(vision),
    model: url(model),
    loader: url(loader),
    wasm: url(wasm),
  });
  return w;
}
function describe(hand, label, side, now) {
  let x = 0,
    y = 0;
  for (let i of [0, 5, 9, 13, 17]) {
    x += (1 - hand[i].x) / 5;
    y += hand[i].y / 5;
  }
  let span = Math.max(
    0.025,
    Math.hypot(hand[5].x - hand[17].x, hand[5].y - hand[17].y),
  );
  let dist = (i, j) => Math.hypot(hand[i].x - hand[j].x, hand[i].y - hand[j].y);
  let curled = 0,
    extended = 0;
  for (let i of [8, 12, 16, 20]) {
    let ratio = dist(i, 0) / Math.max(0.001, dist(i - 2, 0)),
      bend = dist(i, i - 3) / Math.max(0.001, dist(i - 2, i - 3));
    if (ratio < 0.98 || bend < 0.94) curled++;
    if (ratio > 1.16 && bend > 1.43) extended++;
  }
  let fist =
    (label?.categoryName === "Closed_Fist" && label.score > 0.41) ||
    curled >= 3;
  let open =
    !fist &&
    ((label?.categoryName === "Open_Palm" && label.score > 0.45) ||
      extended >= 3);
  return {
    x,
    y,
    span,
    fist,
    open,
    side: side?.categoryName,
    confidence: side?.score ?? 0,
  };
}

function controller(slot) {
  let trace = [];
  function record(x, y) {
    let at = performance.now(),
      a = trace.at(-1);
    if (!a || Math.hypot(x - a.x, y - a.y) > S * 0.018)
      trace.push({ x, y, at });
  }
  let performer = {},
    castAt = -9999,
    echo = [],
    pending = null;
  function clearPose() {
    enrollment = null;
    preferredSide = null;
    performer = {};
    trace = [];
    echo = [];
    pending = null;
    hands[slot].grip = false;
    hands[slot].fold = 0;
  }
  function spell(path) {
    let list = path.filter((p) => performance.now() - p.at < 5000);
    if (list.length < 2) return null;
    let last = list.at(-1),
      a = list[0],
      len = 0;
    for (let i = list.length - 2; i >= 0; i--) {
      let p = list[i],
        q = list[i + 1];
      if (q.at - p.at > 470 || last.at - p.at > 1500) break;
      len += Math.hypot(p.x - q.x, p.y - q.y);
      a = p;
    }
    let dx = last.x - a.x,
      dy = last.y - a.y,
      d = Math.hypot(dx, dy);
    let k = predict(path);
    if (d > Math.min(S * 0.135, 105) && d > len * 0.67) {
      if (Math.abs(dx) < Math.abs(dy) * 0.43) k = dy > 0 ? 3 : 6;
      else if (Math.abs(dy) < Math.abs(dx) * 0.32) k = 5;
      else k = 1;
    }
    return { kind: k, dx, dy };
  }
  function aimMountain(x, y) {
    return (
      target(x, y) ||
      mountains
        .filter((m) => m.idx !== active)
        .sort(
          (a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y),
        )[0]
    );
  }
  function releasePose(now) {
    let path = trace.slice(),
      p = path.at(-1) || { x: hands[slot].tx, y: hands[slot].ty };
    let m = aimMountain(p.x, p.y);
    if (!m) return;
    echo = path;
    castAt = now;
    hands[slot].grip = true;
    let direct = target(p.x, p.y) === m;
    let job = {
      m,
      x: direct ? p.x : m.x,
      y: direct ? p.y : m.y,
      spell: spell(path),
    };
    trace = [];
    if (fx && clock - fx.start < 1650) pending = job;
    else unlock(job.m, job.x, job.y, job.spell);
  }
  let enrollment = null,
    preferredSide = null;
  function cancelControl() {
    enrollment = null;
    performer = {};
    trace = [];
    pending = null;
    echo = [];
    hands[slot].grip = false;
    hands[slot].vx = hands[slot].vy = 0;
  }
  function acquire(candidates, time) {
    // Start each palm on its own side.
    // Calibrate the model label because camera drivers differ in how they mirror video.
    const options = candidates.filter(
      (o) =>
        (mobile || (slot ? o.x > 0.5 : o.x <= 0.5)) &&
        o.side &&
        o.side !== controllers[1 - slot].side() &&
        o.open &&
        o.confidence >= 0.65 &&
        (!preferredSide || preferredSide === o.side),
    );
    if (options.length !== 1) {
      enrollment = null;
      return null;
    }
    const o = options[0],
      a = enrollment;
    if (
      !a ||
      a.side !== o.side ||
      time - a.time > 210 ||
      Math.hypot(o.x - a.x, o.y - a.y) > 0.085
    ) {
      enrollment = { ...o, start: time, time, count: 1 };
      return null;
    }
    a.time = time;
    a.count++;
    if (a.count < 3 || time - a.start < 145) return null;
    preferredSide = o.side;
    enrollment = null;
    return o;
  }
  function selectHand(list, p, time) {
    if (!p.at) return acquire(list, time);
    const dt = time - p.at,
      lead = Math.min(85, dt);
    let x = p.x + p.speedX * lead,
      y = p.y + p.speedY * lead;
    // Identity and motion must agree. Never use the remaining hand by default.
    let choices = list.filter(
      (o) =>
        o.side === preferredSide &&
        o.confidence >= 0.55 &&
        o.span > p.span * 0.49 &&
        o.span < p.span * 1.95 &&
        Math.hypot(o.x - x, o.y - y) < Math.min(0.196, 0.076 + 0.0011 * dt) &&
        Math.hypot(o.x - p.x, o.y - p.y) < Math.min(0.24, 0.065 + 0.00195 * dt),
    );
    if (choices.length !== 1) return null;
    let o = choices[0];
    if (
      list.some(
        (q) =>
          q !== o &&
          Math.hypot(q.x - o.x, q.y - o.y) <
            Math.min(0.13, Math.max(o.span * 0.6, 0.068)),
      )
    )
      return null;
    return o;
  }
  function follow(options, time) {
    const now = performance.now();
    if (performer.at && time - performer.at > 310) cancelControl();
    let p = performer;

    let o = selectHand(options, p, time);
    if (!o) {
      p.opens = p.shut = 0;
      pending = null;
      if (p.at) {
        p.missing = true;
        hands[slot].vx = hands[slot].vy = 0;
        if (time - p.at > 175) {
          p.armed = false;
          trace = [];
        }
      }

      return;
    }
    let h = hands[slot],
      dt = time - (p.at ?? time);
    let x = W * clamp((o.x - 0.23) * 1.48),
      y = H * clamp((o.y - 0.17) * 1.46);
    if (!p.at || p.missing) {
      p.mx = x;
      p.my = y;
      p.vx = p.vy = p.speedX = p.speedY = 0;
      if (!p.at) {
        p.armed = true;
        trace = [];
      }
    } else {
      p.speedX = 0.4 * p.speedX + (0.6 * (o.x - p.x)) / Math.max(12, dt);
      p.speedY = 0.4 * p.speedY + (0.6 * (o.y - p.y)) / Math.max(12, dt);
    }
    p.missing = false;
    p.span = o.span;
    p.at = time;
    p.x = o.x;
    p.y = o.y;
    let dx = x - p.mx,
      dy = y - p.my,
      v = Math.hypot(dx, dy) / Math.max(10, dt);
    swish(v);
    let weight = 0.26 + 0.64 * Math.min(1, v / 1.25);
    p.mx += weight * dx;
    p.my += weight * dy;
    p.vx = p.vx * 0.4 + (0.6 * dx) / Math.max(dt, 12);
    p.vy = p.vy * 0.4 + (0.6 * dy) / Math.max(dt, 12);
    h.at = now;
    h.tx = p.mx;
    h.ty = p.my;
    h.vx = p.vx;
    h.vy = p.vy;
    p.opens = o.open ? (p.opens || 0) + 1 : 0;
    p.shut = o.fist ? (p.shut || 0) + 1 : 0;
    if (p.opens >= 2 && !p.armed) {
      p.armed = true;
      trace = [];
      h.grip = false;
      twinkle([659, 988], 0, 0.038);
    }
    if (p.armed && !o.fist) record(p.mx, p.my);
    if (p.armed && p.shut >= 2) {
      p.armed = false;
      releasePose(now);
    }
    h.grip = o.fist;
  }
  function paintTrace(now) {
    trace = trace.filter((p) => now - p.at < 5000);
    if (now - castAt > 750) echo = [];
    if (!stream) return;
    if (
      pending &&
      performer.at &&
      !performer.missing &&
      now - performer.at < 175 &&
      (!fx || clock - fx.start >= 1650)
    ) {
      let j = pending;
      pending = null;
      if (j.m.idx === active) {
        j.m = aimMountain(j.x, j.y);
        j.x = j.m.x;
        j.y = j.m.y;
      }
      unlock(j.m, j.x, j.y, j.spell);
    }
    let fade = clamp(1 - (now - castAt) / 740),
      points = fade ? echo : trace;
    if (!points.length) return;
    g.save();
    g.lineCap = "round";
    for (let i = 1; i < points.length; i++) {
      let u = points[i - 1],
        v = points[i],
        s = i / points.length;
      g.globalAlpha = fade || s * 0.92;
      stroke(
        u.x,
        u.y,
        v.x,
        v.y,
        3 + s * 9,
        fade ? "#ff5fa8" : slot ? "#8f8df7" : "#ff5fa8",
      );
      stroke(u.x, u.y, v.x, v.y, 1 + s * 3, "#ffffff");
    }
    let p = points.at(-1);
    g.globalAlpha = fade || 0.94;
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(p.x, p.y, fade ? 13 + 65 * (1 - fade) : 13 + sin(t * 6) * 2, 0, 7);
    g.stroke();
    g.restore();
  }

  return {
    follow,
    paintTrace,
    clearPose,
    side: () => preferredSide,
    active: () => !!performer.at && !performer.missing,
    armed: () => !!performer.armed,
    trail: () => trace,
    queued: () => !!pending,
  };
}
const controllers = [controller(0), controller(1)];
function clearPose() {
  controllers.forEach((c) => c.clearPose());
  trace = [];
}
function paintTrace(now) {
  if (!mobile) controllers[0].paintTrace(now);
  controllers[1].paintTrace(now);
}
function processHands(list, time, gestures = [], sides = []) {
  let options = list.map((h, i) =>
    describe(h, gestures[i]?.[0], sides[i]?.[0], performance.now()),
  );
  if (!mobile) controllers[0].follow(options, time);
  controllers[1].follow(options, time);
  let l = !mobile && controllers[0].active(),
    r = controllers[1].active();
  let msg =
    l && r
      ? "Both hands ready"
      : l
        ? "Left hand ready"
        : r
          ? "Right hand ready"
          : "";
  message(
    msg
      ? msg + " · Sweep, then make a fist"
      : mobile
        ? "Show an open palm"
        : "Show either palm on its own side",
  );
}
cam.onclick = () => {
  if (cam.querySelector("span").textContent === "Stop camera") return off();
  demoCamera.checked = false;
  consent.showModal();
};
allow.onclick = async () => {
  consent.close();
  disable();
  let token = ++session;
  cam.querySelector("span").textContent = "Stop camera";
  message("Waiting for camera permission…");
  try {
    let s = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: 480 },
        height: { ideal: 360 },
        frameRate: { ideal: 60 },
        facingMode: "user",
      },
      audio: false,
    });
    if (token !== session) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    const track = s.getVideoTracks()[0];
    track.onended = () => { if (stream === s) off(); };
    video.srcObject = s;
    await video.play();
    if (token !== session) return;
    if (demoCamera.checked) {
      previewCamera(true);
      track.enabled = !document.hidden;
    } else if (document.hidden) return off();
    message("Starting hand tracking…");
    const w = (worker = runWorker());
    stop = false;
    setPaused(stop);
    label();
    function fail(e) {
      if (w !== worker) return;
      console.error(String(e.message || e));
      off();
      message("Camera tracking unavailable · Use touch or mouse");
    }
    w.onerror = fail;
    function send() {
      if (worker !== w) return;
      frameID = requestAnimationFrame(send);
      if (
        stop ||
        document.querySelector("dialog[open]") ||
        busy ||
        video.readyState < 2 ||
        video.currentTime === lastTime
      )
        return;
      busy = true;
      lastTime = video.currentTime;
      let now = performance.now();
      createImageBitmap(video)
        .then((image) => {
          if (w === worker) w.postMessage({ image, now }, [image]);
          else image.close();
        })
        .catch(fail);
    }
    w.onmessage = ({ data }) => {
      if (w !== worker) return;
      if (data.error) return fail(data.error);
      if (data.ready) return send();
      busy = false;
      processHands(data.points, data.time, data.gestures, data.sides);
    };
  } catch (err) {
    if (token === session) {
      off();
      message("Camera unavailable · Use touch or mouse");
      console.error(err);
    }
  }
};
document.addEventListener("visibilitychange", () => {
  if (!stream) return;
  // The presenter switches tabs to start the recorder. Pause frames while away.
  if (video.isConnected) stream.getVideoTracks()[0].enabled = !document.hidden;
  else if (document.hidden) off();
});

window.onresize = build;
build();
requestAnimationFrame(draw);

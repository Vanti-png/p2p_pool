// Drawing. Nothing here runs on a timer: game.js calls draw() only when something changed.

const ATLAS = 128; // pixels per ball in balls.png
const LIGHT = norm([-0.35, 0.5, 0.85]);
const HALF = norm([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);

function norm([x, y, z]) {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

export class View {
  constructor(stage, canvas, table) {
    this.stage = stage;
    this.canvas = canvas;
    this.table = table;
    this.ctx = canvas.getContext("2d");
    this.balls = Array.from({ length: 16 }, () => ({ m: startPose(), canvas: document.createElement("canvas"), dirty: true }));
  }

  async load() {
    this.cue = new Image();
    this.cue.src = "img/cue.webp";
    const atlas = new Image();
    atlas.src = "img/balls.png";
    await Promise.all([this.cue.decode(), atlas.decode()]);
    const c = document.createElement("canvas");
    c.width = atlas.width; c.height = atlas.height;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(atlas, 0, 0);
    this.atlas = x.getImageData(0, 0, c.width, c.height).data;
    this.resize();
  }

  /** Fits the 50x28 table to the stage, turned sideways when the screen is tall. */
  resize() {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.turned = h > w;
    this.scale = Math.min((this.turned ? h : w) / 51, (this.turned ? w : h) / 28.6);
    this.cx = w / 2; this.cy = h / 2;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    const s = this.scale, t = this.table.style;
    t.width = `${50 * s}px`; t.height = `${28 * s}px`;
    t.transform = this.turned
      ? `translate(${this.cx + 14 * s}px, ${this.cy - 25 * s}px) rotate(90deg)`
      : `translate(${this.cx - 25 * s}px, ${this.cy - 14 * s}px)`;
    this.lens = makeLens(Math.max(8, Math.round(s * dpr)));
    for (const b of this.balls) b.dirty = true;
    this.shadow = makeShadow(this.lens.size);
  }

  /** Screen position (relative to the stage) to table coordinates. */
  toTable(px, py) {
    const x = (px - this.cx) / this.scale, y = (py - this.cy) / this.scale;
    return this.turned ? [y, -x] : [x, y];
  }

  /** Table coordinates to screen position (relative to the stage). */
  toStage(x, y) {
    return this.turned ? [this.cx - y * this.scale, this.cy + x * this.scale] : [this.cx + x * this.scale, this.cy + y * this.scale];
  }

  resetBalls() {
    for (const b of this.balls) { b.m = startPose(); b.dirty = true; }
  }

  /** Rolls a ball's surface by the distance (dx, dy) in table units. */
  roll(id, dx, dy) {
    const a = Math.hypot(dx, dy) * 2; // radius is 0.5
    if (a < 1e-5) return;
    const b = this.balls[id];
    // Axis = up x direction of travel, with y pointing up the screen.
    const l = a / 2, kx = dy / l, ky = dx / l;
    const c = Math.cos(a), s = Math.sin(a), t = 1 - c;
    const r = [c + kx * kx * t, kx * ky * t, ky * s, kx * ky * t, c + ky * ky * t, -kx * s, -ky * s, kx * s, c];
    const m = b.m, o = new Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      o[i * 3 + j] = r[i * 3] * m[j] + r[i * 3 + 1] * m[3 + j] + r[i * 3 + 2] * m[6 + j];
    }
    b.m = orthonormal(o);
    b.dirty = true;
  }

  sprite(id) {
    const b = this.balls[id];
    if (b.dirty) {
      paintBall(b.canvas, id, b.m, this.lens, this.atlas);
      b.dirty = false;
    }
    return b.canvas;
  }

  /** Small picture of a ball for the score bar, empty until load() is done. */
  icon(id) {
    if (!this.atlas) return "";
    const c = document.createElement("canvas");
    paintBall(c, id, [1, 0, 0, 0, 1, 0, 0, 0, 1], makeLens(44), this.atlas);
    return c.toDataURL();
  }

  /**
   * scene: {balls, drops: [{id,x,y,k}], aim: {x,y,dx,dy,pull,power,guide}, hand: bool}
   */
  draw(scene) {
    // No pictures yet, or the page was opened in a window without a size.
    if (!this.atlas || !this.lens) return;
    const { ctx, dpr, scale } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const s = scale * dpr, ox = this.cx * dpr, oy = this.cy * dpr;
    if (this.turned) ctx.setTransform(0, s, -s, 0, ox, oy);
    else ctx.setTransform(s, 0, 0, s, ox, oy);

    for (const d of scene.drops) {
      ctx.globalAlpha = 1 - d.k;
      this.#ball(d.id, d.x, d.y, 1 - d.k * 0.3);
    }
    ctx.globalAlpha = 1;
    for (const b of scene.balls) if (!b.in) ctx.drawImage(this.shadow, b.x - 0.62, b.y - 0.55, 1.6, 1.6);
    if (scene.aim?.guide) this.#guide(scene.aim);
    for (const b of scene.balls) if (!b.in) this.#ball(b.id, b.x, b.y, 1);
    if (scene.hand) this.#handRing(scene.balls[0]);
    if (scene.aim) this.#cue(scene.aim);
  }

  #ball(id, x, y, k) {
    const size = (1 + 2 / this.lens.inner) * k;
    this.ctx.drawImage(this.sprite(id), x - size / 2, y - size / 2, size, size);
  }

  #handRing({ x, y }) {
    const { ctx } = this;
    ctx.strokeStyle = "#f4efe2";
    ctx.lineWidth = 0.09;
    ctx.setLineDash([0.35, 0.25]);
    ctx.beginPath(); ctx.arc(x, y, 0.85, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
  }

  #guide({ x, y, dx, dy, guide }) {
    const { ctx } = this, gx = x + dx * guide.t, gy = y + dy * guide.t;
    ctx.lineWidth = 0.08;
    ctx.strokeStyle = "rgba(244,239,226,.8)";
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(gx, gy); ctx.stroke();
    ctx.strokeStyle = guide.ok ? "rgba(244,239,226,.9)" : "#ff8a75";
    ctx.beginPath(); ctx.arc(gx, gy, 0.46, 0, 7); ctx.stroke();
    if (!guide.ball) return;
    const nx = guide.ball.x - gx, ny = guide.ball.y - gy;
    ctx.beginPath(); ctx.moveTo(guide.ball.x, guide.ball.y); ctx.lineTo(guide.ball.x + nx * 2.4, guide.ball.y + ny * 2.4);
    const along = dx * nx + dy * ny, tx = dx - nx * along, ty = dy - ny * along;
    ctx.moveTo(gx, gy); ctx.lineTo(gx + tx * 1.6, gy + ty * 1.6);
    ctx.stroke();
  }

  #cue({ x, y, dx, dy, pull, power }) {
    const { ctx } = this;
    if (power > 0) {
      ctx.lineWidth = 0.22;
      ctx.strokeStyle = power > 0.75 ? "#ff8a75" : "#fbc40d";
      ctx.beginPath(); ctx.arc(x, y, 1.15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * power); ctx.stroke();
    }
    ctx.save();
    ctx.transform(dx, dy, -dy, dx, x + 0.3, y + 0.4);
    ctx.fillStyle = "rgba(0,0,0,.3)";
    ctx.fillRect(-26.4 - pull, -0.15, 25.7, 0.3);
    ctx.restore();
    ctx.save();
    ctx.transform(dx, dy, -dy, dx, x, y);
    ctx.drawImage(this.cue, -26.6 - pull, -0.3, 26, 0.6);
    ctx.restore();
  }
}

/** Number towards the viewer, tilted a little at random. */
function startPose() {
  const a = Math.random() * 6.28, t = 0.2 + Math.random() * 0.7, r = Math.random() * 1.2 - 0.6;
  const kx = Math.cos(a), ky = Math.sin(a), c = Math.cos(t), s = Math.sin(t), q = 1 - c;
  const tilt = [c + kx * kx * q, kx * ky * q, ky * s, kx * ky * q, c + ky * ky * q, -kx * s, -ky * s, kx * s, c];
  const cr = Math.cos(r), sr = Math.sin(r), spin = [cr, -sr, 0, sr, cr, 0, 0, 0, 1], o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    o[i * 3 + j] = tilt[i * 3] * spin[j] + tilt[i * 3 + 1] * spin[3 + j] + tilt[i * 3 + 2] * spin[6 + j];
  }
  return o;
}

function orthonormal(m) {
  const a = norm([m[0], m[1], m[2]]);
  const d = a[0] * m[3] + a[1] * m[4] + a[2] * m[5];
  const b = norm([m[3] - a[0] * d, m[4] - a[1] * d, m[5] - a[2] * d]);
  return [...a, ...b, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Per-pixel surface direction, shading and edge coverage of a ball `inner` pixels wide. */
function makeLens(inner) {
  const size = inner + 2, r = inner / 2, px = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let x = (i + 0.5 - size / 2) / r, y = (size / 2 - j - 0.5) / r;
      const d = Math.hypot(x, y), cover = Math.min(1, (1 - d) * r + 0.5);
      if (cover <= 0) continue;
      if (d > 0.995) { x *= 0.995 / d; y *= 0.995 / d; }
      const z = Math.sqrt(1 - x * x - y * y);
      const light = Math.max(0, x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2]);
      const spec = Math.max(0, x * HALF[0] + y * HALF[1] + z * HALF[2]) ** 90;
      px.push((j * size + i) * 4, x, y, z, (0.42 + 0.66 * light) * (0.72 + 0.28 * Math.sqrt(z)), spec * 190, cover * 255);
    }
  }
  return { size, inner, px: new Float32Array(px) };
}

function makeShadow(size) {
  const c = document.createElement("canvas"), n = (c.width = c.height = size * 2), x = c.getContext("2d");
  const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, "rgba(0,0,0,.6)"); g.addColorStop(0.5, "rgba(0,0,0,.42)"); g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g; x.fillRect(0, 0, n, n);
  return c;
}

function paintBall(canvas, id, m, lens, atlas) {
  const { size, px } = lens;
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d"), img = ctx.createImageData(size, size), out = img.data;
  const row = atlas.length / 4 / (ATLAS * 4), left = (id % 4) * ATLAS, top = (id >> 2) * ATLAS;
  if (row !== ATLAS * 4) throw new Error("unexpected atlas size");
  for (let k = 0; k < px.length; k += 7) {
    const x = px[k + 1], y = px[k + 2], z = px[k + 3];
    const lx = m[0] * x + m[3] * y + m[6] * z, ly = m[1] * x + m[4] * y + m[7] * z, lz = m[2] * x + m[5] * y + m[8] * z;
    const ax = lx < 0 ? -lx : lx, ay = ly < 0 ? -ly : ly, d = ax + ay + (lz < 0 ? -lz : lz);
    let u = lx / d, v = ly / d;
    if (lz < 0) {
      const fu = 1 - (v < 0 ? -v : v), fv = 1 - (u < 0 ? -u : u);
      u = u < 0 ? -fu : fu; v = v < 0 ? -fv : fv;
    }
    let fx = (u + 1) * (ATLAS / 2) - 0.5, fy = (v + 1) * (ATLAS / 2) - 0.5;
    fx = fx < 0 ? 0 : fx > ATLAS - 1.001 ? ATLAS - 1.001 : fx;
    fy = fy < 0 ? 0 : fy > ATLAS - 1.001 ? ATLAS - 1.001 : fy;
    const ix = fx | 0, iy = fy | 0, wx = fx - ix, wy = fy - iy;
    const p = ((top + iy) * ATLAS * 4 + left + ix) * 4, q = p + ATLAS * 16;
    const a = (1 - wx) * (1 - wy), b = wx * (1 - wy), c = (1 - wx) * wy, e = wx * wy;
    const o = px[k], shade = px[k + 4], spec = px[k + 5];
    for (let n = 0; n < 3; n++) {
      out[o + n] = (atlas[p + n] * a + atlas[p + 4 + n] * b + atlas[q + n] * c + atlas[q + 4 + n] * e) * shade + spec;
    }
    out[o + 3] = px[k + 6];
  }
  ctx.putImageData(img, 0, 0);
}

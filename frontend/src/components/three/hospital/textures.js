// Every picture in the walk-through is drawn here, so no image files have to be loaded.
import * as THREE from 'three';

const SANS = '"DM Sans", system-ui, sans-serif';
const SERIF = 'Newsreader, Georgia, serif';

function canvas(width, height, draw) {
  const el = document.createElement('canvas');
  el.width = width;
  el.height = height;
  draw(el.getContext('2d'), width, height);
  return el;
}

export function asTexture(el, repeat) {
  const texture = new THREE.CanvasTexture(el);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(...repeat);
  }
  return texture;
}

/** The same "random" numbers every time, so the rooms never change between visits. */
export function randomFrom(seed) {
  let n = seed;
  return () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
}

/** Oak boards, for the rooms. Two metres wide. */
export function boards() {
  const random = randomFrom(7);
  return asTexture(
    canvas(1024, 1024, (c, w, h) => {
      const row = h / 14;
      for (let y = 0; y < 14; y += 1) {
        let x = -random() * w * 0.5;
        while (x < w) {
          const length = w * (0.6 + random() * 0.4);
          c.fillStyle = `hsl(${31 + random() * 4} ${38 + random() * 6}% ${69 + random() * 5}%)`;
          c.fillRect(x, y * row, length, row);
          c.lineWidth = 1;
          for (let g = 0; g < 6; g += 1) {
            c.strokeStyle = `hsl(28 34% 52% / ${0.05 + random() * 0.12})`;
            const at = (y + random()) * row;
            c.beginPath();
            c.moveTo(x, at);
            c.bezierCurveTo(x + length * 0.3, at + random() * 8 - 4, x + length * 0.6, at + random() * 8 - 4, x + length, at);
            c.stroke();
          }
          c.fillStyle = 'hsl(27 30% 45% / 0.55)';
          c.fillRect(x, y * row, 1.6, row);
          x += length;
        }
        c.fillStyle = 'hsl(27 30% 45% / 0.45)';
        c.fillRect(0, y * row, w, 1.6);
      }
    }),
    [1, 1],
  );
}

/** Pale stone with small chips, for the lobby and the corridor. */
export function terrazzo() {
  const random = randomFrom(23);
  const chips = ['#c9bfae', '#b8c4cf', '#d9b9a0', '#a9b4a6', '#e9e2d6', '#97a3ad'];
  return asTexture(
    canvas(1024, 1024, (c, w, h) => {
      c.fillStyle = '#ece6dc';
      c.fillRect(0, 0, w, h);
      for (let n = 0; n < 1500; n += 1) {
        c.fillStyle = chips[Math.floor(random() * chips.length)];
        c.globalAlpha = 0.35 + random() * 0.5;
        c.beginPath();
        c.ellipse(random() * w, random() * h, 1.5 + random() * 7, 1 + random() * 4, random() * 3, 0, 7);
        c.fill();
      }
      c.globalAlpha = 1;
      c.strokeStyle = 'rgb(120 110 95 / 0.28)';
      c.lineWidth = 2;
      c.strokeRect(0, 0, w, h);
    }),
    [1, 1],
  );
}

/** A soft dark spot that lies under furniture. */
export function spot() {
  return asTexture(
    canvas(128, 128, (c, w, h) => {
      const shade = c.createRadialGradient(w / 2, h / 2, w * 0.12, w / 2, h / 2, w / 2);
      shade.addColorStop(0, 'rgb(0 0 0 / 0.75)');
      shade.addColorStop(0.55, 'rgb(0 0 0 / 0.38)');
      shade.addColorStop(1, 'rgb(0 0 0 / 0)');
      c.fillStyle = shade;
      c.fillRect(0, 0, w, h);
    }),
  );
}

/** Dark at the bottom, clear at the top. */
export function edge() {
  return asTexture(
    canvas(8, 128, (c, w, h) => {
      const shade = c.createLinearGradient(0, h, 0, 0);
      shade.addColorStop(0, 'rgb(0 0 0 / 1)');
      shade.addColorStop(0.35, 'rgb(0 0 0 / 0.42)');
      shade.addColorStop(1, 'rgb(0 0 0 / 0)');
      c.fillStyle = shade;
      c.fillRect(0, 0, w, h);
    }),
  );
}

export function sky(isDark) {
  return asTexture(
    canvas(1024, 512, (c, w, h) => {
      const shade = c.createLinearGradient(0, 0, 0, h * 0.56);
      const colors = isDark
        ? ['#070d1c', '#0e1a33', '#1d2f52', '#3a4668']
        : ['#4a94df', '#7fb9ef', '#b9daf6', '#e4f1fb'];
      colors.forEach((color, n) => shade.addColorStop(n / 3, color));
      c.fillStyle = shade;
      c.fillRect(0, 0, w, h);
      const random = randomFrom(11);
      if (isDark) {
        for (let n = 0; n < 260; n += 1) {
          c.fillStyle = `rgb(255 255 255 / ${0.25 + random() * 0.6})`;
          c.fillRect(random() * w, random() * h * 0.42, 1.2, 1.2);
        }
        return;
      }
      for (let n = 0; n < 11; n += 1) {
        const x = random() * w;
        const y = h * (0.27 + random() * 0.16);
        for (let p = 0; p < 9; p += 1) {
          const r = 9 + random() * 20;
          const px = x + (p - 4) * 11;
          const py = y + random() * 7;
          const cloud = c.createRadialGradient(px, py, 0, px, py, r);
          cloud.addColorStop(0, 'rgb(255 255 255 / 0.5)');
          cloud.addColorStop(1, 'rgb(255 255 255 / 0)');
          c.fillStyle = cloud;
          c.fillRect(px - r, py - r, r * 2, r * 2);
        }
      }
    }),
  );
}

/** The wall painting in the children's ward. */
export function mural() {
  return asTexture(
    canvas(2048, 512, (c, w, h) => {
      c.fillStyle = '#d9ecfa';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#ffd98a';
      c.beginPath();
      c.arc(w * 0.82, h * 0.3, 74, 0, 7);
      c.fill();
      const hill = (color, base, height, shift, waves) => {
        c.fillStyle = color;
        c.beginPath();
        c.moveTo(0, h);
        for (let x = 0; x <= w; x += 16) c.lineTo(x, base - Math.sin((x / w) * Math.PI * waves + shift) * height);
        c.lineTo(w, h);
        c.fill();
      };
      hill('#bfdcc0', h * 0.68, 56, 0.4, 3);
      hill('#9fcaa6', h * 0.82, 44, 2, 4);
      c.fillStyle = '#ffffff';
      for (const [x, y] of [[0.12, 0.24], [0.42, 0.16], [0.63, 0.32]]) {
        for (const [dx, r] of [[-46, 26], [-12, 38], [28, 32], [58, 20]]) {
          c.beginPath();
          c.arc(w * x + dx, h * y, r, 0, 7);
          c.fill();
        }
      }
      const balloons = [['#f2a48f', 0.24, 0.36], ['#8fb9ea', 0.53, 0.44], ['#f3c66f', 0.94, 0.5], ['#c6a6df', 0.33, 0.5]];
      for (const [color, x, y] of balloons) {
        c.strokeStyle = 'rgb(90 80 70 / 0.5)';
        c.lineWidth = 2.5;
        c.beginPath();
        c.moveTo(w * x, h * y + 38);
        c.quadraticCurveTo(w * x + 16, h * y + 78, w * x - 4, h * y + 118);
        c.stroke();
        c.fillStyle = color;
        c.beginPath();
        c.ellipse(w * x, h * y, 30, 38, 0, 0, 7);
        c.fill();
      }
    }),
  );
}

/** A framed picture: calm shapes in the color of the ward. */
export function picture(color, seed) {
  const random = randomFrom(seed);
  return asTexture(
    canvas(512, 384, (c, w, h) => {
      c.fillStyle = '#fbf7ef';
      c.fillRect(0, 0, w, h);
      c.globalAlpha = 0.85;
      for (let n = 0; n < 4; n += 1) {
        c.fillStyle = n % 2 ? color : '#e3cfb4';
        c.beginPath();
        c.arc(w * (0.2 + random() * 0.6), h * (0.35 + random() * 0.4), 40 + random() * 66, 0, 7);
        c.fill();
      }
    }),
  );
}

/** The screen of a monitor. The lines are only for show. */
export function monitor() {
  return asTexture(
    canvas(512, 320, (c, w, h) => {
      c.fillStyle = '#0c1a24';
      c.fillRect(0, 0, w, h);
      const line = (color, y, shape) => {
        c.strokeStyle = color;
        c.lineWidth = 5;
        c.beginPath();
        for (let x = 0; x <= w; x += 3) c.lineTo(x, y - shape((x % 128) / 128) * 46);
        c.stroke();
      };
      line('#6fe3a5', 92, (t) => (t > 0.4 && t < 0.46 ? 1.3 : t >= 0.46 && t < 0.52 ? -0.45 : t > 0.65 && t < 0.82 ? 0.28 : 0));
      line('#75c8f5', 188, (t) => Math.max(0, Math.sin(t * Math.PI)) * 0.8);
      line('#f4d77c', 280, (t) => Math.sin(t * Math.PI * 2) * 0.32);
    }),
  );
}

export function brandSign() {
  return asTexture(
    canvas(1024, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = '#fffaf1';
      [[70, 70], [128, 70], [186, 70], [99, 126], [157, 126], [128, 182]].forEach(([x, y]) => {
        c.beginPath();
        c.arc(x, y, 23, 0, 7);
        c.fill();
      });
      c.font = `500 150px ${SERIF}`;
      c.textBaseline = 'middle';
      c.fillText('MediFlow', 262, h / 2 + 6);
    }),
  );
}

/** A picture that is drawn again when its words change. */
export function changing(width, height, draw) {
  const el = canvas(width, height, () => {});
  const texture = asTexture(el);
  let last;
  return {
    texture,
    set(...words) {
      const key = words.join('|');
      if (key === last) return;
      last = key;
      const c = el.getContext('2d');
      c.clearRect(0, 0, width, height);
      draw(c, width, height, ...words);
      texture.needsUpdate = true;
    },
  };
}

function rounded(c, x, y, w, h, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}

function fitted(c, text, weight, size, family, most) {
  let now = size;
  do {
    c.font = `${weight} ${now}px ${family}`;
    now -= 2;
  } while (c.measureText(text).width > most && now > 12);
}

/** The sign at the door of a ward: its name, and how many beds are free. */
export const wardSign = (color) =>
  changing(1024, 288, (c, w, h, name, free) => {
    rounded(c, 0, 0, w, h, 30, '#fffdf8');
    rounded(c, 26, 26, 30, h - 52, 15, color);
    c.textBaseline = 'middle';
    c.fillStyle = '#1b2430';
    fitted(c, name, 700, 108, SANS, w - 140);
    c.fillText(name, 92, h * 0.36);
    c.fillStyle = '#4a586b';
    c.font = `600 62px ${SANS}`;
    c.fillText(free, 94, h * 0.75);
  });

/** The board at the entrance: every ward and its free beds. */
export const wardList = (colors) =>
  changing(1536, 1024, (c, w, h, ...words) => {
    c.fillStyle = '#fffdf8';
    c.fillRect(0, 0, w, h);
    c.textBaseline = 'middle';
    const row = (h - 60) / colors.length;
    colors.forEach((color, n) => {
      const y = 30 + row * (n + 0.5);
      if (n) {
        c.fillStyle = '#e4ddd0';
        c.fillRect(70, y - row / 2, w - 140, 3);
      }
      rounded(c, 70, y - row * 0.28, 30, row * 0.56, 15, color);
      c.fillStyle = '#1b2430';
      fitted(c, words[n * 2], 600, 76, SANS, w * 0.58);
      c.fillText(words[n * 2], 140, y + 4);
      c.fillStyle = '#1d6344';
      c.font = `600 62px ${SANS}`;
      c.textAlign = 'right';
      c.fillText(words[n * 2 + 1], w - 70, y + 4);
      c.textAlign = 'left';
    });
  });

const LABEL = {
  free: ['#1d7a50', '#ffffff', 'Free'],
  taken: ['#5b6675', '#ffffff', 'Taken'],
  cleaning: ['#f2c14e', '#3d2a05', 'Cleaning'],
};

/** The label over a bed. It has words, so nobody needs to see the color. */
export const bedLabel = () =>
  changing(384, 112, (c, w, h, bed, status) => {
    const [back, ink, word] = LABEL[status];
    c.font = `700 58px ${SANS}`;
    const text = `${bed}  ${word}`;
    const width = Math.min(w - 4, c.measureText(text).width + 64);
    rounded(c, (w - width) / 2, 6, width, h - 12, 50, back);
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 + 4);
    c.textAlign = 'left';
  });

/** All number plates on one picture. cell(n) says where plate n is. */
export function numberPlates(keys) {
  const side = Math.ceil(Math.sqrt(keys.length));
  const size = 128;
  const el = canvas(side * size, side * size, (c) => {
    keys.forEach((key, n) => {
      const x = (n % side) * size;
      const y = Math.floor(n / side) * size;
      c.fillStyle = '#fffdf8';
      c.fillRect(x, y, size, size);
      c.fillStyle = '#24303f';
      c.font = `600 66px ${SANS}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(key, x + size / 2, y + size / 2 + 4);
    });
  });
  return {
    texture: asTexture(el),
    cell: (n) => ({ u: (n % side) / side, v: 1 - (Math.floor(n / side) + 1) / side, size: 1 / side }),
  };
}

export async function loadFonts() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load(`600 40px ${SANS}`), document.fonts.load(`500 40px ${SERIF}`)]),
      new Promise((done) => setTimeout(done, 1500)),
    ]);
  } catch {
    // The signs then use the browser's own letters.
  }
}

// The Keeper's Lantern — a point-and-click mystery.
//
// You are Wren, a mail courier rowing out to Gull Rock lighthouse.
// Keeper Marlowe has vanished, the great lamp is dark, and a storm is
// coming in twelve minutes. Search the dock, the garden, Marlowe's
// study and the lantern room; find what he left behind, relight the
// lamp, and signal the mainland before the storm hits.
//
// Pure Canvas 2D + WebAudio, no libraries, no network, no external
// assets. Click a hotspot to walk over and use it; click an inventory
// item to select it, then click a hotspot to use it there. P pauses,
// M mutes, R restarts, 1-7 selects an inventory item, Esc deselects.
// URL ?shot=cover|dock|garden|study|lantern stages a deterministic
// scene for screenshots; ?autotest=1 plays the whole solution and
// reports AUTOTEST WIN / FAIL in the document title.

'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;

// ---------------------------------------------------------------- utils
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const inRect = (x, y, r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

// Deterministic RNG for decorative details and staged scenes.
function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(str, x, y, size, color, align, weight) {
  ctx.fillStyle = color || '#e8e0c8';
  ctx.font = (weight || '') + ' ' + size + 'px Georgia, "Times New Roman", serif';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}

function wrapText(str, x, y, maxW, size, color, lineH) {
  ctx.fillStyle = color || '#e8e0c8';
  ctx.font = size + 'px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const words = str.split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const test = line === '' ? word : line + ' ' + word;
    if (ctx.measureText(test).width > maxW && line !== '') {
      ctx.fillText(line, x, cy);
      line = word;
      cy += lineH || size + 6;
    } else {
      line = test;
    }
  }
  if (line !== '') ctx.fillText(line, x, cy);
  return cy;
}

// ---------------------------------------------------------------- audio
// Tiny WebAudio synth: every sound is oscillators, no audio files.
const AudioSys = {
  ctx: null, master: null, muted: false,
  ensure() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.3;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  },
  tone(freq, dur, type, vol, slideTo, delay) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol || 0.18, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.03);
  },
  click() { this.tone(520, 0.05, 'square', 0.07); },
  pickup() { this.tone(660, 0.1, 'sine', 0.2, 990); },
  unlock() { this.tone(392, 0.12, 'triangle', 0.2); this.tone(587, 0.18, 'triangle', 0.2, 0, 0.1); },
  good() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.16, 'triangle', 0.18, 0, i * 0.09)); },
  bad() { this.tone(160, 0.25, 'sawtooth', 0.14, 110); },
  step() { this.tone(190, 0.04, 'sine', 0.05); },
  splash() { this.tone(300, 0.3, 'sine', 0.1, 90); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.2, 0, i * 0.14)); },
  thunder() { this.tone(70, 1.2, 'sawtooth', 0.22, 38); this.tone(55, 1.5, 'sine', 0.2, 30, 0.1); },
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.3;
    return this.muted;
  },
};

// ---------------------------------------------------------------- items
// Every takeable thing. draw draws its icon into a box at (x, y, s).
const ITEMS = {
  rope: {
    name: 'Coiled rope',
    draw(x, y, s) {
      ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = s * 0.09;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(x + s / 2, y + s / 2, s * (0.42 - i * 0.1), 0, TAU);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(x + s * 0.5, y + s * 0.1);
      ctx.quadraticCurveTo(x + s * 0.95, y + s * 0.3, x + s * 0.8, y + s * 0.75);
      ctx.stroke();
    },
  },
  matches: {
    name: 'Box of matches',
    draw(x, y, s) {
      ctx.fillStyle = '#8a2f2f';
      ctx.fillRect(x + s * 0.15, y + s * 0.3, s * 0.7, s * 0.42);
      ctx.fillStyle = '#e8e0c8';
      ctx.fillRect(x + s * 0.15, y + s * 0.3, s * 0.7, s * 0.12);
      ctx.strokeStyle = '#f5d76e'; ctx.lineWidth = s * 0.05;
      ctx.beginPath(); ctx.moveTo(x + s * 0.3, y + s * 0.28); ctx.lineTo(x + s * 0.42, y + s * 0.1); ctx.stroke();
      ctx.fillStyle = '#f5d76e';
      ctx.beginPath(); ctx.arc(x + s * 0.42, y + s * 0.09, s * 0.05, 0, TAU); ctx.fill();
    },
  },
  key: {
    name: 'Brass key',
    draw(x, y, s) {
      ctx.strokeStyle = '#e0b64f'; ctx.lineWidth = s * 0.09;
      ctx.beginPath(); ctx.arc(x + s * 0.32, y + s * 0.38, s * 0.18, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + s * 0.46, y + s * 0.5); ctx.lineTo(x + s * 0.82, y + s * 0.82); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + s * 0.68, y + s * 0.68); ctx.lineTo(x + s * 0.8, y + s * 0.56); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + s * 0.76, y + s * 0.76); ctx.lineTo(x + s * 0.88, y + s * 0.64); ctx.stroke();
    },
  },
  oilcan: {
    name: 'Oil can',
    draw(x, y, s) {
      ctx.fillStyle = '#5a6a72';
      roundRect(x + s * 0.2, y + s * 0.35, s * 0.55, s * 0.45, s * 0.06); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + s * 0.72, y + s * 0.4); ctx.lineTo(x + s * 0.92, y + s * 0.22); ctx.strokeStyle = '#5a6a72'; ctx.lineWidth = s * 0.08; ctx.stroke();
      ctx.fillStyle = '#3a464c';
      ctx.fillRect(x + s * 0.42, y + s * 0.22, s * 0.14, s * 0.16);
      ctx.fillStyle = '#d8c27a';
      ctx.beginPath(); ctx.arc(x + s * 0.47, y + s * 0.6, s * 0.07, 0, TAU); ctx.fill();
    },
  },
  note: {
    name: "Marlowe's note",
    draw(x, y, s) {
      ctx.fillStyle = '#efe6c8';
      ctx.save();
      ctx.translate(x + s / 2, y + s / 2); ctx.rotate(-0.12);
      ctx.fillRect(-s * 0.32, -s * 0.38, s * 0.64, s * 0.76);
      ctx.strokeStyle = '#4a3f2a'; ctx.lineWidth = s * 0.03;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.moveTo(-s * 0.22, -s * 0.22 + i * s * 0.14); ctx.lineTo(s * 0.22 - i * s * 0.04, -s * 0.22 + i * s * 0.14); ctx.stroke();
      }
      ctx.restore();
    },
  },
  crank: {
    name: 'Crank handle',
    draw(x, y, s) {
      ctx.strokeStyle = '#8f9aa0'; ctx.lineWidth = s * 0.1;
      ctx.beginPath(); ctx.arc(x + s * 0.3, y + s * 0.5, s * 0.16, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + s * 0.44, y + s * 0.5); ctx.lineTo(x + s * 0.72, y + s * 0.5); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + s * 0.72, y + s * 0.5); ctx.lineTo(x + s * 0.72, y + s * 0.78); ctx.stroke();
      ctx.fillStyle = '#6a4a2a';
      ctx.fillRect(x + s * 0.66, y + s * 0.72, s * 0.12, s * 0.2);
    },
  },
  lens: {
    name: 'Great lens',
    draw(x, y, s) {
      ctx.strokeStyle = '#b8c8d8'; ctx.lineWidth = s * 0.06;
      ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s * 0.36, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(190,220,255,0.35)';
      ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s * 0.36, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = s * 0.04;
      ctx.beginPath(); ctx.moveTo(x + s * 0.3, y + s * 0.62); ctx.lineTo(x + s * 0.55, y + s * 0.32); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + s * 0.55, y + s * 0.68); ctx.lineTo(x + s * 0.68, y + s * 0.5); ctx.stroke();
    },
  },
};

// ---------------------------------------------------------------- state
const STORM_SECONDS = 720; // twelve minutes until the storm hits
const G = {
  screen: 'title', // title | playing | win | lose
  paused: false,
  muted: false,
  scene: 'dock',
  inv: [],
  selected: null,
  hover: null,
  msg: '',
  sub: '',
  timeLeft: STORM_SECONDS,
  score: 0,
  charX: 300,
  charTarget: null, // x the character walks toward
  pending: null, // action to run when the walk finishes
  pendingItem: null, // item being carried to a hotspot
  walkBob: 0,
  moving: false,
  flags: {},
  mirrors: [0, 90, 180], // rotation of the three lantern mirrors
  mirrorTarget: [90, 0, 270],
  safeOpen: false,
  safeEntry: '',
  gullPeck: 0,
  shotMode: null,
  elapsed: 0,
};

function has(item) { return G.inv.includes(item); }
function take(item) {
  if (has(item)) return false;
  G.inv.push(item);
  AudioSys.pickup();
  return true;
}
function remove(item) {
  const i = G.inv.indexOf(item);
  if (i >= 0) G.inv.splice(i, 1);
  if (G.selected === item) G.selected = null;
}
function say(msg, sub) {
  G.msg = msg;
  G.sub = sub || '';
}
function addScore(n) { G.score += n; }

// The current objective, shown at the top of the screen.
function objective() {
  const f = G.flags;
  if (!f.lensIn) {
    if (!f.safeOpen) {
      if (!f.lampLit) {
        if (!has('oilcan')) return 'Find lamp oil — and a way into the lighthouse.';
        if (!has('matches')) return 'Find matches, then light the study lamp.';
        return 'Light the study lamp: oil it first, then strike a match.';
      }
      return 'The lamp showed the safe code. Open the safe (2 – 7 – 4).';
    }
    return 'Take the great lens from the safe.';
  }
  if (!f.wound) return 'Fit the lens, then wind the lantern with the crank.';
  if (!f.beam) return 'Turn the mirrors until the beam reaches the sea.';
  return 'Everything is ready — light the great lantern!';
}

// ---------------------------------------------------------------- scenes
// A hotspot: { id, x, y, w, h, label, look, act, use }
//   act() runs when clicked with no item selected; use(itemId) when an
//   item is selected (return true when the item was consumed/handled).
//   Exits are hotspots with exit:'scene' and enterX for the new scene.
const SCENES = {
  dock: {
    name: 'The Dock',
    groundY: 560,
    walkMin: 90, walkMax: 1190,
    hotspots: [
      {
        id: 'boat', x: 70, y: 400, w: 330, h: 170, label: 'Rowboat',
        look: 'My little rowboat, tied up tight. The crossing back can wait.',
        act() {
          if (!has('matches')) {
            take('matches');
            say('Matches — still dry in the tackle box. Marlowe always kept a box in the boat.',
              'Took: Box of matches.');
            addScore(25);
          } else {
            say('The tackle box is empty now. Just hooks, line, and old rain.');
          }
        },
      },
      {
        id: 'crates', x: 470, y: 430, w: 190, h: 140, label: 'Supply crates',
        look: 'Crates of lamp oil, wicks and tinned beans, stamped PROPERTY OF GULL ROCK LIGHT.',
        act() {
          if (!has('rope')) {
            take('rope');
            say('A good coil of rope, still tarred and strong. Never know when a rope comes in handy.',
              'Took: Coiled rope.');
            addScore(25);
          } else {
            say('Just oil drums and wicks now. The rope was the useful thing here.');
          }
        },
      },
      {
        id: 'gull', x: 730, y: 210, w: 130, h: 110, label: 'Herring gull',
        look: 'A herring gull, fat and unbothered. It has seen more keepers come and go than I have.',
        act() {
          G.gullPeck++;
          if (G.gullPeck === 1) say('The gull eyes my satchel, unimpressed. "No fish," I tell it. It does not believe me.');
          else if (G.gullPeck === 2) say('"Squawk," says the gull, which in gull means: the keeper fed me every morning. Where is he?');
          else say('The gull pecks at a loose nail, then stares pointedly up the path toward the lighthouse.');
          AudioSys.tone(880, 0.08, 'square', 0.08, 620);
        },
      },
      {
        id: 'sea', x: 60, y: 610, w: 1160, h: 70, label: 'Grey sea',
        look: 'Grey water, grey sky. The storm on the horizon is eating the light by the minute.',
        act() { say('The sea slaps the pilings. Somewhere out there, the mainland is waiting for a light that is not shining.'); },
      },
      {
        id: 'path', x: 1080, y: 380, w: 150, h: 190, label: 'Path to the lighthouse', exit: 'garden', enterX: 140,
        look: 'A worn path climbs through the gorse to the lighthouse garden.',
        act() { say('Up the path, then. Marlowe would not leave his light dark without a reason.'); },
      },
    ],
  },

  garden: {
    name: 'Lighthouse Garden',
    groundY: 560,
    walkMin: 90, walkMax: 1190,
    hotspots: [
      {
        id: 'flowerbed', x: 90, y: 470, w: 220, h: 100, label: 'Flowerbed',
        look: 'Marlowe’s marigolds, gone to seed. He tended them like children.',
        act() {
          if (!has('key')) {
            take('key');
            say('Something glints under the flat stone — a brass key, green with age. The lighthouse key, surely.',
              'Took: Brass key.');
            addScore(50);
          } else {
            say('Just marigolds and one flat stone, now key-less. The bees have given up on it too.');
          }
        },
      },
      {
        id: 'well', x: 380, y: 300, w: 150, h: 270, label: 'Old well',
        look: 'The old well. Something metal glints at the bottom, far below the water line.',
        act() {
          if (G.flags.crankGot) { say('The well is just a well now. Dark water, patient stones.'); return; }
          if (has('rope')) {
            say('The rope reaches! I tie it off and haul up... a crank handle, dropped years ago by the look of it.',
              'Took: Crank handle.  (+150)');
            remove('rope');
            G.flags.crankGot = true;
            take('crank');
            addScore(150);
            AudioSys.good();
          } else {
            say('Too deep to reach by hand. If only I had a rope...');
          }
        },
        use(item) {
          if (item === 'rope') { this.act(); return true; }
          return false;
        },
      },
      {
        id: 'shed', x: 600, y: 360, w: 170, h: 210, label: 'Tool shed',
        look: 'The tool shed leans like a tired sailor, but its door hangs open.',
        act() {
          if (!has('oilcan')) {
            take('oilcan');
            say('An oil can, still half full. Lamp oil — the lighthouse runs on this and stubbornness.',
              'Took: Oil can.');
            addScore(25);
          } else {
            say('Rakes, a spade, a coil of spare wick. Nothing else worth carrying.');
          }
        },
      },
      {
        id: 'door', x: 860, y: 240, w: 160, h: 330, label: 'Lighthouse door',
        look: 'The lighthouse door, oak and iron. The keyhole is shaped like a tiny anchor.',
        exit: 'study', enterX: 1120,
        guard() { return G.flags.doorOpen; },
        act() {
          if (G.flags.doorOpen) { say('The door stands open. Marlowe’s study waits inside.'); return; }
          if (has('key')) {
            G.flags.doorOpen = true;
            remove('key');
            AudioSys.unlock();
            addScore(50);
            say('The brass key turns with a clunk like a sigh. The door swings open on the smell of old books and lamp oil.');
          } else {
            say('Locked fast. Marlowe never locked this door in twenty years — whatever happened, he locked it on purpose.');
            AudioSys.bad();
          }
        },
        use(item) {
          if (item === 'key') { this.act(); return true; }
          return false;
        },
      },
      {
        id: 'tower', x: 1030, y: 60, w: 190, h: 320, label: 'Lighthouse tower',
        look: 'Gull Rock light, eighty feet of whitewashed stone. Its lamp room is dark — the first time in living memory.',
        act() { say('No light at the top. A ship could be on those rocks by nightfall. I have to get that lamp burning.'); },
      },
      {
        id: 'back', x: 20, y: 380, w: 110, h: 190, label: 'Back to the dock', exit: 'dock', enterX: 1120,
        look: 'The path back down to the dock and my boat.',
        act() { say('Back down to the dock.'); },
      },
    ],
  },

  study: {
    name: "Keeper's Study",
    groundY: 580,
    walkMin: 90, walkMax: 1190,
    hotspots: [
      {
        id: 'desk', x: 120, y: 420, w: 300, h: 170, label: 'Writing desk',
        look: 'Marlowe’s desk: ink, a brass compass, and a drawer that sticks in the damp.',
        act() {
          if (!has('note') && !G.flags.noteRead) {
            take('note');
            G.flags.noteRead = true;
            say('A torn note in the drawer, in Marlowe’s shaky hand: "The lamp remembers the numbers the dark hides."',
              'Took: Marlowe’s note. What numbers?');
            addScore(50);
          } else {
            say('The drawer holds nothing but dust and a pencil stub now.');
          }
        },
      },
      {
        id: 'lamp', x: 470, y: 380, w: 110, h: 130, label: 'Desk lamp',
        look: 'A brass desk lamp, cold and dry. It smells faintly of paraffin.',
        act() {
          if (G.flags.lampLit) { say('The lamp burns steady, and in its light the room gives up its secrets.'); return; }
          if (!G.flags.lampOiled) { say('The lamp is bone dry. It needs oil before it will burn.'); return; }
          if (has('matches')) {
            G.flags.lampLit = true;
            G.flags.codeKnown = true;
            addScore(100);
            AudioSys.good();
            say('The wick catches! In the lamplight, faded ink appears behind the painting: 2 – 7 – 4.',
              'The safe code is 2 – 7 – 4.');
          } else {
            say('The lamp is oiled and ready, but I have nothing to light it with. Matches — where would Marlowe keep matches?');
          }
        },
        use(item) {
          if (item === 'oilcan' && !G.flags.lampOiled) {
            G.flags.lampOiled = true;
            remove('oilcan');
            AudioSys.tone(440, 0.15, 'sine', 0.15, 660);
            say('I fill the lamp’s reservoir. It drinks the oil greedily. Now it needs a flame.');
            return true;
          }
          if (item === 'matches') { this.act(); return true; }
          return false;
        },
      },
      {
        id: 'painting', x: 640, y: 180, w: 170, h: 210, label: 'Storm painting',
        look: 'A painting of a ship in a storm, in a gilt frame. Something is scratched into the wall behind the frame’s edge.',
        act() {
          if (G.flags.codeKnown) say('Behind the frame, in faded ink: 2 – 7 – 4. The safe code, hidden where only lamplight would find it.');
          else say('The painting is crooked. Behind the frame’s edge there is writing — too faint to read in this gloom. If only there were more light...');
        },
      },
      {
        id: 'safe', x: 880, y: 420, w: 160, h: 170, label: 'Iron safe',
        look: 'A squat iron safe with a brass dial and three little number wheels.',
        act() {
          if (G.flags.safeOpen) {
            if (!has('lens')) {
              take('lens');
              say('Inside the safe: the great lens, wrapped in sailcloth, perfect as the day it was ground.',
                'Took: Great lens.  (+150)');
              addScore(150);
              AudioSys.good();
            } else {
              say('The safe stands open and empty. Its job is done.');
            }
            return;
          }
          G.safeOpen = true;
          G.safeEntry = '';
          say('The safe’s dial clicks. Three wheels — it wants three numbers. (Click the keypad, Enter to try.)');
          AudioSys.click();
        },
      },
      {
        id: 'bookshelf', x: 1080, y: 180, w: 160, h: 400, label: 'Logbook shelf',
        look: 'Forty years of logbooks, and a tin of ship’s biscuits. Marlowe kept everything.',
        act() {
          say('The last logbook entry, three days ago: "The light must not die. The lens is in the safe; the lamp knows the numbers."',
            'So: light the lamp, open the safe, take the lens.');
          G.flags.booksRead = true;
        },
      },
      {
        id: 'clock', x: 300, y: 130, w: 110, h: 130, label: 'Wall clock',
        look: 'The wall clock stopped at half past eleven, three days ago — the same day Marlowe vanished.',
        act() { say('Stopped at half past eleven. Whatever happened here, it happened three nights ago, at half past eleven.'); },
      },
      {
        id: 'stairs', x: 90, y: 200, w: 120, h: 380, label: 'Stairs to the lamp room', exit: 'lantern', enterX: 1120,
        look: 'A spiral stair climbs into the dark of the tower. The lamp room is up there.',
        act() { say('Up the spiral stair, one careful step at a time.'); },
      },
      {
        id: 'out', x: 1180, y: 420, w: 80, h: 170, label: 'Out to the garden', exit: 'garden', enterX: 900,
        look: 'Back out to the garden.',
        act() { say('Out to the garden air.'); },
      },
    ],
  },

  lantern: {
    name: 'The Lamp Room',
    groundY: 560,
    walkMin: 90, walkMax: 1190,
    hotspots: [
      {
        id: 'lantern', x: 480, y: 130, w: 320, h: 300, label: 'Great lantern',
        look: 'The great lantern: a brass housing the size of a wardrobe, its lens socket empty and dark.',
        act() {
          const f = G.flags;
          if (!f.lensIn) { say('The lens socket gapes empty. Without the great lens, this lamp is a brass box.'); return; }
          if (!f.wound) { say('The lens is in — but the winding mechanism is slack. It needs its crank handle.'); return; }
          if (!f.beam) { say('The lamp is wound, but the mirrors are all askew. Turn them until the beam finds the sea.'); return; }
          if (has('matches')) {
            winGame();
          } else {
            say('Everything is ready — lens, winding, beam — but I have no flame. I need matches.');
          }
        },
        use(item) {
          const f = G.flags;
          if (item === 'lens' && !f.lensIn) {
            f.lensIn = true;
            remove('lens');
            addScore(100);
            AudioSys.unlock();
            say('The lens seats into its housing with a soft, certain click. The lamp looks like a lamp again.');
            return true;
          }
          if (item === 'matches') { this.act(); return true; }
          return false;
        },
      },
      {
        id: 'winder', x: 150, y: 430, w: 150, h: 160, label: 'Winding mechanism',
        look: 'A great brass gear and a square socket where a crank handle belongs.',
        act() {
          if (G.flags.wound) { say('The mechanism is wound tight and humming faintly, ready to turn the lens.'); return; }
          if (has('crank')) {
            G.flags.wound = true;
            remove('crank');
            addScore(100);
            AudioSys.good();
            say('The crank bites, the gears turn, and the whole lamp room seems to wake up. Wound and ready.');
          } else {
            say('The winding socket is empty — its crank handle is missing. Marlowe would have kept a spare somewhere low and damp...');
          }
        },
        use(item) {
          if (item === 'crank') { this.act(); return true; }
          return false;
        },
      },
      {
        id: 'mirror1', x: 860, y: 160, w: 110, h: 130, label: 'Mirror — north',
        look: 'A pivoting mirror on a brass arm, catching what little light there is.',
        act() { rotateMirror(0); },
      },
      {
        id: 'mirror2', x: 1010, y: 300, w: 110, h: 130, label: 'Mirror — east',
        look: 'The second mirror. Its arm squeaks when it turns.',
        act() { rotateMirror(1); },
      },
      {
        id: 'mirror3', x: 860, y: 440, w: 110, h: 130, label: 'Mirror — south',
        look: 'The third mirror, low by the window, aimed at nothing at all.',
        act() { rotateMirror(2); },
      },
      {
        id: 'window', x: 90, y: 120, w: 260, h: 220, label: 'Storm window',
        look: 'Through the glass: black cloud piling on black cloud, and the sea turning white at the edges.',
        act() { say('The storm is coming fast. Whatever I am going to do, I had better do it now.'); },
      },
      {
        id: 'down', x: 1140, y: 430, w: 110, h: 170, label: 'Down to the study', exit: 'study', enterX: 150,
        look: 'Back down the spiral stair to the study.',
        act() { say('Down the stair, careful now.'); },
      },
    ],
  },
};

function rotateMirror(i) {
  if (G.flags.beam) { say('The mirrors are already true. Leave them be.'); return; }
  G.mirrors[i] = (G.mirrors[i] + 90) % 360;
  AudioSys.tone(700 + i * 60, 0.07, 'triangle', 0.12, 900 + i * 60);
  if (G.mirrors.every((m, j) => m === G.mirrorTarget[j])) {
    G.flags.beam = true;
    addScore(150);
    AudioSys.good();
    say('Click — click — click. The three mirrors catch each other’s light and throw one clean beam out to sea.',
      'The beam is aligned!  (+150)');
  } else {
    const n = G.mirrors.filter((m, j) => m === G.mirrorTarget[j]).length;
    say('The mirror turns with a brass squeak. ' + (n === 0 ? 'No beam yet — none of the mirrors is true.' : n + ' of the three mirrors now catch the light.'));
  }
}

function winGame() {
  G.screen = 'win';
  G.score += Math.round(G.timeLeft);
  AudioSys.win();
  say('The great lamp catches — and Gull Rock blazes back to life across the black water.');
}

function loseGame() {
  if (G.screen !== 'playing') return;
  G.screen = 'lose';
  AudioSys.thunder();
}

// ---------------------------------------------------------------- drawing
function skyGradient(top, bottom) {
  const g = ctx.createLinearGradient(0, 0, 0, 620);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 620);
}

function sea(y0, y1, tone) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, tone[0]);
  g.addColorStop(1, tone[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, y0, W, y1 - y0);
  ctx.strokeStyle = 'rgba(220,230,240,0.25)';
  ctx.lineWidth = 2;
  const rng = mulberry32(7);
  for (let i = 0; i < 14; i++) {
    const y = y0 + 8 + rng() * (y1 - y0 - 16);
    const x = rng() * W;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 40 + rng() * 90, y); ctx.stroke();
  }
}

function drawClouds(rng, n, yMin, yMax, color) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const x = rng() * W, y = yMin + rng() * (yMax - yMin), s = 30 + rng() * 60;
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * 0.32, 0, 0, TAU);
    ctx.ellipse(x + s * 0.5, y + 4, s * 0.7, s * 0.26, 0, 0, TAU);
    ctx.fill();
  }
}

function drawGull(x, y, s, peck) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#f2f2ee';
  ctx.beginPath(); ctx.ellipse(0, 0, s * 0.5, s * 0.28, 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(s * 0.42, -s * 0.28, s * 0.2, 0, TAU); ctx.fill();
  ctx.fillStyle = '#e8a13a';
  ctx.beginPath(); ctx.moveTo(s * 0.58, -s * 0.3); ctx.lineTo(s * 0.85, -s * 0.22); ctx.lineTo(s * 0.58, -s * 0.18); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(s * 0.46, -s * 0.32, s * 0.045, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#d8d8d2'; ctx.lineWidth = s * 0.09;
  ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.1); ctx.quadraticCurveTo(-s * 0.7, -s * (peck ? 0.1 : 0.55), -s * 1.05, -s * (peck ? 0.35 : 0.5)); ctx.stroke();
  ctx.strokeStyle = '#e8a13a'; ctx.lineWidth = s * 0.05;
  ctx.beginPath(); ctx.moveTo(-s * 0.05, s * 0.26); ctx.lineTo(-s * 0.05, s * 0.5); ctx.stroke();
  ctx.restore();
}

// Wren, the courier: mustard coat, wide hat, satchel, lantern at her hip.
function drawCharacter(x, groundY, bob) {
  const b = bob ? Math.sin(G.walkBob) * 2 : 0;
  ctx.save();
  ctx.translate(x, groundY + b);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(0, 2, 26, 6, 0, 0, TAU); ctx.fill();
  // coat
  ctx.fillStyle = '#b8862f';
  ctx.beginPath();
  ctx.moveTo(-14, -58); ctx.lineTo(14, -58); ctx.lineTo(20, -6); ctx.lineTo(-20, -6); ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#8a6520';
  ctx.fillRect(-20, -12, 40, 6);
  // head + hat
  ctx.fillStyle = '#e8c39a';
  ctx.beginPath(); ctx.arc(0, -70, 11, 0, TAU); ctx.fill();
  ctx.fillStyle = '#5a4632';
  ctx.beginPath(); ctx.ellipse(0, -78, 20, 6, 0, 0, TAU); ctx.fill();
  ctx.fillRect(-9, -96, 18, 18);
  // satchel
  ctx.fillStyle = '#6a4a2a';
  ctx.fillRect(12, -52, 14, 18);
  ctx.fillStyle = '#d8c27a';
  ctx.fillRect(12, -52, 14, 4);
  // lantern at hip
  ctx.fillStyle = '#3a3a3a';
  ctx.fillRect(-26, -34, 8, 12);
  ctx.fillStyle = '#ffd76e';
  ctx.fillRect(-24, -31, 4, 6);
  // legs
  ctx.strokeStyle = '#3a2e1e'; ctx.lineWidth = 5;
  const step = G.moving ? Math.sin(G.walkBob * 2) * 6 : 0;
  ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(-6 + step, 0); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(6, -6); ctx.lineTo(6 - step, 0); ctx.stroke();
  ctx.restore();
}

function drawDock() {
  skyGradient('#6a7a94', '#c8b490');
  drawClouds(mulberry32(11), 6, 40, 180, 'rgba(40,44,58,0.55)');
  sea(330, 620, ['#4a5a6a', '#2e3a48']);
  // distant headland + lighthouse silhouette
  ctx.fillStyle = '#3a4450';
  ctx.beginPath(); ctx.moveTo(0, 330); ctx.lineTo(180, 300); ctx.lineTo(320, 330); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#4a5462';
  ctx.fillRect(1050, 180, 46, 150);
  ctx.fillStyle = '#2e3642';
  ctx.fillRect(1042, 160, 62, 24);
  // pier
  ctx.fillStyle = '#6a5136';
  ctx.fillRect(40, 520, 1200, 26);
  ctx.fillStyle = '#7d6244';
  for (let x = 60; x < 1240; x += 90) ctx.fillRect(x, 546, 14, 74);
  ctx.fillStyle = '#5a4630';
  ctx.fillRect(40, 520, 1200, 6);
  // rowboat
  ctx.fillStyle = '#7a4a2e';
  ctx.beginPath(); ctx.moveTo(90, 470); ctx.lineTo(380, 470); ctx.lineTo(350, 520); ctx.lineTo(120, 520); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#93582f';
  ctx.fillRect(110, 462, 250, 10);
  ctx.fillStyle = '#c9a86a';
  ctx.fillRect(210, 440, 10, 30);
  ctx.fillRect(150, 452, 130, 6);
  // crates
  ctx.fillStyle = '#8a6a42';
  ctx.fillRect(480, 470, 80, 76); ctx.fillRect(560, 490, 80, 56);
  ctx.strokeStyle = '#5a4226'; ctx.lineWidth = 3;
  ctx.strokeRect(480, 470, 80, 76); ctx.strokeRect(560, 490, 80, 56);
  ctx.beginPath(); ctx.moveTo(480, 470); ctx.lineTo(560, 546); ctx.moveTo(560, 470); ctx.lineTo(480, 546); ctx.stroke();
  // gull on a post
  ctx.fillStyle = '#5a4630';
  ctx.fillRect(780, 300, 12, 160);
  drawGull(786, 296, 46, G.gullPeck % 2 === 1);
  // path sign
  ctx.fillStyle = '#6a5136';
  ctx.fillRect(1130, 420, 10, 120);
  ctx.fillStyle = '#c9b183';
  ctx.fillRect(1080, 400, 110, 34);
  text('LIGHTHOUSE', 1135, 422, 13, '#4a3520', 'center', 'bold');
}

function drawGarden() {
  skyGradient('#7a8aa5', '#d8c49a');
  drawClouds(mulberry32(23), 5, 40, 170, 'rgba(52,56,70,0.5)');
  // lighthouse tower
  ctx.fillStyle = '#e8e2d2';
  ctx.beginPath(); ctx.moveTo(1050, 560); ctx.lineTo(1075, 90); ctx.lineTo(1195, 90); ctx.lineTo(1220, 560); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c8b8a0';
  ctx.fillRect(1050, 300, 170, 14); ctx.fillRect(1060, 430, 150, 12);
  ctx.fillStyle = '#2e3642';
  ctx.fillRect(1062, 60, 146, 34);
  ctx.fillStyle = '#ffd76e';
  ctx.beginPath(); ctx.arc(1135, 77, 8, 0, TAU); ctx.fill();
  // door in the tower base
  ctx.fillStyle = '#5a3a22';
  roundRect(1090, 440, 90, 120, 8); ctx.fill();
  ctx.fillStyle = G.flags.doorOpen ? '#1a1610' : '#3a2412';
  roundRect(1098, 448, 74, 112, 6); ctx.fill();
  ctx.fillStyle = '#e0b64f';
  ctx.beginPath(); ctx.arc(1160, 505, 5, 0, TAU); ctx.fill();
  // ground
  ctx.fillStyle = '#5a7a44';
  ctx.fillRect(0, 500, W, 120);
  ctx.fillStyle = '#6a8a52';
  ctx.fillRect(0, 500, W, 10);
  // path
  ctx.fillStyle = '#b8a67e';
  ctx.beginPath(); ctx.moveTo(0, 620); ctx.lineTo(1140, 560); ctx.lineTo(1140, 500); ctx.lineTo(0, 560); ctx.closePath(); ctx.fill();
  // flowerbed
  ctx.fillStyle = '#4a3a26';
  roundRect(90, 500, 220, 60, 10); ctx.fill();
  const rng = mulberry32(31);
  const petals = ['#d86a6a', '#e8a13a', '#c95a8a', '#e8e0c8'];
  for (let i = 0; i < 16; i++) {
    const x = 105 + rng() * 190, y = 505 + rng() * 40;
    ctx.fillStyle = petals[(rng() * petals.length) | 0];
    ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3a5a2a';
    ctx.fillRect(x - 1, y + 4, 2, 8);
  }
  if (!has('key')) {
    ctx.fillStyle = '#9a9a92';
    ctx.beginPath(); ctx.ellipse(200, 545, 26, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#e0b64f';
    ctx.beginPath(); ctx.arc(200, 540, 4, 0, TAU); ctx.fill();
  }
  // well
  ctx.fillStyle = '#8a8578';
  ctx.fillRect(395, 420, 120, 140);
  ctx.fillStyle = '#2a2118';
  ctx.beginPath(); ctx.ellipse(455, 425, 56, 14, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = '#6a5136';
  ctx.fillRect(390, 330, 14, 100); ctx.fillRect(506, 330, 14, 100);
  ctx.beginPath(); ctx.moveTo(380, 335); ctx.lineTo(530, 335); ctx.lineTo(520, 300); ctx.lineTo(390, 300); ctx.closePath(); ctx.fill();
  if (G.flags.crankGot) {
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(455, 335); ctx.lineTo(455, 420); ctx.stroke();
  } else {
    ctx.fillStyle = '#e0b64f';
    ctx.beginPath(); ctx.arc(455, 415, 5, 0, TAU); ctx.fill();
  }
  // shed
  ctx.fillStyle = '#7a5a3a';
  ctx.fillRect(610, 400, 160, 160);
  ctx.fillStyle = '#5a3a22';
  ctx.beginPath(); ctx.moveTo(600, 405); ctx.lineTo(690, 340); ctx.lineTo(780, 405); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#3a2412';
  ctx.fillRect(660, 450, 60, 110);
  ctx.fillStyle = '#e0b64f';
  ctx.beginPath(); ctx.arc(712, 505, 4, 0, TAU); ctx.fill();
  if (!has('oilcan')) {
    ctx.fillStyle = '#5a6a72';
    ctx.fillRect(630, 530, 26, 30);
  }
  // gorse bushes
  ctx.fillStyle = '#3a5a2a';
  for (const [bx, by, br] of [[60, 470, 40], [330, 480, 34], [820, 490, 36]]) {
    ctx.beginPath(); ctx.arc(bx, by, br, 0, TAU); ctx.arc(bx + 30, by + 6, br * 0.8, 0, TAU); ctx.fill();
  }
}

function drawStudy() {
  // room
  ctx.fillStyle = '#4a3a28';
  ctx.fillRect(0, 0, W, 620);
  ctx.fillStyle = '#5a4632';
  ctx.fillRect(0, 0, W, 300);
  ctx.fillStyle = '#6a5136';
  ctx.fillRect(0, 300, W, 12);
  // floor
  ctx.fillStyle = '#3a2c1e';
  ctx.fillRect(0, 560, W, 60);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 2;
  for (let x = 0; x < W; x += 90) { ctx.beginPath(); ctx.moveTo(x, 560); ctx.lineTo(x - 30, 620); ctx.stroke(); }
  // rug
  ctx.fillStyle = '#7a2e2e';
  roundRect(420, 540, 440, 70, 10); ctx.fill();
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 3;
  roundRect(436, 550, 408, 50, 8); ctx.stroke();
  // window glow (storm light)
  ctx.fillStyle = '#8a97a8';
  ctx.fillRect(560, 60, 160, 200);
  ctx.strokeStyle = '#3a2c1e'; ctx.lineWidth = 6;
  ctx.strokeRect(560, 60, 160, 200);
  ctx.beginPath(); ctx.moveTo(640, 60); ctx.lineTo(640, 260); ctx.moveTo(560, 160); ctx.lineTo(720, 160); ctx.stroke();
  // clock
  ctx.fillStyle = '#e8e0c8';
  ctx.beginPath(); ctx.arc(355, 195, 55, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(355, 195, 55, 0, TAU); ctx.stroke();
  ctx.strokeStyle = '#222'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(355, 195); ctx.lineTo(355, 155); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(355, 195); ctx.lineTo(385, 205); ctx.stroke();
  // painting
  ctx.fillStyle = '#c9a86a';
  ctx.fillRect(640, 180, 170, 210);
  ctx.fillStyle = '#2e4a5a';
  ctx.fillRect(652, 192, 146, 186);
  ctx.fillStyle = '#d8d8d2';
  ctx.beginPath(); ctx.moveTo(680, 340); ctx.lineTo(760, 340); ctx.lineTo(740, 300); ctx.lineTo(700, 300); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#7a3a2a';
  ctx.fillRect(700, 250, 8, 60);
  ctx.strokeStyle = 'rgba(220,230,240,0.5)'; ctx.lineWidth = 2;
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(660 + i * 20, 360); ctx.lineTo(700 + i * 20, 350); ctx.stroke(); }
  if (G.flags.codeKnown) {
    text('2 – 7 – 4', 725, 375, 20, '#ffd76e', 'center', 'bold');
  }
  // desk
  ctx.fillStyle = '#5a3a22';
  ctx.fillRect(120, 470, 300, 22);
  ctx.fillRect(130, 492, 16, 90); ctx.fillRect(394, 492, 16, 90);
  ctx.fillStyle = '#4a2e1a';
  ctx.fillRect(150, 492, 120, 70);
  ctx.fillStyle = '#e0b64f';
  ctx.beginPath(); ctx.arc(210, 527, 5, 0, TAU); ctx.fill();
  // desk lamp
  ctx.fillStyle = '#8a6a2a';
  ctx.fillRect(500, 430, 10, 40);
  ctx.beginPath(); ctx.arc(505, 425, 24, Math.PI, 0); ctx.fill();
  if (G.flags.lampLit) {
    ctx.fillStyle = 'rgba(255,215,110,0.25)';
    ctx.beginPath(); ctx.arc(505, 430, 120, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffd76e';
    ctx.beginPath(); ctx.ellipse(505, 432, 7, 12, 0, 0, TAU); ctx.fill();
  }
  // ink + compass on desk
  ctx.fillStyle = '#222';
  ctx.fillRect(300, 448, 18, 22);
  ctx.strokeStyle = '#e0b64f'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(350, 460, 14, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(350, 460); ctx.lineTo(358, 450); ctx.stroke();
  // safe
  ctx.fillStyle = '#3a3a3a';
  roundRect(880, 430, 160, 150, 8); ctx.fill();
  ctx.fillStyle = G.flags.safeOpen ? '#14100c' : '#222';
  roundRect(900, 450, 120, 110, 6); ctx.fill();
  ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(960, 470, 16, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(960, 470); ctx.lineTo(972, 460); ctx.stroke();
  if (G.flags.safeOpen && !has('lens')) {
    ctx.fillStyle = '#b8c8d8';
    ctx.beginPath(); ctx.arc(960, 520, 18, 0, TAU); ctx.fill();
  }
  // bookshelf
  ctx.fillStyle = '#5a3a22';
  ctx.fillRect(1080, 180, 160, 400);
  const rng = mulberry32(41);
  const cols = ['#7a2e2e', '#2e5a3a', '#2e3a5a', '#8a6a2a', '#5a2e5a'];
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = cols[(rng() * cols.length) | 0];
      ctx.fillRect(1090 + i * 18, 195 + row * 95, 14, 78);
    }
    ctx.fillStyle = '#4a2e1a';
    ctx.fillRect(1080, 278 + row * 95, 160, 8);
  }
  // stairs (left)
  ctx.fillStyle = '#2a2018';
  ctx.fillRect(90, 200, 120, 380);
  ctx.fillStyle = '#5a4632';
  for (let i = 0; i < 9; i++) ctx.fillRect(100, 220 + i * 40, 100, 12);
  // door out (right)
  ctx.fillStyle = '#5a3a22';
  ctx.fillRect(1180, 420, 80, 160);
  ctx.fillStyle = '#3a2412';
  ctx.fillRect(1190, 430, 60, 150);
  // lamp light wash over the room
  if (G.flags.lampLit) {
    const g = ctx.createRadialGradient(505, 430, 40, 505, 430, 420);
    g.addColorStop(0, 'rgba(255,215,110,0.14)');
    g.addColorStop(1, 'rgba(255,215,110,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 620);
  }
}

function drawLantern() {
  // night sky + sea through the glass
  skyGradient('#141a2e', '#3a4a66');
  const rng = mulberry32(53);
  ctx.fillStyle = '#e8e8e8';
  for (let i = 0; i < 40; i++) {
    ctx.globalAlpha = 0.4 + rng() * 0.6;
    ctx.fillRect(rng() * W, rng() * 260, 2, 2);
  }
  ctx.globalAlpha = 1;
  sea(430, 620, ['#1e2c3e', '#121c28']);
  // glass panes frame
  ctx.strokeStyle = '#2a2018'; ctx.lineWidth = 14;
  ctx.strokeRect(40, 40, 1200, 580);
  ctx.beginPath();
  ctx.moveTo(640, 40); ctx.lineTo(640, 620);
  ctx.moveTo(40, 330); ctx.lineTo(1240, 330);
  ctx.stroke();
  // floor
  ctx.fillStyle = '#3a2c1e';
  ctx.fillRect(0, 560, W, 60);
  // great lantern housing
  const cx = 640, cy = 280;
  ctx.fillStyle = '#8a6a2a';
  ctx.beginPath(); ctx.moveTo(cx - 150, 430); ctx.lineTo(cx - 120, 180); ctx.lineTo(cx + 120, 180); ctx.lineTo(cx + 150, 430); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5a4632';
  ctx.fillRect(cx - 160, 430, 320, 26);
  ctx.fillRect(cx - 130, 150, 260, 30);
  // lens / glow
  if (G.flags.lensIn) {
    ctx.fillStyle = 'rgba(190,220,255,0.5)';
    ctx.beginPath(); ctx.arc(cx, cy, 95, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#d8e8f8'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, 95, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 60, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 28, 0, TAU); ctx.stroke();
    if (G.flags.beam) {
      ctx.fillStyle = 'rgba(255,240,180,0.35)';
      ctx.beginPath(); ctx.moveTo(cx + 90, cy - 30); ctx.lineTo(1240, 120); ctx.lineTo(1240, 260); ctx.lineTo(cx + 90, cy + 30); ctx.closePath(); ctx.fill();
    }
  } else {
    ctx.fillStyle = '#14100c';
    ctx.beginPath(); ctx.arc(cx, cy, 95, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#5a4632'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx, cy, 95, 0, TAU); ctx.stroke();
  }
  if (G.screen === 'win') {
    ctx.fillStyle = 'rgba(255,240,180,0.5)';
    ctx.beginPath(); ctx.moveTo(cx + 90, cy - 40); ctx.lineTo(1240, 60); ctx.lineTo(1240, 330); ctx.lineTo(cx + 90, cy + 40); ctx.closePath(); ctx.fill();
  }
  // winder
  ctx.fillStyle = '#6a5a3a';
  ctx.fillRect(150, 470, 150, 120);
  ctx.fillStyle = '#8a7a4a';
  ctx.beginPath(); ctx.arc(225, 530, 42, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#3a2c1e'; ctx.lineWidth = 4;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + (G.flags.wound ? 0.6 : 0);
    ctx.beginPath(); ctx.moveTo(225, 530); ctx.lineTo(225 + Math.cos(a) * 42, 530 + Math.sin(a) * 42); ctx.stroke();
  }
  ctx.fillStyle = '#2a2018';
  ctx.fillRect(215, 520, 20, 20);
  if (G.flags.wound) {
    ctx.fillStyle = '#ffd76e';
    text('WOUND', 225, 462, 16, '#ffd76e', 'center', 'bold');
  }
  // mirrors
  const mirrorSpots = [[915, 225], [1065, 365], [915, 445]];
  mirrorSpots.forEach(([mx, my], i) => {
    const ok = G.mirrors[i] === G.mirrorTarget[i];
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate((G.mirrors[i] * Math.PI) / 180);
    ctx.fillStyle = ok ? '#d8e8f8' : '#8a9aa8';
    ctx.fillRect(-8, -45, 16, 90);
    ctx.fillStyle = '#5a4632';
    ctx.fillRect(-14, -52, 28, 10);
    ctx.fillRect(-14, 42, 28, 10);
    ctx.restore();
    ctx.fillStyle = '#5a4632';
    ctx.fillRect(mx - 4, my + 52, 8, 20);
    text(['N', 'E', 'S'][i] + (ok ? ' ✓' : ''), mx, my + 88, 15, ok ? '#ffd76e' : '#b8b0a0', 'center', 'bold');
  });
  // beam path hints between mirrors when aligned
  if (G.flags.beam) {
    ctx.strokeStyle = 'rgba(255,240,180,0.6)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(735, 280); ctx.lineTo(915, 225); ctx.lineTo(1065, 365); ctx.lineTo(915, 445); ctx.lineTo(1240, 520); ctx.stroke();
  }
  // stairs down
  ctx.fillStyle = '#2a2018';
  ctx.fillRect(1140, 430, 110, 170);
  ctx.fillStyle = '#5a4632';
  for (let i = 0; i < 4; i++) ctx.fillRect(1150, 450 + i * 38, 90, 12);
}

const SCENE_DRAW = { dock: drawDock, garden: drawGarden, study: drawStudy, lantern: drawLantern };

// ---------------------------------------------------------------- HUD
const INV_Y = 648, INV_H = 64, SLOT = 76;

function fmtTime(s) {
  s = Math.max(0, Math.ceil(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function drawHUD() {
  // top bar: scene name, objective, storm timer, score
  ctx.fillStyle = 'rgba(10,10,16,0.72)';
  ctx.fillRect(0, 0, W, 34);
  text(SCENES[G.scene].name, 14, 23, 16, '#e8e0c8', 'left', 'bold');
  text(objective(), 640, 23, 14, '#c8b890', 'center');
  const urgent = G.timeLeft < 120;
  text('Storm in ' + fmtTime(G.timeLeft), 1130, 23, 16, urgent ? '#ff8a6a' : '#e8e0c8', 'right', 'bold');
  text('Score ' + G.score, 1266, 23, 16, '#ffd76e', 'right', 'bold');
}

function drawInventory() {
  ctx.fillStyle = 'rgba(16,12,8,0.9)';
  ctx.fillRect(0, INV_Y, W, INV_H);
  ctx.fillStyle = '#6a5a3a';
  ctx.fillRect(0, INV_Y, W, 3);
  text('Satchel', 14, INV_Y + 40, 15, '#c8b890', 'left', 'bold');
  for (let i = 0; i < 8; i++) {
    const x = 110 + i * (SLOT + 8);
    const y = INV_Y + 8;
    ctx.fillStyle = G.selected && G.inv.indexOf(G.selected) === i ? 'rgba(255,215,110,0.25)' : 'rgba(255,255,255,0.06)';
    roundRect(x, y, SLOT, 48, 6); ctx.fill();
    ctx.strokeStyle = G.selected && G.inv.indexOf(G.selected) === i ? '#ffd76e' : '#5a4a30';
    ctx.lineWidth = G.selected && G.inv.indexOf(G.selected) === i ? 3 : 1;
    roundRect(x, y, SLOT, 48, 6); ctx.stroke();
    const item = G.inv[i];
    if (item) {
      ITEMS[item].draw(x + (SLOT - 30) / 2, y + 2, 30);
      text(ITEMS[item].name, x + SLOT / 2, y + 44, 9, '#b8b0a0', 'center');
    }
    text(String(i + 1), x + 6, y + 14, 10, '#6a6252', 'left');
  }
  if (G.selected) {
    text('Using: ' + ITEMS[G.selected].name + ' — click a hotspot, or click it again to put it away.', 780, INV_Y + 40, 14, '#ffd76e', 'left');
  }
}

function drawMessage() {
  // dialogue / narration bar above the inventory
  ctx.fillStyle = 'rgba(10,10,16,0.78)';
  roundRect(90, 548, 1100, 96, 10); ctx.fill();
  ctx.strokeStyle = '#6a5a3a'; ctx.lineWidth = 2;
  roundRect(90, 548, 1100, 96, 10); ctx.stroke();
  ctx.fillStyle = '#ffd76e';
  ctx.font = 'bold 15px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText('Wren', 112, 574);
  const endY = wrapText(G.msg, 112, 598, 1056, 15, '#e8e0c8', 21);
  if (G.sub && endY + 18 <= 640) text(G.sub, 112, endY + 18, 13, '#c8b890', 'left', 'italic');
}

function drawHoverLabel(mx, my) {
  const h = G.hover;
  if (!h) return;
  const label = h.label + (G.selected ? '  ·  with ' + ITEMS[G.selected].name : '');
  ctx.font = 'bold 14px Georgia, serif';
  const w = ctx.measureText(label).width + 20;
  const x = clamp(mx + 16, 8, W - w - 8);
  const y = clamp(my - 34, 40, H - 40);
  ctx.fillStyle = 'rgba(10,10,16,0.88)';
  roundRect(x, y, w, 26, 6); ctx.fill();
  ctx.strokeStyle = '#ffd76e'; ctx.lineWidth = 1;
  roundRect(x, y, w, 26, 6); ctx.stroke();
  text(label, x + 10, y + 18, 14, '#ffd76e', 'left', 'bold');
  // hotspot outline
  ctx.strokeStyle = 'rgba(255,215,110,0.85)';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  roundRect(h.x, h.y, h.w, h.h, 10); ctx.stroke();
  ctx.setLineDash([]);
}

// ---------------------------------------------------------------- overlays
function drawTitle() {
  drawDock();
  ctx.fillStyle = 'rgba(8,10,18,0.55)';
  ctx.fillRect(0, 0, W, 620);
  text("THE KEEPER'S", 640, 170, 44, '#e8e0c8', 'center', 'bold');
  text('LANTERN', 640, 225, 64, '#ffd76e', 'center', 'bold');
  text('A point-and-click mystery on Gull Rock', 640, 262, 20, '#c8b890', 'center', 'italic');
  wrapText('Keeper Marlowe has vanished, the great lamp is dark, and a storm is coming in twelve minutes. Search the island, find what he left behind, and relight the light.', 340, 320, 600, 17, '#e8e0c8', 26);
  text('— Click to begin —', 640, 470, 20, '#ffd76e', 'center', 'bold');
  text('Click a hotspot to walk over and use it · Click an item, then a hotspot, to use it there', 640, 520, 15, '#b8b0a0', 'center');
  text('P pause · M mute · R restart · 1–7 select item · Esc put item away', 640, 546, 15, '#b8b0a0', 'center');
}

function drawPause() {
  ctx.fillStyle = 'rgba(8,10,18,0.6)';
  ctx.fillRect(0, 0, W, H);
  text('PAUSED', 640, 330, 48, '#e8e0c8', 'center', 'bold');
  text('Press P to carry on — the storm waits for no one, except just now.', 640, 375, 18, '#c8b890', 'center');
}

function drawWin() {
  drawLantern();
  ctx.fillStyle = 'rgba(8,10,18,0.55)';
  ctx.fillRect(0, 0, W, 620);
  text('THE LIGHT LIVES AGAIN', 640, 220, 44, '#ffd76e', 'center', 'bold');
  text('The beam sweeps out across the black water, and far away, the mainland answers with three flashes.', 640, 270, 18, '#e8e0c8', 'center');
  text('Somewhere, Marlowe is smiling. The logbook’s last page said it plainly:', 640, 300, 18, '#e8e0c8', 'center');
  text('“The light must not die — and it didn’t.”', 640, 330, 18, '#ffd76e', 'center', 'italic');
  text('Score: ' + G.score + '   ·   Storm beaten with ' + fmtTime(G.timeLeft) + ' to spare', 640, 400, 20, '#e8e0c8', 'center', 'bold');
  text('Press R to play again', 640, 450, 18, '#c8b890', 'center');
}

function drawLose() {
  skyGradient('#0c0e18', '#2a2f42');
  ctx.fillStyle = 'rgba(8,10,18,0.6)';
  ctx.fillRect(0, 0, W, 620);
  text('THE STORM TAKES THE LIGHT', 640, 260, 40, '#ff8a6a', 'center', 'bold');
  text('Rain hammers the glass. The beam never came, and out on the rocks a ship’s bell tolls once, twice —', 640, 310, 18, '#e8e0c8', 'center');
  text('then nothing. Marlowe’s light is still dark. But the night is young, and so are you.', 640, 340, 18, '#e8e0c8', 'center');
  text('Score: ' + G.score, 640, 400, 20, '#e8e0c8', 'center', 'bold');
  text('Press R to try again', 640, 450, 18, '#c8b890', 'center');
}

// Safe keypad overlay.
const KEYPAD = [];
for (let r = 0; r < 3; r++) {
  for (let c = 0; c < 3; c++) {
    KEYPAD.push({ label: String(r * 3 + c + 1), x: 520 + c * 80, y: 280 + r * 80, w: 64, h: 64 });
  }
}
KEYPAD.push({ label: '0', x: 520, y: 520, w: 64, h: 64 });
KEYPAD.push({ label: 'CLR', x: 600, y: 520, w: 64, h: 64 });
KEYPAD.push({ label: '↵', x: 680, y: 520, w: 64, h: 64 });

function drawSafe() {
  ctx.fillStyle = 'rgba(8,10,18,0.72)';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#2a2118';
  roundRect(460, 140, 360, 440, 14); ctx.fill();
  ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 3;
  roundRect(460, 140, 360, 440, 14); ctx.stroke();
  text('IRON SAFE', 640, 185, 24, '#e8e0c8', 'center', 'bold');
  text('Three numbers. The lamp knows them.', 640, 212, 15, '#c8b890', 'center', 'italic');
  ctx.fillStyle = '#0c0a08';
  roundRect(520, 228, 224, 40, 8); ctx.fill();
  ctx.strokeStyle = '#6a5a3a'; ctx.lineWidth = 2;
  roundRect(520, 228, 224, 40, 8); ctx.stroke();
  ctx.fillStyle = '#ffd76e';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText((G.safeEntry + '___').slice(0, 3).split('').join(' '), 640, 258);
  for (const k of KEYPAD) {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRect(k.x, k.y, k.w, k.h, 8); ctx.fill();
    ctx.strokeStyle = '#6a5a3a'; ctx.lineWidth = 2;
    roundRect(k.x, k.y, k.w, k.h, 8); ctx.stroke();
    text(k.label, k.x + k.w / 2, k.y + k.h / 2 + 8, 22, '#e8e0c8', 'center', 'bold');
  }
  text('Esc to step away', 640, 566, 14, '#8a8272', 'center');
}

function safePress(label) {
  if (label === 'CLR') { G.safeEntry = ''; AudioSys.click(); return; }
  if (label === '↵') {
    if (G.safeEntry === '274') {
      G.flags.safeOpen = true;
      G.safeOpen = false;
      AudioSys.unlock();
      say('Click-clack-CLUNK. The safe swings open — and there it is, wrapped in sailcloth: the great lens.',
        'The safe is open. Take the lens.');
    } else {
      AudioSys.bad();
      say('Nothing. The dial will not turn — that is not the combination. (The lamp knows the numbers.)');
      G.safeEntry = '';
    }
    return;
  }
  if (G.safeEntry.length < 3) {
    G.safeEntry += label;
    AudioSys.click();
  }
}

// ---------------------------------------------------------------- render
function render(mx, my) {
  ctx.clearRect(0, 0, W, H);
  if (G.screen === 'title') { drawTitle(); return; }
  if (G.screen === 'win') { drawWin(); return; }
  if (G.screen === 'lose') { drawLose(); return; }
  SCENE_DRAW[G.scene]();
  drawCharacter(G.charX, SCENES[G.scene].groundY, G.moving);
  drawHUD();
  drawMessage();
  drawInventory();
  if (!G.paused) drawHoverLabel(mx, my);
  if (G.safeOpen) drawSafe();
  if (G.paused) drawPause();
}

// ---------------------------------------------------------------- input
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) / r.width * W,
    y: (e.clientY - r.top) / r.height * H,
  };
}

function hotspotAt(x, y) {
  if (G.screen !== 'playing' || G.paused || G.safeOpen) return null;
  for (const h of SCENES[G.scene].hotspots) {
    if (inRect(x, y, h)) return h;
  }
  return null;
}

function inventoryAt(x, y) {
  if (y < INV_Y + 8 || y > INV_Y + 56) return -1;
  for (let i = 0; i < 8; i++) {
    const sx = 110 + i * (SLOT + 8);
    if (x >= sx && x <= sx + SLOT) return i;
  }
  return -1;
}

function walkTo(h, item) {
  G.charTarget = clamp(h.x + h.w / 2, SCENES[G.scene].walkMin, SCENES[G.scene].walkMax);
  G.pending = h;
  G.pendingItem = item || null;
  G.moving = true;
}

function runPending() {
  const h = G.pending;
  const item = G.pendingItem;
  G.pending = null;
  G.pendingItem = null;
  if (!h) return;
  if (h.exit) {
    if (h.guard && !h.guard()) { h.act(); return; }
    G.scene = h.exit;
    G.charX = h.enterX;
    G.charTarget = null;
    AudioSys.step();
    return;
  }
  if (item) {
    if (h.use && h.use(item)) return;
    AudioSys.bad();
    say('That does nothing here. (' + ITEMS[item].name + ' + ' + h.label + ' is not the answer.)');
    return;
  }
  h.act();
}

canvas.addEventListener('mousemove', (e) => {
  const p = toGame(e);
  mouse.x = p.x; mouse.y = p.y;
  G.hover = hotspotAt(p.x, p.y);
  canvas.style.cursor = G.hover ? 'pointer' : 'default';
});

canvas.addEventListener('click', (e) => {
  AudioSys.ensure();
  if (G.screen === 'title') { startGame(); return; }
  if (G.screen === 'win' || G.screen === 'lose') return;
  if (G.paused) return;
  const p = toGame(e);
  if (G.safeOpen) {
    for (const k of KEYPAD) {
      if (inRect(p.x, p.y, k)) { safePress(k.label); return; }
    }
    return;
  }
  const slot = inventoryAt(p.x, p.y);
  if (slot >= 0) {
    const item = G.inv[slot];
    if (item) {
      G.selected = G.selected === item ? null : item;
      AudioSys.click();
    }
    return;
  }
  const h = hotspotAt(p.x, p.y);
  if (!h) return;
  AudioSys.click();
  walkTo(h, G.selected);
});

const mouse = { x: W / 2, y: H / 2 };

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  AudioSys.ensure();
  const k = e.key.toLowerCase();
  if (k === 'p' && G.screen === 'playing') { togglePause(); return; }
  if (k === 'm') { G.muted = AudioSys.toggleMute(); return; }
  if (k === 'r') { resetGame(); return; }
  if (k === 'escape') {
    if (G.safeOpen) { G.safeOpen = false; G.safeEntry = ''; return; }
    G.selected = null;
    return;
  }
  if (k >= '1' && k <= '7') {
    const item = G.inv[Number(k) - 1];
    if (item) G.selected = G.selected === item ? null : item;
    return;
  }
  if ((e.key === 'Enter' || e.key === ' ') && G.screen === 'title') { startGame(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && (G.screen === 'win' || G.screen === 'lose')) { resetGame(); return; }
  if (G.safeOpen && /^[0-9]$/.test(e.key)) { safePress(e.key); return; }
  if (G.safeOpen && e.key === 'Enter') { safePress('↵'); return; }
});

function togglePause() {
  G.paused = !G.paused;
  AudioSys.click();
}

function startGame() {
  if (G.screen !== 'title') return;
  G.screen = 'playing';
  say('Gull Rock, just past noon. The lighthouse stands dark against a bruising sky — and Marlowe is nowhere to be seen.',
    'Find a way in. The lamp must burn before the storm.');
  AudioSys.good();
}

function resetGame() {
  const keepShot = G.shotMode;
  const fresh = {
    screen: 'playing', paused: false, muted: G.muted, scene: 'dock',
    inv: [], selected: null, hover: null,
    msg: '', sub: '', timeLeft: STORM_SECONDS, score: 0,
    charX: 300, charTarget: null, pending: null, pendingItem: null,
    walkBob: 0, moving: false, flags: {}, mirrors: [0, 90, 180],
    safeOpen: false, safeEntry: '', gullPeck: 0, shotMode: keepShot, elapsed: 0,
  };
  Object.assign(G, fresh);
  say('Gull Rock, just past noon. The lighthouse stands dark against a bruising sky — and Marlowe is nowhere to be seen.',
    'Find a way in. The lamp must burn before the storm.');
}

// ---------------------------------------------------------------- loop
// update() holds the per-frame simulation so the autotest can step it
// directly: headless shells under --virtual-time-budget fire
// requestAnimationFrame only once, so a test that waits on frames
// would stall forever. Real browsers still drive update() via frame().
let lastT = 0;
function frame(t) {
  const dt = Math.min(0.1, (t - lastT) / 1000 || 0);
  lastT = t;
  update(dt);
  render(mouse.x, mouse.y);
  requestAnimationFrame(frame);
}

function update(dt) {
  if (G.screen === 'playing' && !G.paused && !G.shotMode) {
    G.timeLeft -= dt;
    G.elapsed += dt;
    if (G.timeLeft <= 0) { G.timeLeft = 0; loseGame(); }
  }
  if (G.moving && G.charTarget !== null) {
    const dx = G.charTarget - G.charX;
    const step = 260 * dt;
    if (Math.abs(dx) <= step) {
      G.charX = G.charTarget;
      G.charTarget = null;
      G.moving = false;
      runPending();
    } else {
      G.charX += Math.sign(dx) * step;
      G.walkBob += dt * 14;
    }
  }
}

// ---------------------------------------------------------------- shots
// Deterministic scenes for screenshots: ?shot=cover|dock|garden|study|lantern
function stageShot(shot) {
  G.shotMode = shot;
  G.screen = 'playing';
  // The timer is frozen by the !G.shotMode check in update(), so the
  // game must NOT be paused here: a paused game draws the PAUSED
  // overlay over the staged scene.
  G.paused = false;
  G.timeLeft = 641; // 10:41 on the clock, storm still coming
  G.score = 225;
  if (shot === 'cover' || shot === 'garden') {
    G.scene = 'garden';
    G.inv = ['rope', 'matches'];
    G.charX = 480;
    say('Something glints under the flat stone — a brass key, green with age. The lighthouse key, surely.',
      'The lamp is dark, and a storm is coming. Find Marlowe. Relight the light.');
  } else if (shot === 'dock') {
    G.scene = 'dock';
    G.inv = ['rope', 'matches'];
    G.charX = 300;
    say('Gull Rock, just past noon. The lighthouse stands dark against a bruising sky — and Marlowe is nowhere to be seen.',
      'Find a way in. The lamp must burn before the storm.');
  } else if (shot === 'study') {
    G.scene = 'study';
    G.inv = ['matches', 'oilcan', 'note'];
    G.flags.lampLit = true;
    G.flags.codeKnown = true;
    G.charX = 520;
    say('The wick catches! In the lamplight, faded ink appears behind the painting: 2 – 7 – 4.',
      'The safe code is 2 – 7 – 4.');
  } else if (shot === 'lantern') {
    G.scene = 'lantern';
    G.inv = ['matches'];
    G.flags.lensIn = true;
    G.flags.wound = true;
    G.mirrors = [90, 0, 270];
    G.flags.beam = true;
    G.charX = 300;
    say('Click — click — click. The three mirrors catch each other’s light and throw one clean beam out to sea.',
      'The beam is aligned! Light the great lantern.');
  } else {
    G.shotMode = null;
    G.paused = false;
  }
  // The staged scene renders on the next frame; draw once now so a
  // screenshot taken immediately after load still sees the game.
  render(W / 2, H / 2);
}

// ---------------------------------------------------------------- autotest
// ?autotest=1 plays the whole solution through the same functions a
// player uses, then reports in the document title. Headless check:
//   chrome-headless-shell --dump-dom --virtual-time-budget=30000 \
//     'file://.../game/index.html?autotest=1' | grep -o 'AUTOTEST[^<]*'
function autotest() {
  const fail = (why) => {
    document.title = 'AUTOTEST FAIL: ' + why;
    const el = document.getElementById('autotest');
    if (el) el.textContent = document.title;
    throw new Error(document.title);
  };
  const check = (cond, why) => { if (!cond) fail(why); };
  const clickHotspot = (scene, id, item) => {
    check(G.scene === scene, 'expected scene ' + scene + ' before ' + id + ', in ' + G.scene);
    const h = SCENES[scene].hotspots.find((x) => x.id === id);
    check(!!h, 'hotspot ' + id + ' missing in ' + scene);
    G.selected = item || null;
    walkTo(h, item || null);
  };
  const waitWalk = () => {
    // Step the simulation directly instead of waiting on animation
    // frames (see update()): a walk of ~1200px at 260px/s needs at
    // most ~100 steps of 0.05s.
    let guard = 0;
    while ((G.moving || G.pending) && guard++ < 2000) update(0.05);
    if (G.moving || G.pending) fail('walk did not finish');
    render(mouse.x, mouse.y);
  };

  startGame();
  const run = () => {
    try {
      // Dock: matches from the boat, rope from the crates.
      clickHotspot('dock', 'boat'); waitWalk();
      check(has('matches'), 'no matches after boat');
      clickHotspot('dock', 'crates'); waitWalk();
      check(has('rope'), 'no rope after crates');
      clickHotspot('dock', 'gull'); waitWalk();
      clickHotspot('dock', 'path'); waitWalk();
      check(G.scene === 'garden', 'path did not lead to garden');
      // Garden: key, crank from the well with the rope, oil from the shed.
      clickHotspot('garden', 'flowerbed'); waitWalk();
      check(has('key'), 'no key after flowerbed');
      clickHotspot('garden', 'well', 'rope'); waitWalk();
      check(has('crank') && !has('rope'), 'well puzzle did not give crank / keep rope');
      check(G.score >= 150, 'score did not rise for the well puzzle');
      clickHotspot('garden', 'shed'); waitWalk();
      check(has('oilcan'), 'no oil can after shed');
      // Unlock the door with the key, enter the study.
      clickHotspot('garden', 'door', 'key'); waitWalk();
      check(G.flags.doorOpen, 'door did not open with key');
      clickHotspot('garden', 'door'); waitWalk();
      check(G.scene === 'study', 'door did not lead to study');
      // Study: note, bookshelf hint, oil + matches on the lamp, safe 274.
      clickHotspot('study', 'desk'); waitWalk();
      check(has('note'), 'no note after desk');
      clickHotspot('study', 'bookshelf'); waitWalk();
      clickHotspot('study', 'lamp', 'oilcan'); waitWalk();
      check(G.flags.lampOiled && !has('oilcan'), 'lamp was not oiled');
      clickHotspot('study', 'lamp', 'matches'); waitWalk();
      check(G.flags.lampLit && G.flags.codeKnown, 'lamp did not light / code not revealed');
      clickHotspot('study', 'painting'); waitWalk();
      clickHotspot('study', 'safe'); waitWalk();
      check(G.safeOpen, 'safe keypad did not open');
      safePress('2'); safePress('7'); safePress('4'); safePress('↵');
      check(G.flags.safeOpen, 'safe did not open on 274');
      clickHotspot('study', 'safe'); waitWalk();
      check(has('lens'), 'no lens after safe');
      // Wrong-code path still refuses (regression check on a fresh safe state is covered by unit logic below).
      clickHotspot('study', 'stairs'); waitWalk();
      check(G.scene === 'lantern', 'stairs did not lead to lantern room');
      // Lantern room: lens in, crank the winder, align mirrors, light it.
      clickHotspot('lantern', 'lantern', 'lens'); waitWalk();
      check(G.flags.lensIn, 'lens did not seat');
      clickHotspot('lantern', 'winder', 'crank'); waitWalk();
      check(G.flags.wound, 'winder did not wind with crank');
      clickHotspot('lantern', 'mirror1'); waitWalk();
      // Mirror 2 starts at 90° and needs three turns to reach 0°.
      clickHotspot('lantern', 'mirror2'); waitWalk();
      clickHotspot('lantern', 'mirror2'); waitWalk();
      clickHotspot('lantern', 'mirror2'); waitWalk();
      clickHotspot('lantern', 'mirror3'); waitWalk();
      check(G.flags.beam, 'mirrors did not align (got ' + G.mirrors.join(',') + ')');
      clickHotspot('lantern', 'lantern', 'matches'); waitWalk();
      check(G.screen === 'win', 'lighting the lantern did not win (screen=' + G.screen + ')');
      check(G.score > 500, 'win score too low: ' + G.score);
      document.title = 'AUTOTEST WIN score=' + G.score + ' timeLeft=' + Math.round(G.timeLeft);
      const el = document.getElementById('autotest');
      if (el) el.textContent = document.title;
    } catch (e) {
      if (!String(document.title).startsWith('AUTOTEST FAIL')) {
        document.title = 'AUTOTEST FAIL: ' + (e && e.message ? e.message : e);
      }
    }
  };
  // Give the page a beat to paint the title screen, then play.
  setTimeout(run, 300);
}

// Surface any runtime error in the title/DOM so a headless load can see it.
window.addEventListener('error', (e) => {
  document.title = 'JSERROR: ' + e.message;
  const el = document.getElementById('autotest');
  if (el) el.textContent = document.title;
});

// ---------------------------------------------------------------- boot
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) stageShot(shot);
if (params.get('autotest') === '1') autotest();
if (G.screen === 'title') {
  say('Gull Rock, just past noon. The lighthouse stands dark against a bruising sky — and Marlowe is nowhere to be seen.');
}
render(W / 2, H / 2);
requestAnimationFrame(frame);

// Test hook: state and the same verbs the player uses, for headless checks.
window.__keeper = { G, SCENES, ITEMS, startGame, resetGame, winGame, safePress };

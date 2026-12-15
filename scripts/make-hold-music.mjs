// Generates web/hold.wav — the hold music for the simulated Northstar Internet
// hotline. Pure Node, no ffmpeg: 16 kHz mono 16-bit PCM, ~16 seconds, a soft
// music-box arpeggio (C – Am – F – G) that loops cleanly.
import fs from 'node:fs';
import path from 'node:path';

const RATE = 16000;
const CHORD_LEN = 2.0; // seconds per chord
const CHORDS = [
  [261.63, 329.63, 392.0, 523.25], // C
  [220.0, 261.63, 329.63, 440.0], // Am
  [174.61, 220.0, 261.63, 349.23], // F
  [196.0, 246.94, 293.66, 392.0], // G
];
const NOTE_LEN = 0.25; // eighth notes
const pattern = [0, 1, 2, 3, 2, 1, 2, 3]; // arpeggio up and back

const total = CHORDS.length * CHORD_LEN;
const samples = new Float32Array(Math.round(total * RATE));

function addNote(startSec, freq, durSec, amp) {
  const start = Math.round(startSec * RATE);
  const len = Math.round(durSec * RATE);
  for (let i = 0; i < len; i++) {
    const idx = start + i;
    if (idx >= samples.length) break;
    const t = i / RATE;
    const attack = Math.min(1, t / 0.012);
    const decay = Math.exp(-t * 3.2);
    const vibrato = 1 + 0.0025 * Math.sin(2 * Math.PI * 5 * t);
    const ph = 2 * Math.PI * freq * vibrato * t;
    const wave = Math.sin(ph) + 0.28 * Math.sin(2 * ph) + 0.08 * Math.sin(3 * ph);
    samples[idx] += amp * attack * decay * wave;
  }
}

CHORDS.forEach((chord, c) => {
  pattern.forEach((note, n) => {
    addNote(c * CHORD_LEN + n * NOTE_LEN, chord[note], NOTE_LEN * 2.2, 0.16);
  });
  // Soft pad under the arpeggio
  chord.forEach((f) => addNote(c * CHORD_LEN, f / 2, CHORD_LEN, 0.05));
});

// Gentle fade at the edges so the loop doesn't click.
const fade = Math.round(0.03 * RATE);
for (let i = 0; i < fade; i++) {
  const g = i / fade;
  samples[i] *= g;
  samples[samples.length - 1 - i] *= g;
}

const data = Buffer.alloc(samples.length * 2);
for (let i = 0; i < samples.length; i++) {
  const v = Math.max(-1, Math.min(1, samples[i]));
  data.writeInt16LE(Math.round(v * 32767), i * 2);
}

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + data.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(data.length, 40);

const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'web', 'hold.wav');
fs.writeFileSync(out, Buffer.concat([header, data]));
console.log(`Wrote ${out} (${(Buffer.concat([header, data]).length / 1024).toFixed(0)} KB, ${total.toFixed(1)} s)`);

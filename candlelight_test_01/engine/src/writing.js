/** Hand-written surfaces, drawn into small canvases (makeWritingTexture in wing2Builder.js). Texture, not text to be read: the cards say what they say. */
const HAND = '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';

function wobble(g, x0, x1, y, seed) {
  g.beginPath();
  g.moveTo(x0, y);
  for (let x = x0; x <= x1; x += 6) g.lineTo(x, y + Math.sin(x * 0.07 + seed) * 1.6);
  g.stroke();
}

export function drawRequisition(g, w) {
  g.strokeStyle = 'rgba(214,208,196,0.10)';
  for (let k = 0; k < 40; k++) { g.lineWidth = 10 + (k % 5) * 6; wobble(g, 0, w, (k * 97) % 532, k); } // old chalk, wiped with a sleeve
  g.fillStyle = 'rgba(222,216,204,0.86)';
  g.font = `italic 34px ${HAND}`;
  g.fillText('For the mason', 40, 62);
  g.font = `italic 25px ${HAND}`;
  ['3 sacks fine plaster', '2 lb brass pin wire', 'lamp oil'].forEach((line, i) => g.fillText(line, 54, 112 + i * 40));
  g.strokeStyle = 'rgba(226,220,208,0.9)';
  g.lineWidth = 4;
  for (let i = 0; i < 3; i++) wobble(g, 36, 300, 104 + i * 40, i);
  g.font = `italic 23px ${HAND}`;
  ['Paid off. He will not stay', 'a night more. Left his', 'tools, left the hare on', 'the shelf. The key he', 'would not give up; he', 'says it is where the', 'hare was.'].forEach((line, i) => {
    g.save(); g.translate(40, 262 + i * 36); g.rotate(-0.012); g.fillText(line, 0, 0); g.restore();
  });
}

export function drawLedgerPage(g, w, h) {
  g.strokeStyle = 'rgba(120,72,48,0.35)';
  g.lineWidth = 1.5;
  for (let y = 64; y < h - 20; y += 26) { g.beginPath(); g.moveTo(16, y); g.lineTo(w - 16, y); g.stroke(); }
  g.beginPath(); g.moveTo(78, 24); g.lineTo(78, h - 16); g.moveTo(w - 70, 24); g.lineTo(w - 70, h - 16); g.stroke();
  g.fillStyle = 'rgba(38,24,16,0.85)';
  g.font = `italic 19px ${HAND}`;
  const rows = ['lamp oil', 'coals, 2 cwt', 'wax, black', 'salt', 'bell rope', 'candles, 6 doz', 'to the mason', 'linen', 'bread', 'wax, black', 'nails', 'coals', 'nothing', 'nothing'];
  rows.forEach((r, i) => { const y = 84 + i * 26; if (y > h - 24) return; g.fillText(`${(i * 3) % 28 + 1}`, 34, y); g.fillText(r, 90, y); if (i < 12) g.fillText(`${(i * 7) % 11 + 1}.${(i * 5) % 12}`, w - 60, y); });
}

/** A page of handwriting: `lines` in order, `lead` px apart, each a little off true. */
function page(g, w, lines, { size = 21, lead = 29, x = 30, y = 48, ink = 'rgba(38,24,16,0.88)' } = {}) {
  g.fillStyle = ink;
  g.font = `italic ${size}px ${HAND}`;
  lines.forEach((line, i) => { g.save(); g.translate(x, y + i * lead); g.rotate(Math.sin(i * 2.3) * 0.006 - 0.004); g.fillText(line, 0, 0, w - x - 16); g.restore(); });
}
export const drawLogA = (g, w) => page(g, w, ['Gave the great wheel back', 'its weight. It ran for', 'eleven turns and stopped', 'where it always stops.', '', 'He asks me every night', 'if it is mended. I say', 'it is resting.', '', 'Took the scape wheel out', 'and hid it in the weight,', 'so he will leave it be.']);
export const drawLogB = (g, w) => page(g, w, ['The three in the glass', 'house keep an order of', 'their own. The stair', 'under the water has it:', 'the lowest step speaks', 'first, then the middle,', 'and the highest last,', 'the way a man climbs out.', '', 'They only show their', 'names to the cold light.']);
export const drawConfessionA = (g, w) => page(g, w, ['She died at midnight. I had', 'every clock in the house', 'stopped at thirteen minutes', 'before, so that it should', 'not come round again.', '', 'It has not. Nor has the', 'morning. The candles do', 'not burn down. The servants', 'do not lie down either.'], { size: 19 });
export const drawConfessionB = (g, w) => page(g, w, ['I have closed the key in', 'the heart of the wheel', 'where I cannot be brave', 'enough to reach it.', '', 'Return the honest time to', 'it, and the pin lets go.', 'It will be midnight then.', 'Let it. I am sorry for', 'what it cost you to come.'], { size: 19 });

/** A clock's face: twelve numerals and a minute track, no hands. */
export function drawDial(g, w, h) {
  const c = w / 2;
  const wash = g.createRadialGradient(c, c, 0, c, c, c);
  wash.addColorStop(0, 'rgba(255,248,226,0.25)'); wash.addColorStop(0.75, 'rgba(120,92,50,0.05)'); wash.addColorStop(1, 'rgba(60,38,16,0.55)');
  g.fillStyle = wash; g.fillRect(0, 0, w, h);
  g.fillStyle = g.strokeStyle = 'rgba(24,16,10,0.92)';
  for (let i = 0; i < 60; i++) {
    g.save(); g.translate(c, c); g.rotate((i * Math.PI) / 30); g.fillRect(-(i % 5 ? 1 : 2.4), -c * 0.93, i % 5 ? 2 : 4.8, c * (i % 5 ? 0.05 : 0.08)); g.restore();
  }
  g.lineWidth = 2; for (const r of [0.94, 0.86, 0.50]) { g.beginPath(); g.arc(c, c, c * r, 0, Math.PI * 2); g.stroke(); }
  g.font = `700 ${Math.round(w * 0.105)}px ${HAND}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => { g.save(); g.translate(c, c); g.rotate((i * Math.PI) / 6); g.fillText(n, 0, -c * 0.70); g.restore(); });
}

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

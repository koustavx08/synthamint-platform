// Run with Node and Chrome after editing public/favicon.svg.
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  const svg = await readFile('public/favicon.svg', 'base64');
  const frames = [];
  for (const size of [16, 32, 48, 180, 192, 512]) {
    const data = await page.evaluate(async ({ size, svg }) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#061431';
      const inset = size <= 48 ? 0 : Math.ceil(size * 0.1);
      ctx.roundRect(0, 0, size, size, inset ? 0 : size / 5);
      ctx.fill();
      const img = new Image();
      img.src = 'data:image/svg+xml;base64,' + svg;
      await img.decode();
      ctx.drawImage(img, inset, inset, size - 2 * inset, size - 2 * inset);
      return canvas.toDataURL().split(',')[1];
    }, { size, svg });
    const png = Buffer.from(data, 'base64');
    if (size <= 48) frames.push({ size, png });
    else await writeFile(size === 180 ? 'public/apple-touch-icon.png' : 'public/icon-' + size + '.png', png);
  }

  // ICO directory followed by one PNG per resolution.
  const directory = Buffer.alloc(6 + 16 * frames.length);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(frames.length, 4);
  let offset = directory.length;
  frames.forEach(({ size, png }, i) => {
    const entry = 6 + i * 16;
    directory[entry] = directory[entry + 1] = size;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  await writeFile('public/favicon.ico', Buffer.concat([directory, ...frames.map(frame => frame.png)]));
} finally {
  await browser.close();
}

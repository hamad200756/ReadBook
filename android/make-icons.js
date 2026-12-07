// يولّد أيقونات التطبيق PNG من icon.svg
const { chromium } = require('playwright');
const fs = require('fs');
const svg = fs.readFileSync(__dirname + '/../icon.svg', 'utf8');
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  for (const [d, s] of Object.entries(sizes)) {
    await p.setViewportSize({ width: s, height: s });
    await p.setContent(`<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${s}" height="${s}" style="display:block"></body></html>`);
    await p.waitForTimeout(300);
    fs.mkdirSync(`${__dirname}/res/mipmap-${d}`, { recursive: true });
    await p.screenshot({ path: `${__dirname}/res/mipmap-${d}/ic_launcher.png`, omitBackground: true });
  }
  await b.close();
})();

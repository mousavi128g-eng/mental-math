// Runs in GitHub Actions (every few hours) and writes dist/rates.json for the app.
//  - £/$/€: mid-market rates (the same kind Google shows), from open.er-api.com, with Frankfurter (ECB) as a fallback
//  - £ → Toman: the latest "base rate" posted on the PoundBazar Telegram channel (t.me/PoundBazar)
import { writeFileSync, existsSync, mkdirSync } from 'node:fs';

const out = { updatedAt: new Date().toISOString() };
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15' };

async function fx() {
  try {
    const j = await (await fetch('https://open.er-api.com/v6/latest/GBP')).json();
    if (j.result === 'success' && j.rates?.USD > 0 && j.rates?.EUR > 0) {
      return { gbpUsd: j.rates.USD, gbpEur: j.rates.EUR, fxAt: new Date(j.time_last_update_unix * 1000).toISOString(), fxSource: 'Mid-market (open.er-api.com)' };
    }
  } catch (e) { console.warn('open.er-api failed', e.message); }
  try {
    const j = await (await fetch('https://api.frankfurter.dev/v1/latest?base=GBP&symbols=USD,EUR')).json();
    if (j.rates?.USD > 0) return { gbpUsd: j.rates.USD, gbpEur: j.rates.EUR, fxAt: `${j.date}T16:00:00Z`, fxSource: 'European Central Bank (Frankfurter)' };
  } catch (e) { console.warn('frankfurter failed', e.message); }
  return {};
}

/** Pull the newest "نرخ پایه N تومان" (base rate N Toman) from the channel's public web preview */
export function parsePoundBazar(html) {
  const text = html
    .replace(/&nbsp;|&#160;|\u00a0|\u200c/g, ' ')
    .replace(/<(?!\/?time\b)[^>]*>/g, ' ')
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const re = /نرخ\s*پایه\s*([0-9][0-9,،٬.]*)\s*تومان/g;
  let m, last = null;
  while ((m = re.exec(text))) last = { value: Number(m[1].replace(/[,،٬.]/g, '')), index: m.index };
  if (!last || !(last.value > 50000 && last.value < 5000000)) return null;
  // the <time datetime="..."> that follows this post's text
  const after = text.slice(last.index);
  const t = after.match(/<time[^>]*datetime="([^"]+)"/);
  return { gbpToman: last.value, tomanAt: t ? new Date(t[1]).toISOString() : null };
}

async function toman() {
  try {
    const html = await (await fetch('https://t.me/s/PoundBazar', { headers: UA })).text();
    const p = parsePoundBazar(html);
    if (p) return { ...p, tomanSource: 'PoundBazar (Telegram)' };
    console.warn('PoundBazar: no base rate found');
  } catch (e) { console.warn('PoundBazar failed', e.message); }
  return {};
}

if (process.argv[1] && process.argv[1].endsWith('fetch-rates.mjs')) {
  Object.assign(out, await fx(), await toman());
  if (!existsSync('dist')) mkdirSync('dist');
  writeFileSync('dist/rates.json', JSON.stringify(out, null, 2));
  console.log(out);
}

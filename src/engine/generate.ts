import type { Question, Rates, SkillId } from '../types';

/*
 * Question bank modelled on Adrian's practice chat (Sep–Nov 2026, sessions 1–22).
 * Wording, rates and methods match the chat: "17 × 14 = ?", "Convert £40 to USD (£1 ≈ $1.27)",
 * "$ → £: multiply by 0.79", "£1 ≈ 300,000 Toman", "A figure goes from 80 to 72. What's the percent decrease?"
 */

export type Rng = () => number;

export interface GenOptions {
  rates: Rates;
  friendly: boolean;
  tomanUnit: 'million' | 'thousand' | 'full';
  roundRates: boolean;
}

type QBody = Omit<Question, 'skill' | 'level'>;
type Gen = (rng: Rng, o: GenOptions) => QBody;

const int = (rng: Rng, lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = <T,>(rng: Rng, xs: T[]): T => xs[Math.floor(rng() * xs.length)];
const step = (rng: Rng, lo: number, hi: number, by: number) => by * int(rng, Math.ceil(lo / by), Math.floor(hi / by));
export const r2 = (n: number) => Math.round(n * 100) / 100;

export const fmt = (n: number, dp = 2) => n.toLocaleString('en-GB', { maximumFractionDigits: dp });

/** "12m", "750k", "1.5bn" style for big figures */
export const short = (n: number) => {
  if (n >= 1e9) return fmt(n / 1e9) + 'bn';
  if (n >= 1e6) return fmt(n / 1e6) + 'm';
  if (n >= 1e4) return fmt(n / 1e3) + 'k';
  return fmt(n);
};
export const words = (n: number) => (n >= 1e6 ? `${fmt(n / 1e6)} million` : fmt(n));

/** $ → £ factor the chat uses ("multiply by 0.79") */
export const usdToGbp = (r: Rates, round: boolean) => (round ? r2(1 / r.gbpUsd) : 1 / r.gbpUsd);

export function derivedRates(r: Rates, round: boolean) {
  const eurUsd = r.eurGbp * r.gbpUsd;
  return { eurUsd: round ? r2(eurUsd) : eurUsd, usdGbp: usdToGbp(r, round) };
}

/* ---------- shared wording ---------- */
const gbpUsdCtx = (o: GenOptions) => `£1 ≈ $${fmt(o.rates.gbpUsd, 4)}`;
const usdGbpCtx = (o: GenOptions) => `Multiply by ${fmt(usdToGbp(o.rates, o.roundRates), 4)} ($1 ≈ £${fmt(usdToGbp(o.rates, o.roundRates), 4)})`;
const eurGbpCtx = (o: GenOptions) => `€1 ≈ £${fmt(o.rates.eurGbp, 4)}`;
const tomanCtx = (o: GenOptions) => `£1 ≈ ${fmt(o.rates.gbpToman)} Toman`;

/** Toman answers: millions by default ("19.5 MT"), as in the chat */
function tomanOut(t: number, unit: GenOptions['tomanUnit']) {
  if (unit === 'million') return { answer: r2(t / 1e6), unit: 'million T', said: `${fmt(t / 1e6)} million` };
  if (unit === 'thousand') return { answer: Math.round(t / 1000), unit: 'thousand T', said: `${fmt(Math.round(t / 1000))} thousand` };
  return { answer: Math.round(t), unit: 'T', said: fmt(Math.round(t)) };
}

/* ---------- multiplication ---------- */
/** The chat's quick methods: "17 × 14 = 170 + 68", or "24 × 19 = 24 × 20 − 24" */
function mulHint(a: number, b: number) {
  const [big, small] = a >= b ? [a, b] : [b, a];
  if (small % 10 === 9) { const up = small + 1; return `Round up and take one off: ${big} × ${up} = ${fmt(big * up)}, minus ${big} = ${fmt(big * small)}.`; }
  if (big % 10 === 9 && small > 10) { const up = big + 1; return `Round up and take one off: ${up} × ${small} = ${fmt(up * small)}, minus ${small} = ${fmt(big * small)}.`; }
  if (small === 25) return `×25 is ×100 ÷ 4: ${big} × 100 = ${fmt(big * 100)}, ÷ 4 = ${fmt(big * 25)}.`;
  if (small === 11) { const t = Math.floor(big / 10), u = big % 10, d = t + u;
    return `×11 trick: ${t} and ${u}, put ${t} + ${u} = ${d} in the middle${d > 9 ? ' (carry the 1)' : ''}: ${fmt(big * 11)}.`; }
  if (small < 10) { const bt = big - (big % 10), bu = big % 10;
    return bu ? `Split it: ${fmt(bt)} × ${small} = ${fmt(bt * small)}, plus ${bu} × ${small} = ${bu * small}: ${fmt(big * small)}.` : `${fmt(big)} × ${small} = ${fmt(big * small)}.`; }
  const t = Math.floor(small / 10) * 10, u = small - t;
  if (t === 0 || u === 0) return `${big} × ${small} = ${fmt(big * small)}.`;
  return `Split it: ${big} × ${t} = ${fmt(big * t)}, plus ${big} × ${u} = ${fmt(big * u)}. Say it as "${fmt(big * t)} and ${fmt(big * u)}": ${fmt(big * small)}.`;
}
const mulQ = (a: number, b: number, kind: string): QBody => ({ kind, title: 'Multiply', prompt: `${a} × ${b}`, answer: a * b, hint: mulHint(a, b) });

const mul250 = (n: number): QBody => ({ kind: 'mul-big', title: 'Multiply', prompt: `250 × ${n}`, answer: 250 * n,
  hint: `250 is 1,000 ÷ 4: ${n} × 1,000 = ${fmt(n * 1000)}, ÷ 4 = ${fmt(250 * n)}.` });
const MUL: Gen[] = [
  rng => mulQ(int(rng, 13, 19), 12, 'mul-x12'),
  rng => { const a = int(rng, 13, 19); let b = int(rng, 13, 17); if (b === a) b = a === 13 ? 14 : 13; return mulQ(a, b, 'mul-teens'); },
  rng => rng() < 0.5 ? MUL[1](rng, {} as GenOptions) : mulQ(int(rng, 21, 22), int(rng, 13, 16), 'mul-low20s'),
  rng => rng() < 0.3 ? MUL[2](rng, {} as GenOptions) : mulQ(int(rng, 23, 25), int(rng, 12, 17), 'mul-23-25'),
  rng => rng() < 0.3 ? MUL[3](rng, {} as GenOptions) : mulQ(int(rng, 26, 29), int(rng, 12, 18), 'mul-26-29'),
  rng => { const r = rng();
    if (r < 0.35) return mulQ(int(rng, 12, 49), 11, 'mul-x11');
    if (r < 0.7) return mulQ(int(rng, 12, 39), 25, 'mul-x25');
    return mulQ(int(rng, 21, 29), int(rng, 12, 19), 'mul-20s'); },
  rng => { let a = int(rng, 21, 29), b = int(rng, 21, 29); if (a === b) b = a === 21 ? 22 : 21; return mulQ(a, b, 'mul-20x20'); },
  rng => mulQ(int(rng, 31, 39), int(rng, 12, 19), 'mul-30-teens'),
  rng => mulQ(int(rng, 31, 39), int(rng, 21, 29), 'mul-30s'),
  rng => (rng() < 0.5 ? mul250(int(rng, 12, 28)) : mulQ(int(rng, 120, 480), int(rng, 3, 9), 'mul-3x1')),
];

/* ---------- percent of ---------- */
function pctHint(p: number, x: number) {
  const ten = x / 10, ans = (x * p) / 100;
  if (p === 10) return `10% means divide by 10: ${fmt(ans)}.`;
  if (p === 50) return `50% is half: ${fmt(ans)}.`;
  if (p === 25) return `25% is a quarter, so divide by 4: ${fmt(x)} ÷ 4 = ${fmt(ans)}.`;
  if (p === 20) return `10% is ${fmt(ten)}, double it: ${fmt(ans)}.`;
  if (p === 15) return `10% = ${fmt(ten)}, 5% = ${fmt(ten / 2)} (half of that), total ${fmt(ans)}. Sanity check: 15% is a bit more than 10%, so it has to be small.`;
  const tens = Math.floor(p / 10), rest = p - tens * 10;
  if (!rest) return `10% = ${fmt(ten)}, so ${p}% = ${tens} × ${fmt(ten)} = ${fmt(ans)}.`;
  const first = tens === 1 ? `10% = ${fmt(ten)}` : `10% = ${fmt(ten)}, so ${tens * 10}% = ${fmt(ten * tens)}`;
  return `${first}, and ${rest}% = ${fmt((x * rest) / 100)}. Total ${fmt(ans)}.`;
}
const pctQ = (p: number, x: number): QBody => ({ kind: `pct-${p}`, title: `What's ${p}% of ${fmt(x)}?`, prompt: `${p}% of ${fmt(x)}`, answer: (x * p) / 100, hint: pctHint(p, x) });

const PCT: Gen[] = [
  rng => { const p = pick(rng, [10, 10, 20, 50]);
    const x = p === 10 ? step(rng, 120, 900, 10) : p === 20 ? step(rng, 100, 500, 50) : step(rng, 100, 800, 20); return pctQ(p, x); },
  rng => (rng() < 0.6 ? pctQ(15, step(rng, 120, 520, 20)) : pctQ(25, step(rng, 160, 560, 40))),
  rng => (rng() < 0.3 ? PCT[1](rng, {} as GenOptions) : pctQ(pick(rng, [30, 40]), step(rng, 120, 600, 10))),
  rng => (rng() < 0.3 ? PCT[2](rng, {} as GenOptions) : pctQ(12, step(rng, 150, 600, 50))),
  rng => pctQ(pick(rng, [18, 22, 35, 45]), step(rng, 200, 900, 50)),
];

/* ---------- % change ---------- */
function changeBetween(rng: Rng, ps: number[], allowDown: boolean): QBody {
  for (let i = 0; i < 60; i++) {
    const p = pick(rng, ps), start = pick(rng, [40, 50, 60, 80, 100, 120, 150, 160, 200, 240, 250, 300, 400, 500]);
    const down = allowDown && rng() < 0.5, end = start * (1 + (down ? -p : p) / 100);
    if (!Number.isInteger(end)) continue;
    return { kind: down ? 'chg-down' : 'chg-up', title: `A figure goes from ${fmt(start)} to ${fmt(end)}. What's the percent ${down ? 'decrease' : 'increase'}?`,
      prompt: `${fmt(start)} → ${fmt(end)}`, context: `% ${down ? 'decrease' : 'increase'}`, unit: '%', answer: p,
      hint: `The ${down ? 'drop' : 'increase'} is ${fmt(Math.abs(end - start))}, and ${fmt(Math.abs(end - start))} ÷ ${fmt(start)} = ${p}%. Always divide by the starting number.` };
  }
  return changeBetween(rng, [20], false);
}
function newValue(rng: Rng, ps: number[], bases: () => number): QBody {
  for (let i = 0; i < 60; i++) {
    const p = pick(rng, ps), x = bases(), up = rng() < 0.55, v = x * (1 + (up ? p : -p) / 100);
    if (!Number.isInteger(v)) continue;
    return { kind: up ? 'chg-new-up' : 'chg-new-down', title: `A value of ${fmt(x)} ${up ? 'increases' : 'decreases'} by ${p}%. What's the new value?`,
      prompt: `${fmt(x)} ${up ? '+' : '−'} ${p}%`, answer: v,
      hint: `${pctHint(p, x).replace(/ Sanity.*$/, '')} Then ${fmt(x)} ${up ? '+' : '−'} ${fmt((x * p) / 100)} = ${fmt(v)}.` };
  }
  return newValue(rng, [10], () => 200);
}
const CHG: Gen[] = [
  rng => newValue(rng, [10, 20, 25, 50], () => pick(rng, [100, 200, 240, 300, 400, 600, 800])),
  rng => changeBetween(rng, [10, 20, 25, 50], false),
  rng => changeBetween(rng, [10, 15, 20, 25], true),
  rng => (rng() < 0.4 ? changeBetween(rng, [10, 15, 20, 25], true) : newValue(rng, [15, 30, 40], () => step(rng, 200, 640, 20))),
  rng => newValue(rng, [12, 18, 22, 16], () => step(rng, 250, 900, 50)),
  rng => changeBetween(rng, [12, 15, 18, 35, 30], true),
];

/* ---------- dollars (and euros) ---------- */
function gbpToUsd(rng: Rng, o: GenOptions, amount: number): QBody {
  const r = o.rates.gbpUsd, ans = r2(amount * r), anchor = amount * 1.25;
  return { kind: 'fx-gbp-usd', title: `Convert £${fmt(amount)} to USD`, prompt: `£${fmt(amount)} → $`, context: gbpUsdCtx(o), unit: '$', answer: ans,
    hint: `Pounds to dollars gets bigger, so multiply. Quick way: add a quarter (×1.25): £${fmt(amount)} → ${fmt(anchor)}, then nudge ${r >= 1.25 ? 'up' : 'down'} a little: ${Number.isInteger(ans) ? `$${fmt(ans)}` : `about $${fmt(Math.round(ans))} (exact $${fmt(ans)})`}.` };
}
/** "× 0.8, then take off 1%" style shortcut for any $ → £ factor near 0.8 */
function adjust80(amount: number, f: number) {
  const d = Math.round((0.8 - f) * 100);
  if (d === 0) return `Quick way: × 0.8 = ${fmt(amount * 0.8)}`;
  return `Quick way: × 0.8 = ${fmt(amount * 0.8)}, then ${d > 0 ? 'take off' : 'add'} ${Math.abs(d)}% (${fmt((amount * Math.abs(d)) / 100)})`;
}
function usdToGbpQ(rng: Rng, o: GenOptions, amount: number): QBody {
  const f = usdToGbp(o.rates, o.roundRates), ans = r2(amount * f);
  return { kind: 'fx-usd-gbp', title: `Convert $${fmt(amount)} to GBP`, prompt: `$${fmt(amount)} → £`, context: usdGbpCtx(o), unit: '£', answer: ans,
    hint: `Dollars to pounds gets smaller. ${adjust80(amount, f)}: £${fmt(ans)}.` };
}
function eurToGbp(o: GenOptions, amount: number): QBody {
  const ans = r2(amount * o.rates.eurGbp);
  return { kind: 'fx-eur-gbp', title: `Convert €${fmt(amount)} to GBP`, prompt: `€${fmt(amount)} → £`, context: eurGbpCtx(o), unit: '£', answer: ans,
    hint: `Euros to pounds gets a bit smaller. × ${fmt(o.rates.eurGbp, 4)} = take off ${fmt(r2((1 - o.rates.eurGbp) * 100))}%: ${fmt(amount)} − ${fmt(r2(amount - ans))} = £${fmt(ans)}.` };
}
const FX: Gen[] = [
  (rng, o) => gbpToUsd(rng, o, pick(rng, [100, 200, 300, 400, 500])),
  (rng, o) => (rng() < 0.5 ? gbpToUsd(rng, o, step(rng, 30, 95, 5)) : usdToGbpQ(rng, o, step(rng, 100, 900, 100))),
  (rng, o) => (rng() < 0.5 ? gbpToUsd(rng, o, step(rng, 110, 190, 10)) : usdToGbpQ(rng, o, step(rng, 150, 950, 50))),
  (rng, o) => (rng() < 0.35 ? eurToGbp(o, step(rng, 100, 600, 20)) : FX[2](rng, o)),
  (rng, o) => { const r = rng();
    if (r < 0.4) return gbpToUsd(rng, o, step(rng, 120, 480, 5));
    if (r < 0.8) return usdToGbpQ(rng, o, step(rng, 120, 980, 10));
    return eurToGbp(o, step(rng, 120, 980, 10)); },
];

/* ---------- Toman ---------- */
function gbpToToman(o: GenOptions, g: number): QBody {
  const t = g * o.rates.gbpToman, out = tomanOut(t, o.tomanUnit), m = o.rates.gbpToman / 1e5;
  return { kind: 'toman-gbp', title: `Convert £${fmt(g)} to Toman`, prompt: `£${fmt(g)} → Toman`, context: tomanCtx(o), unit: out.unit, answer: out.answer,
    hint: Number.isInteger(m * 10) ? `Digits first, then the zeros: ${fmt(g)} × ${fmt(m)} = ${fmt(r2(g * m))}, so ${out.said} Toman (${fmt(t)}).` : `£${fmt(g)} × ${fmt(o.rates.gbpToman)} = ${fmt(t)} Toman, which is ${out.said}.` };
}
function tomanToGbp(o: GenOptions, g: number): QBody {
  const t = g * o.rates.gbpToman;
  return { kind: 'toman-to-gbp', title: `Convert ${fmt(t)} Toman to GBP`, prompt: `${words(t)} T → £`, context: tomanCtx(o), unit: '£', answer: g,
    hint: `Knock the same zeros off both: ${fmt(t / 1e5)} ÷ ${fmt(o.rates.gbpToman / 1e5)} = £${fmt(g)}.` };
}
/** £ amount that keeps the answer to one decimal in millions at this rate */
function friendlyGbp(rng: Rng, o: GenOptions, lo: number, hi: number, by: number) {
  const m = o.rates.gbpToman / 1e5; let g = step(rng, lo, hi, by);
  for (let i = 0; i < 40 && !Number.isInteger(r2(g * m)); i++) g = step(rng, lo, hi, by);
  return g;
}
const TOMAN: Gen[] = [
  (rng, o) => gbpToToman(o, pick(rng, [10, 20, 50, 100, 200, 300])),
  (rng, o) => gbpToToman(o, friendlyGbp(rng, o, 25, 95, 5)),
  (rng, o) => (rng() < 0.3 ? TOMAN[1](rng, o) : gbpToToman(o, friendlyGbp(rng, o, 100, 300, 10))),
  (rng, o) => (rng() < 0.4 ? TOMAN[2](rng, o) : tomanToGbp(o, pick(rng, [50, 100, 150, 200, 250, 300, 500]))),
  (rng, o) => gbpToToman(o, friendlyGbp(rng, o, 20, 300, 10)),
  (rng, o) => (rng() < 0.5 ? tomanToGbp(o, step(rng, 20, 300, 10)) : gbpToToman(o, friendlyGbp(rng, o, 20, 300, 10))),
  (rng, o) => (rng() < 0.5 ? tomanToGbp(o, step(rng, 15, 295, 5)) : gbpToToman(o, int(rng, 12, 98))),
];

/* ---------- two-step: a % change, then a conversion ---------- */
type Conv = { to: string; ctx: string; f: number; unit: string; scale?: number; say?: string };
function twoStepQ(o: GenOptions, cur: '£' | '$' | '€', x: number, p: number, up: boolean, conv: Conv): QBody {
  const v = x * (1 + (up ? p : -p) / 100), raw = v * conv.f, ans = conv.scale ? r2(raw / conv.scale) : r2(raw);
  return { kind: `two-${cur}-${conv.to}`, title: `A ${cur}${fmt(x)} balance ${up ? 'grows' : 'drops'} by ${p}%, then convert the new total to ${conv.say ?? conv.to}.`,
    prompt: `${cur}${fmt(x)} ${up ? '+' : '−'} ${p}% → ${conv.unit === 'million T' ? 'Toman' : conv.unit}`, context: conv.ctx, unit: conv.unit, answer: ans, estimateOk: true,
    hint: `Step 1: ${cur}${fmt(x)} ${up ? '+' : '−'} ${p}% = ${cur}${fmt(v)}. Step 2: ${fmt(v)} × ${fmt(conv.f, 4)} = ${fmt(raw)}${conv.scale ? ` (${fmt(ans)} million)` : ''}. A close estimate counts.` };
}
const toUsd = (o: GenOptions): Conv => ({ to: 'USD', ctx: gbpUsdCtx(o), f: o.rates.gbpUsd, unit: '$' });
const toGbpFromUsd = (o: GenOptions): Conv => ({ to: 'GBP', ctx: usdGbpCtx(o), f: usdToGbp(o.rates, o.roundRates), unit: '£' });
const TWO: Gen[] = [
  (rng, o) => twoStepQ(o, '£', step(rng, 200, 600, 100), pick(rng, [15, 20, 25]), true, toUsd(o)),
  (rng, o) => twoStepQ(o, '£', step(rng, 200, 800, 100), pick(rng, [10, 15, 20, 25]), rng() < 0.6, toUsd(o)),
  (rng, o) => (rng() < 0.4 ? TWO[1](rng, o) : twoStepQ(o, '$', step(rng, 400, 1000, 100), pick(rng, [10, 15, 20, 25]), rng() < 0.6, toGbpFromUsd(o))),
  (rng, o) => { const p = pick(rng, [10, 15, 20, 25, 30]), up = rng() < 0.6;
    if (rng() < 0.4) return TWO[2](rng, o);
    return rng() < 0.5 ? twoStepQ(o, '€', step(rng, 200, 800, 100), p, up, { to: 'GBP', ctx: eurGbpCtx(o), f: o.rates.eurGbp, unit: '£' })
      : twoStepQ(o, '£', step(rng, 200, 800, 100), p, up, { to: 'Toman', ctx: tomanCtx(o), f: o.rates.gbpToman, unit: 'million T', scale: 1e6 }); },
  (rng, o) => { const p = pick(rng, [12, 16, 18, 22, 34]), up = rng() < 0.6;
    return rng() < 0.5 ? twoStepQ(o, '£', step(rng, 300, 900, 100), p, up, toUsd(o)) : twoStepQ(o, '$', step(rng, 500, 1200, 100), p, up, toGbpFromUsd(o)); },
];

/* ---------- division ---------- */
const divQ = (a: number, b: number, kind: string, est = false): QBody => ({ kind, title: est ? 'Estimate' : 'Divide', prompt: `${fmt(a)} ÷ ${b}`,
  context: est ? 'Roughly. A close estimate is fine.' : undefined, answer: est ? Math.round(a / b) : a / b, estimateOk: est || undefined,
  hint: est ? `Round to something that divides nicely, then adjust. Exact: ${fmt(a / b, 1)}.` : `Think backwards: ${b} × ${fmt(a / b)} = ${fmt(a)}.` });
const DIV: Gen[] = [
  rng => { const b = int(rng, 3, 12), c = int(rng, 3, 12); return divQ(b * c, b, 'div-tables'); },
  rng => { const b = int(rng, 3, 9), c = int(rng, 12, 25); return divQ(b * c, b, 'div-2digit'); },
  rng => { const b = pick(rng, [12, 12, 8, 6]), c = int(rng, 26, 89); return divQ(b * c, b, 'div-3digit'); },
  rng => divQ(int(rng, 1200, 9800), pick(rng, [6, 8, 12, 15, 25]), 'div-estimate', true),
];

const TABLE: Record<SkillId, Gen[]> = { mul: MUL, pct: PCT, chg: CHG, fx: FX, toman: TOMAN, two: TWO, div: DIV };

export function generate(skill: SkillId, level: number, o: GenOptions, rng: Rng = Math.random): Question {
  const gens = TABLE[skill];
  const g = gens[Math.max(0, Math.min(gens.length - 1, level - 1))];
  return { skill, level, ...g(rng, o) };
}

/** Generate until a particular pattern comes up (used to pin £→$ and $→£ to their slots) */
export function generateKind(skill: SkillId, level: number, kind: string, o: GenOptions, rng: Rng = Math.random): Question {
  let q = generate(skill, level, o, rng);
  for (let i = 0; i < 20 && q.kind !== kind; i++) q = generate(skill, level, o, rng);
  return q;
}

/** A missed question comes back exactly as it was (the chat brought 18 × 13 back the same way) */
export function similar(skill: SkillId, level: number, kind: string, o: GenOptions, rng: Rng = Math.random, exact?: Question): Question {
  if (exact) return { ...exact, review: true };
  return { ...generateKind(skill, level, kind, o, rng), review: true };
}

/** Estimation round: awkward numbers where a close answer is the point */
export function estimateQuestion(o: GenOptions, rng: Rng = Math.random): Question {
  const k = int(rng, 0, 4);
  if (k === 0) { const a = int(rng, 23, 48), b = int(rng, 23, 48);
    return { skill: 'mul', level: 0, kind: 'est-mul', title: `Estimate ${a} × ${b}`, prompt: `${a} × ${b}`, context: 'Round, multiply, then adjust.', answer: a * b, estimateOk: true,
      hint: `About ${Math.round(a / 5) * 5} × ${Math.round(b / 5) * 5} = ${fmt(Math.round(a / 5) * 5 * Math.round(b / 5) * 5)}. Exact: ${fmt(a * b)}.` }; }
  if (k === 1) { const x = step(rng, 310, 980, 10), p = pick(rng, [12, 17, 23, 34]);
    return { skill: 'pct', level: 0, kind: 'est-pct', title: `Roughly, what's ${p}% of ${fmt(x)}?`, prompt: `${p}% of ${fmt(x)}`, context: 'A close estimate is fine.', answer: r2((x * p) / 100), estimateOk: true,
      hint: `10% is ${fmt(x / 10)}, so ${p}% is about ${fmt(p / 10, 1)} × that: ${fmt(Math.round((x * p) / 100))}.` }; }
  if (k === 2) { const g = int(rng, 31, 99);
    return { skill: 'fx', level: 0, kind: 'est-fx', title: `Roughly, convert £${g} to USD`, prompt: `£${g} → $`, context: gbpUsdCtx(o), unit: '$', answer: r2(g * o.rates.gbpUsd), estimateOk: true,
      hint: `Add a quarter: ${g} + ${fmt(g / 4, 1)} ≈ ${fmt(g * 1.25, 1)}, nudge up a little. Exact: $${fmt(r2(g * o.rates.gbpUsd))}.` }; }
  if (k === 3) { const d = step(rng, 130, 990, 10), f = usdToGbp(o.rates, o.roundRates);
    return { skill: 'fx', level: 0, kind: 'est-usd', title: `Roughly, convert $${d} to GBP`, prompt: `$${d} → £`, context: usdGbpCtx(o), unit: '£', answer: r2(d * f), estimateOk: true,
      hint: `${adjust80(d, f)}: about £${fmt(Math.round(d * f))}.` }; }
  const g = int(rng, 12, 98), t = g * o.rates.gbpToman, out = tomanOut(t, o.tomanUnit);
  return { skill: 'toman', level: 0, kind: 'est-toman', title: `Roughly, convert £${g} to Toman`, prompt: `£${g} → Toman`, context: tomanCtx(o), unit: out.unit, answer: out.answer, estimateOk: true,
    hint: `£${g} × ${fmt(o.rates.gbpToman)} ≈ ${out.said} Toman.` };
}

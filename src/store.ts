import type { Change, LiveRates, Settings, State } from './types';
import { SKILL_IDS, START_LEVELS, tomanStep } from './engine/skills';

const KEY = 'mental-math.v1';

export const DEFAULT_SETTINGS: Settings = {
  sessionLength: 10,
  mix: 'focus',
  twoStep: 'sometimes',
  friendly: true,
  tolerance: { mul: 0, pct: 0, chg: 0, fx: 2.5, toman: 2.5, two: 2.5, div: 0 },
  estimateTolerance: 10,
  retries: 0,
  minimalFeedback: true,
  showExactOnClose: true,
  showTimer: false,
  offerStepUps: true,
  stepUpPct: 90,
  stepUpSessions: 5,
  autoStepDown: false,
  tomanUnit: 'million',
  roundRates: true,
  rateReminderDays: 7,
  rateMode: 'live',
  keypad: 'phone',
  theme: 'system',
  quietMode: false,
  weeklyReview: true,
  reminderTime: '08:15',
};

export function freshState(): State {
  const rates = { gbpUsd: 1.27, eurGbp: 0.85, gbpToman: 300000, setAt: '2026-09-24T12:00:00.000Z', source: 'manual' as const };
  return {
    version: 3,
    settings: structuredClone(DEFAULT_SETTINGS),
    rates,
    rateHistory: [rates],
    // starting levels match where the practice chat had got to (session 22)
    skills: Object.fromEntries(SKILL_IDS.map(id => [id, { level: START_LEVELS[id], status: id === 'div' ? 'review' : 'practise' }])) as State['skills'],
    attempts: [], sessions: [], reviews: [], changes: [], awards: {}, pbs: {},
  };
}

export function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return freshState();
    const s = JSON.parse(raw);
    const base = freshState();
    const wasV1 = (s.version ?? 1) < 2;
    const preV3 = (s.version ?? 1) < 3;
    s.settings = { ...base.settings, ...s.settings, tolerance: { ...base.settings.tolerance, ...s.settings?.tolerance } };
    if (wasV1) { s.settings.retries = 0; s.settings.tomanUnit = 'million'; } // new defaults
    if (preV3) {
      // v3 rebuilt the question bank around the practice chat: new skills, new levels, new tolerances
      s.skills = base.skills; s.reviews = [];
      s.settings.tolerance = { ...base.settings.tolerance };
      s.settings.rateMode = 'live';
      s.changes = [...(s.changes ?? []), { at: new Date().toISOString(), what: 'level', by: 'auto', label: 'Levels reset to match the practice chat (session 22)' }];
    }
    for (const id of SKILL_IDS) s.skills[id] ??= base.skills[id];
    s.awards ??= {}; s.pbs ??= {}; s.changes ??= []; s.reviews ??= []; s.rateHistory ??= [s.rates];
    for (const x of s.sessions ?? []) { x.mode ??= 'daily'; x.label ??= 'Daily session'; }
    s.version = 3;
    return s as State;
  } catch { return freshState(); }
}

export function save(s: State) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}

export function logChange(s: State, what: Change['what'], label: string, by: Change['by'] = 'you') {
  s.changes.push({ at: new Date().toISOString(), what, label, by });
}

export function toCSV(s: State): string {
  const head = ['at', 'session', 'skill', 'level', 'kind', 'question', 'answer', 'given', 'result', 'as_estimate', 'tries', 'seconds', 'review'];
  const esc = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const rows = s.attempts.map(a => [a.at, a.sessionId, a.skill, a.level, a.kind, a.prompt, a.answer, a.given, a.result, a.estimate ? 'yes' : '', a.tries, (a.ms / 1000).toFixed(1), a.review]);
  return [head, ...rows].map(r => r.map(esc).join(',')).join('\n');
}

/** A repeating daily calendar event, as an .ics file */
export function reminderICS(time: string, url: string) {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, m, 0, 0);
  const p = (n: number) => String(n).padStart(2, '0');
  const local = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(h)}${p(m)}00`;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mental Math//EN', 'BEGIN:VEVENT',
    `UID:mental-math-daily-${Date.now()}@mental-math`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${local}`, 'DURATION:PT10M', 'RRULE:FREQ=DAILY', 'SUMMARY:Mental Math (10 minutes)', `URL:${url}`,
    `DESCRIPTION:Today's practice: ${url}`, 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Mental Math', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

/**
 * Live rates. The site's rates.json is refreshed every few hours by a GitHub Action:
 * £/$/€ mid-market rates (like Google's) and the £ → Toman base rate from the PoundBazar Telegram channel.
 * If that file can't be reached, £/$/€ come straight from the mid-market API.
 */
export async function fetchLiveRates(): Promise<LiveRates | null> {
  const out: LiveRates = { fetchedAt: new Date().toISOString() };
  try {
    const r = await fetch(`./rates.json?t=${Date.now()}`, { cache: 'no-store' });
    if (r.ok) {
      const j = await r.json();
      if (j.gbpUsd > 0 && j.gbpEur > 0) Object.assign(out, { gbpUsd: j.gbpUsd, eurGbp: 1 / j.gbpEur, fxAt: j.fxAt, fxSource: j.fxSource });
      if (j.gbpToman > 0) Object.assign(out, { gbpToman: j.gbpToman, tomanAt: j.tomanAt ?? j.updatedAt, tomanSource: j.tomanSource });
    }
  } catch { /* fall through */ }
  if (!out.gbpUsd) {
    try {
      const j = await (await fetch('https://open.er-api.com/v6/latest/GBP')).json();
      if (j.rates?.USD > 0 && j.rates?.EUR > 0) Object.assign(out, { gbpUsd: j.rates.USD, eurGbp: 1 / j.rates.EUR, fxAt: new Date(j.time_last_update_unix * 1000).toISOString(), fxSource: 'Mid-market (open.er-api.com)' });
    } catch { /* offline */ }
  }
  return out.gbpUsd || out.gbpToman ? out : null;
}

/** Round live rates so the maths stays doable: 2 decimals for £/$/€, and Toman to a step that fits the Toman level */
export function practiceRates(live: LiveRates, prev: { gbpUsd: number; eurGbp: number; gbpToman: number }, tomanLevel: number, round: boolean) {
  const stepT = tomanStep(tomanLevel);
  const r2 = (n: number) => Math.round(n * 100) / 100, r4 = (n: number) => Math.round(n * 10000) / 10000;
  return {
    gbpUsd: live.gbpUsd ? (round ? r2(live.gbpUsd) : r4(live.gbpUsd)) : prev.gbpUsd,
    eurGbp: live.eurGbp ? (round ? r2(live.eurGbp) : r4(live.eurGbp)) : prev.eurGbp,
    gbpToman: live.gbpToman ? Math.max(stepT, Math.round(live.gbpToman / stepT) * stepT) : prev.gbpToman,
  };
}

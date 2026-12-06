import { describe, expect, it } from 'vitest';
import { generate } from './generate';
import { mark, plan, stepUpCandidate, stepUpProgress, updateReviews, streak, addDays, day, checkAwards, startPhaseIn, updatePhases, levelFor, genOptions } from './logic';
import { estimateQuestion } from './generate';
import { SKILLS } from './skills';
import { freshState } from '../store';

const st = freshState();
const o = { rates: st.rates, friendly: true, tomanUnit: 'million' as const, roundRates: true };

describe('generator', () => {
  for (const s of SKILLS) s.levels.forEach((name, i) => {
    it(`${s.name} Lv ${i + 1} (${name}) gives sane questions`, () => {
      for (let k = 0; k < 300; k++) {
        const q = generate(s.id, i + 1, o);
        expect(Number.isFinite(q.answer)).toBe(true);
        expect(q.answer).toBeGreaterThan(0);
        expect(q.prompt.length).toBeGreaterThan(2);
        // friendly: at most 2 decimals, and whole numbers for most skills
        expect(Math.round(q.answer * 100) / 100).toBeCloseTo(q.answer, 6);
      }
    });
  });
  it('Toman answers are in millions, like "19.5 MT"', () => {
    for (let k = 0; k < 100; k++) { const q = generate('toman', 2, o); expect(q.unit).toBe('million T'); expect(q.answer).toBeLessThan(30); }
  });
});

describe('marking', () => {
  const q = { skill: 'mul' as const, level: 4, kind: 'mul-30s', title: 'Multiply', prompt: '34 × 23', answer: 782, hint: '' };
  it('exact, close and wrong', () => {
    expect(mark(q, 782, 2)).toBe('exact');
    expect(mark(q, 790, 2)).toBe('close');
    expect(mark(q, 7820, 2)).toBe('wrong'); // a stray zero is always wrong
    expect(mark(q, 790, 0)).toBe('wrong');
    expect(mark(q, null, 2)).toBe('wrong');
    expect(mark(q, 830, 2, true, 10)).toBe('estimate');   // ~6% off, answered as an estimate
    expect(mark(q, 830, 2, false, 10)).toBe('wrong');     // same answer, not flagged as an estimate
    expect(mark({ ...q, estimateOk: true }, 830, 2, false, 10)).toBe('estimate');
  });
});

describe('planner and adaptivity', () => {
  it('plans the requested number of questions', () => {
    const s = freshState();
    for (const n of [5, 10, 20]) { s.settings.sessionLength = n; expect(plan(s)).toHaveLength(n); }
  });
  it('never plans paused skills', () => {
    const s = freshState(); s.skills.toman.status = 'pause';
    for (let k = 0; k < 30; k++) expect(plan(s).some(q => q.skill === 'toman')).toBe(false);
  });
  it('queues a miss and clears it after three good reviews', () => {
    const s = freshState(); const q = generate('mul', 4, o);
    updateReviews(s, q, 'wrong', 3); expect(s.reviews).toHaveLength(1);
    for (let k = 0; k < 3; k++) updateReviews(s, { ...q, review: true }, 'exact', 1);
    expect(s.reviews).toHaveLength(0);
  });
  it('offers a step-up only after enough strong answers, sessions and days, for a one-a-day skill too', () => {
    const s = freshState();
    const add = (i: number, ok = true, est = false) => s.attempts.push({ id: Math.random() + '', sessionId: 's' + i, skill: 'pct', level: 2, kind: 'pct-15',
      prompt: '', answer: 1, given: 1, result: ok ? 'exact' : 'wrong', tries: 1, ms: 3000, at: addDays(day(), -10 + i) + 'T09:00:00', review: false, estimate: est || undefined });
    for (let i = 0; i < 9; i++) add(i);
    expect(stepUpCandidate(s)).toBe(null);          // 9 answers: not yet
    add(9);
    expect(stepUpCandidate(s)).toBe('pct');         // 10 answers, 10 sessions, 10 days, 100%
    add(10, false);
    expect(stepUpCandidate(s)).toBe(null);          // a miss in the latest session holds it back
    add(11); add(12, true, true);
    expect(stepUpProgress(s, 'pct').lastClean).toBe(false); // an estimate isn't a clean answer
    s.settings.offerStepUps = false; expect(stepUpCandidate(s)).toBe(null);
  });
  it('phases a new level in gradually and only moves on when it goes well', () => {
    const s = freshState(); s.skills.mul.level = 4; startPhaseIn(s, 'mul');
    const mk = (ok: boolean) => ({ id: Math.random() + '', sessionId: 'x', skill: 'mul' as const, level: 4, kind: 'mul-23-25', prompt: '', answer: 1, given: 1,
      result: ok ? 'exact' as const : 'wrong' as const, tries: 1, ms: 1, at: new Date().toISOString(), review: false });
    let n = 0; for (let i = 0; i < 4000; i++) if (levelFor(s, 'mul') === 4) n++;
    expect(n / 4000).toBeGreaterThan(0.2); expect(n / 4000).toBeLessThan(0.3);   // about 1 in 4
    updatePhases(s, [mk(true), mk(false), mk(false)]); expect(s.skills.mul.phase).toBe(1);  // 1 of 3: hold
    updatePhases(s, [mk(true), mk(true), mk(false)]); expect(s.skills.mul.phase).toBe(2);   // 2 of 3: move on
    updatePhases(s, [mk(true), mk(true), mk(true)]); updatePhases(s, [mk(true), mk(true), mk(true)]);
    expect(s.skills.mul.phase).toBeUndefined();                                          // fully in
    expect(stepUpProgress(s, 'pct').blocked).toBeUndefined();
  });
  it('gives a phasing-in skill an extra slot and holds other offers', () => {
    const s = freshState(); s.skills.pct.level = 3; startPhaseIn(s, 'pct');
    expect(plan(s).filter(q => q.skill === 'pct')).toHaveLength(2);
    expect(stepUpProgress(s, 'chg').blocked).toMatch(/one change at a time/);
  });
  it('uses a closer Toman rate only at the higher Toman levels', () => {
    const s = freshState(); s.live = { gbpToman: 371000, fetchedAt: '' };
    expect(genOptions(s, 'toman', 2).rates.gbpToman).toBe(350000);
    expect(genOptions(s, 'toman', 5).rates.gbpToman).toBe(370000);
    expect(genOptions(s, 'toman', 7).rates.gbpToman).toBe(371000);
  });
});

describe('questions are clear', () => {
  it('every question has an instruction, and every conversion shows its rate', () => {
    for (const s of SKILLS) s.levels.forEach((_, i) => {
      for (let k = 0; k < 100; k++) {
        const q = generate(s.id, i + 1, o);
        expect(q.title.length).toBeGreaterThan(3);
        expect(q.hint.length).toBeGreaterThan(5);
        if (s.id === 'fx' || s.id === 'toman' || s.id === 'two') expect(q.context ?? '').toMatch(/≈/);
      }
    });
    for (let k = 0; k < 100; k++) { const q = estimateQuestion(o); expect(q.estimateOk).toBe(true); expect(q.answer).toBeGreaterThan(0); }
  });
});

describe('session modes', () => {
  it('builds each mode', () => {
    const s = freshState();
    expect(plan(s, { mode: 'quick' })).toHaveLength(5);
    expect(plan(s, { mode: 'skill', skill: 'toman' }).every(q => q.skill === 'toman')).toBe(true);
    expect(plan(s, { mode: 'estimate' }).every(q => q.estimateOk)).toBe(true);
    expect(plan(s, { mode: 'review' })).toHaveLength(0);
    const miss = generate('mul', 3, o);
    updateReviews(s, miss, 'wrong', 1);
    expect(plan(s, { mode: 'review' })[0].prompt).toBe(miss.prompt); // the exact question comes back
  });
  it('daily follows the chat pattern', () => {
    const s = freshState(); const qs = plan(s, { mode: 'daily' });
    expect(qs.map(q => q.skill)).toEqual(['mul', 'fx', 'pct', 'mul', 'toman', 'mul', 'chg', 'fx', 'two', 'mul']);
    expect(qs[1].kind).toBe('fx-gbp-usd'); expect(qs[7].kind).toBe('fx-usd-gbp');
    for (const q of qs) expect(q.level).toBe(s.skills[q.skill].level);   // every question at the skill's own level
  });
});

describe('streak freezes', () => {
  it('covers one missed day per week', () => {
    const s = freshState(); const t = day();
    const mk = (d: string) => s.sessions.push({ id: d, mode: 'daily', label: '', startedAt: d + 'T12:00:00', endedAt: d + 'T12:05:00', total: 10, correct: 10, firstTry: 10, ms: 1 });
    mk(t); mk(addDays(t, -1)); mk(addDays(t, -3)); mk(addDays(t, -4));
    expect(streak(s).count).toBe(4);
    checkAwards(s); expect(s.awards.first).toBeTruthy();
  });
});

import { practiceRates } from '../store';
describe('live rates are rounded for mental maths', () => {
  const live = { gbpUsd: 1.3412, eurGbp: 0.8571, gbpToman: 371000, fetchedAt: '' };
  const prev = { gbpUsd: 1.27, eurGbp: 0.85, gbpToman: 300000 };
  it('rounds Toman to a step that suits the level', () => {
    expect(practiceRates(live, prev, 1, true).gbpToman).toBe(400000);
    expect(practiceRates(live, prev, 2, true).gbpToman).toBe(350000);
    expect(practiceRates(live, prev, 5, true).gbpToman).toBe(370000);
    expect(practiceRates(live, prev, 7, true).gbpToman).toBe(371000);
  });
  it('rounds £/$/€ to 2 decimals and keeps old values when a live one is missing', () => {
    expect(practiceRates(live, prev, 2, true)).toMatchObject({ gbpUsd: 1.34, eurGbp: 0.86 });
    expect(practiceRates({ fetchedAt: '' }, prev, 2, true)).toEqual(prev);
  });
});

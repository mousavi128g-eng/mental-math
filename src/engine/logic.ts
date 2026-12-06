import type { Attempt, Question, Result, ReviewItem, Session, SessionMode, SkillId, State } from '../types';
import { SKILL_IDS, maxLevel, skillMeta, tomanStep } from './skills';
import { estimateQuestion, generate, generateKind, similar, type GenOptions, type Rng } from './generate';

/* ---------- dates ---------- */
export const day = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return day(d); };
export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b.slice(0, 10) + 'T12:00:00').getTime() - new Date(a.slice(0, 10) + 'T12:00:00').getTime()) / 864e5);
export const mondayOf = (iso: string) => { const d = new Date(iso + 'T12:00:00'); return addDays(iso, -((d.getDay() + 6) % 7)); };
export const localDay = (isoTime: string) => day(new Date(isoTime));

export const isRight = (r: Result) => r === 'exact' || r === 'close' || r === 'estimate';

/* ---------- marking ---------- */
export function mark(q: Question, given: number | null, tolPct: number, asEstimate = false, estTolPct = 10): Result {
  if (given === null || Number.isNaN(given)) return 'wrong';
  if (Math.abs(given - q.answer) < 0.005) return 'exact';
  if (q.answer === 0) return 'wrong';
  const off = (Math.abs(given - q.answer) / Math.abs(q.answer)) * 100;
  if (off <= tolPct) return 'close';
  if ((asEstimate || q.estimateOk) && off <= estTolPct) return 'estimate';
  return 'wrong';
}

/* ---------- mastery ---------- */
const score = (a: Attempt) => {
  if (!isRight(a.result)) return 0;
  const base = a.result === 'estimate' ? 0.75 : 1;
  return a.tries === 1 ? base : base * 0.5;
};

export function mastery(attempts: Attempt[], skill: SkillId, level: number): number | null {
  const xs = attempts.filter(a => a.skill === skill && a.level === level).slice(-30).reverse();
  if (!xs.length) return null;
  let s = 0, w = 0;
  xs.forEach((a, i) => { const wt = Math.pow(0.93, i); s += score(a) * wt; w += wt; });
  return Math.round((100 * s) / w);
}

export function accuracy(attempts: Attempt[]) {
  if (!attempts.length) return null;
  return Math.round((100 * attempts.filter(a => isRight(a.result) && a.tries === 1).length) / attempts.length);
}

/** Right first time, exactly (or within the close-answer tolerance), and not answered as an estimate */
export const cleanFirstTry = (a: Attempt) => (a.result === 'exact' || a.result === 'close') && a.tries === 1 && !a.estimate;

export const STEP_UP = { minAnswers: 10, minDays: 3, window: 20 };

export interface StepUpProgress {
  eligible: boolean; answers: number; sessions: number; days: number; pct: number | null; lastClean: boolean;
  blocked?: string; // why it can't be offered right now, in plain words
}

/** Step-up check for one skill: enough recent answers at this level, spread over sessions and days, nearly all right first time */
export function stepUpProgress(state: State, id: SkillId): StepUpProgress {
  const s = state.settings, sk = state.skills[id];
  const at = state.attempts.filter(a => a.skill === id && a.level === sk.level).slice(-STEP_UP.window);
  const sessions = new Set(at.map(a => a.sessionId)).size, days = new Set(at.map(a => localDay(a.at))).size;
  const pct = at.length ? Math.round((100 * at.filter(cleanFirstTry).length) / at.length) : null;
  const all = state.attempts.filter(a => a.skill === id);
  const lastSid = all.length ? all[all.length - 1].sessionId : null;
  const lastClean = lastSid ? all.filter(a => a.sessionId === lastSid).every(cleanFirstTry) : false;
  let blocked: string | undefined;
  if (sk.level >= maxLevel(id)) blocked = 'Top level';
  else if (sk.status !== 'practise') blocked = sk.status === 'pause' ? 'Paused' : 'Review only';
  else if (sk.phase) blocked = 'Still phasing in this level';
  else if (sk.declinedAt && daysBetween(sk.declinedAt, day()) < 7) blocked = `You said "not yet" on ${sk.declinedAt}. Asking again after a week`;
  else if (SKILL_IDS.some(x => x !== id && state.skills[x].phase)) blocked = `Waiting while ${skillMeta(SKILL_IDS.find(x => state.skills[x].phase)!).name.toLowerCase()} phases in (one change at a time)`;
  const ready = at.length >= STEP_UP.minAnswers && sessions >= s.stepUpSessions && days >= STEP_UP.minDays && (pct ?? 0) >= s.stepUpPct && lastClean;
  return { eligible: ready && !blocked, answers: at.length, sessions, days, pct, lastClean, blocked };
}

export function stepUpCandidate(state: State): SkillId | null {
  if (!state.settings.offerStepUps) return null;
  return SKILL_IDS.find(id => stepUpProgress(state, id).eligible) ?? null;
}

/** A question that shows what's new at a level (not one of the easier ones that level mixes in) */
export function newAtLevel(state: State, id: SkillId, level: number, rng: Rng = Math.random): Question {
  const o = genOptions(state, id, level);
  const old = new Set(Array.from({ length: 40 }, () => generate(id, Math.max(1, level - 1), genOptions(state, id, level - 1), rng).kind));
  let q = generate(id, level, o, rng);
  for (let i = 0; i < 30 && old.has(q.kind) && level > 1; i++) q = generate(id, level, o, rng);
  // Toman levels that only change the rate keep the same kind; their new rate is the new part
  return q;
}

/* ---------- phase-in after a step up ---------- */
export const PHASE_SHARE = [0, 0.25, 0.5, 0.75];
export const PHASE_ANSWERS = 3; // new-level answers needed per phase, at least 2 of them right first time

export function startPhaseIn(state: State, id: SkillId) {
  const sk = state.skills[id];
  if (sk.level > 1) Object.assign(sk, { phase: 1, phaseN: 0, phaseOk: 0 });
}
export function endPhaseIn(state: State, id: SkillId) {
  const sk = state.skills[id]; delete sk.phase; delete sk.phaseN; delete sk.phaseOk;
}
/** The level a skill is settled at (the previous one while a new level is phasing in) */
export const settledLevel = (state: State, id: SkillId) => (state.skills[id].phase ? state.skills[id].level - 1 : state.skills[id].level);

/** Which level the next question for this skill comes from */
export function levelFor(state: State, id: SkillId, rng: Rng = Math.random) {
  const sk = state.skills[id];
  return sk.phase && rng() >= PHASE_SHARE[sk.phase] ? sk.level - 1 : sk.level;
}

/** After a session: move phase-ins forward when the new-level answers are going well. Returns plain-English news. */
export function updatePhases(state: State, sessionAttempts: Attempt[]): string[] {
  const news: string[] = [];
  for (const id of SKILL_IDS) {
    const sk = state.skills[id];
    if (!sk.phase) continue;
    const xs = sessionAttempts.filter(a => a.skill === id && a.level === sk.level);
    sk.phaseN = (sk.phaseN ?? 0) + xs.length; sk.phaseOk = (sk.phaseOk ?? 0) + xs.filter(cleanFirstTry).length;
    if (sk.phaseN >= PHASE_ANSWERS) {
      if (sk.phaseOk / sk.phaseN >= 0.66) {
        if (sk.phase >= 3) { endPhaseIn(state, id); news.push(`${skillMeta(id).name}: level ${sk.level} is now fully in.`); }
        else { sk.phase++; sk.phaseN = 0; sk.phaseOk = 0; news.push(`${skillMeta(id).name}: ${phaseText(sk.phase)} of questions now come from level ${sk.level}.`); }
      } else { sk.phaseN = 0; sk.phaseOk = 0; news.push(`${skillMeta(id).name}: keeping the same mix for now, since the new questions were tricky.`); }
    }
  }
  return news;
}
export const phaseText = (phase: number) => ['', 'about 1 in 4', 'about half', 'about 3 in 4'][phase] ?? 'all';

/** Optional (off by default): two weak sessions in a row at a level → back down one level. Never during a phase-in. */
export function applyAutoStepDown(state: State): SkillId[] {
  if (!state.settings.autoStepDown) return [];
  const out: SkillId[] = [];
  for (const id of SKILL_IDS) {
    const sk = state.skills[id];
    if (sk.level <= 1 || sk.phase) continue;
    const at = state.attempts.filter(a => a.skill === id && a.level === sk.level).slice(-6);
    if (at.length >= 6 && new Set(at.map(a => a.sessionId)).size >= 2 && at.filter(cleanFirstTry).length / at.length < 0.5) {
      state.changes.push({ at: new Date().toISOString(), what: 'level', by: 'auto', label: `${skillMeta(id).name} Lv ${sk.level} → ${sk.level - 1}` });
      sk.level -= 1; out.push(id);
    }
  }
  return out;
}

/* ---------- review queue ---------- */
const INTERVALS = [1, 3, 7];

export function updateReviews(state: State, q: Question, result: Result, tries: number) {
  if (q.level <= 0) return; // estimation and two-step questions aren't queued
  const today = day();
  const i = state.reviews.findIndex(r => (r.q ? r.q.prompt === q.prompt : r.kind === q.kind) && r.skill === q.skill && r.level === q.level);
  const good = isRight(result) && result !== 'estimate' && tries === 1;
  if (q.review && i >= 0) {
    const r = state.reviews[i];
    if (good) { r.step += 1; if (r.step >= INTERVALS.length) state.reviews.splice(i, 1); else r.due = addDays(today, INTERVALS[r.step]); }
    else { r.step = 0; r.due = addDays(today, 1); }
    return;
  }
  if (!isRight(result) || tries > 1) {
    const { review: _r, ...plain } = q;
    const item: ReviewItem = { skill: q.skill, level: q.level, kind: q.kind, step: 0, due: addDays(today, 1), q: plain };
    if (i >= 0) state.reviews[i] = item; else state.reviews.push(item);
  }
}

/* ---------- planner ---------- */

export function genOptions(state: State, skill?: SkillId, level?: number): GenOptions {
  const s = state.settings;
  let rates = state.rates;
  // Toman questions use the rounding that belongs to their own level, so a closer rate is phased in like anything else
  if (skill === 'toman' && level && s.rateMode === 'live' && state.live?.gbpToman) {
    const st = tomanStep(level);
    rates = { ...rates, gbpToman: Math.max(st, Math.round(state.live.gbpToman / st) * st) };
  }
  return { rates, friendly: s.friendly, tomanUnit: s.tomanUnit, roundRates: s.roundRates };
}

export function weakest(state: State): SkillId | null {
  const active = SKILL_IDS.filter(id => state.skills[id].status === 'practise');
  if (!active.length) return null;
  return active.map(id => ({ id, m: mastery(state.attempts, id, state.skills[id].level) ?? 60 })).sort((a, b) => a.m - b.m)[0].id;
}

export const dueReviews = (state: State) => state.reviews.filter(r => r.due <= day() && state.skills[r.skill].status !== 'pause');


export interface PlanRequest { mode: SessionMode; skill?: SkillId; n?: number }

/**
 * Today's session follows the practice chat's 10-question pattern:
 * 1 multiply · 2 £→$ · 3 % of · 4 multiply · 5 £→Toman · 6 multiply · 7 % change · 8 $→£ · 9 two-step · 10 multiply
 */
type Slot = { skill: SkillId; kind?: string };
const DAILY: Slot[] = [
  { skill: 'mul' }, { skill: 'fx', kind: 'fx-gbp-usd' }, { skill: 'pct' }, { skill: 'mul' }, { skill: 'toman' },
  { skill: 'mul' }, { skill: 'chg' }, { skill: 'fx', kind: 'fx-usd-gbp' }, { skill: 'two' }, { skill: 'mul' },
];
const QUICK: Slot[] = [{ skill: 'mul' }, { skill: 'fx', kind: 'fx-gbp-usd' }, { skill: 'pct' }, { skill: 'toman' }, { skill: 'chg' }];

export function plan(state: State, req: PlanRequest = { mode: 'daily' }, rng: Rng = Math.random): Question[] {
  const s = state.settings, o = genOptions(state);
  const n = req.n ?? (req.mode === 'quick' ? 5 : req.mode === 'trial' ? 3 : s.sessionLength);
  const gen = (slot: Slot, level = levelFor(state, slot.skill, rng)) => {
    const oo = genOptions(state, slot.skill, level);
    return slot.kind ? generateKind(slot.skill, level, slot.kind, oo, rng) : generate(slot.skill, level, oo, rng);
  };

  if (req.mode === 'trial' && req.skill) {
    const next = Math.min(maxLevel(req.skill), state.skills[req.skill].level + 1);
    return Array.from({ length: n }, () => newAtLevel(state, req.skill!, next, rng));
  }
  const review = (r: ReviewItem) => similar(r.skill, r.level, r.kind, o, rng, r.q);

  if (req.mode === 'skill' && req.skill) return Array.from({ length: n }, () => gen({ skill: req.skill! }));
  if (req.mode === 'estimate') return Array.from({ length: n }, () => estimateQuestion(o, rng));
  if (req.mode === 'weak') { const w = weakest(state) ?? 'mul'; return Array.from({ length: n }, () => gen({ skill: w })); }
  if (req.mode === 'review') {
    const pool = dueReviews(state).length ? dueReviews(state) : state.reviews;
    return pool.slice(0, Math.max(n, 5)).map(review);
  }

  // daily / quick: the chat's pattern, with paused skills swapped out
  const base = req.mode === 'quick' ? QUICK : DAILY;
  let slots: Slot[] = Array.from({ length: n }, (_, i) => base[i % base.length]);
  if (s.twoStep === 'never') slots = slots.map(x => (x.skill === 'two' ? { skill: 'chg' } : x));
  if (s.twoStep === 'often' && n >= 6) slots[5] = { skill: 'two' };
  const usable = (id: SkillId) => state.skills[id].status === 'practise';
  slots = slots.map(x => (usable(x.skill) ? x : { skill: (['mul', 'pct', 'chg', 'fx', 'toman'] as SkillId[]).find(usable) ?? 'mul' }));
  // weak-spot focus: one multiplication slot goes to the weakest skill (if it isn't multiplication already)
  // a skill that is phasing in a new level gets one extra slot, so the new questions arrive at a steady pace
  const phasing = SKILL_IDS.find(id => state.skills[id].phase && usable(id));
  const weak = weakest(state);
  if (phasing && phasing !== 'mul' && n >= 8) slots[5] = { skill: phasing };
  else if (s.mix === 'focus' && weak && weak !== 'mul' && n >= 8) slots[5] = { skill: weak };
  const qs = slots.map(x => gen(x));
  // earlier misses come back exactly as they were, in a slot of the same skill (up to 2 a session)
  const due = dueReviews(state);
  let used = 0;
  for (const r of due) {
    if (used >= Math.max(1, Math.round(n * 0.2))) break;
    const i = qs.findIndex((q, k) => !q.review && slots[k].skill === r.skill);
    if (i >= 0) { qs[i] = review(r); used++; }
  }
  // avoid the same sum twice in one session
  for (let i = 0; i < qs.length; i++) for (let k = 0; k < i; k++) if (qs[i].prompt === qs[k].prompt && !qs[i].review) qs[i] = gen(slots[i]);
  return qs;
}

/* ---------- streak with freezes ---------- */
/** One missed day per Monday-to-Sunday week is covered automatically by a streak freeze. */
export function streak(state: State) {
  const days = new Set(state.sessions.map(s => localDay(s.startedAt)));
  const today = day();
  let d = days.has(today) ? today : addDays(today, -1);
  let count = 0; const frozenWeeks = new Set<string>(); const frozenDays: string[] = [];
  for (let guard = 0; guard < 2000; guard++) {
    if (days.has(d)) { count++; d = addDays(d, -1); continue; }
    const wk = mondayOf(d);
    // a gap can be frozen only if practice resumes before it (so it's a real gap, not the start)
    if (!frozenWeeks.has(wk) && days.has(addDays(d, -1)) && count > 0) { frozenWeeks.add(wk); frozenDays.push(d); d = addDays(d, -1); continue; }
    break;
  }
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, i) => { const x = addDays(monday, i); return days.has(x) ? 'on' : frozenDays.includes(x) ? 'frozen' : x > today ? 'future' : 'off'; });
  const freezeLeft = frozenWeeks.has(monday) ? 0 : 1;
  return { count, week, freezeLeft, practisedToday: days.has(today) };
}

export const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/* ---------- personal bests ---------- */
export interface PBNews { label: string; detail: string }

export function updatePBs(state: State, session: Session, atts: Attempt[]): PBNews[] {
  const news: PBNews[] = []; const pb = state.pbs;
  if (session.total >= 5 && session.firstTry === session.total && atts.every(a => a.result !== 'estimate')) {
    if (!pb.fastestClean || session.ms < pb.fastestClean.ms) {
      if (pb.fastestClean) news.push({ label: 'Fastest perfect session', detail: `${(session.ms / 1000).toFixed(0)}s, was ${(pb.fastestClean.ms / 1000).toFixed(0)}s` });
      pb.fastestClean = { ms: session.ms, at: session.startedAt, total: session.total };
    }
  }
  // longest run of first-try correct answers, across all sessions
  let run = 0, best = 0;
  for (const a of state.attempts) { run = isRight(a.result) && a.tries === 1 ? run + 1 : 0; best = Math.max(best, run); }
  if (best >= 5 && (!pb.longestRun || best > pb.longestRun.n)) {
    if (pb.longestRun) news.push({ label: 'Longest correct run', detail: `${best} in a row, was ${pb.longestRun.n}` });
    pb.longestRun = { n: best, at: session.startedAt };
  }
  // best week (at least 20 answers)
  const wk = mondayOf(localDay(session.startedAt));
  const inWeek = state.attempts.filter(a => mondayOf(localDay(a.at)) === wk);
  const acc = accuracy(inWeek);
  if (acc !== null && inWeek.length >= 20 && (!pb.bestWeek || acc > pb.bestWeek.pct)) {
    if (pb.bestWeek && pb.bestWeek.week !== wk) news.push({ label: 'Best week', detail: `${acc}% first try, was ${pb.bestWeek.pct}%` });
    pb.bestWeek = { pct: acc, week: wk };
  }
  return news;
}

/* ---------- awards ---------- */
export interface Award { id: string; name: string; how: string; test: (s: State) => boolean }

const answered = (s: State) => s.attempts.length;
export const AWARDS: Award[] = [
  { id: 'first', name: 'First session', how: 'Finish a session', test: s => s.sessions.length >= 1 },
  { id: 'perfect', name: 'Perfect 10', how: '10/10 on the first try', test: s => s.sessions.some(x => x.total >= 10 && x.firstTry === x.total) },
  { id: 'streak7', name: 'One week', how: '7-day streak', test: s => streak(s).count >= 7 },
  { id: 'streak30', name: 'One month', how: '30-day streak', test: s => streak(s).count >= 30 },
  { id: 'q100', name: '100 answers', how: 'Answer 100 questions', test: s => answered(s) >= 100 },
  { id: 'q500', name: '500 answers', how: 'Answer 500 questions', test: s => answered(s) >= 500 },
  { id: 'q1000', name: '1,000 answers', how: 'Answer 1,000 questions', test: s => answered(s) >= 1000 },
  { id: 'stepup', name: 'Levelled up', how: 'Accept a step-up', test: s => s.changes.some(c => c.what === 'level' && c.by === 'offer') },
  { id: 'mul2x2', name: 'Multiplication run', how: '10 multiplications right first time in a row', test: s => runOf(s, 'mul-') >= 10 },
  { id: 'gbpusd', name: 'Right direction', how: '5 £ → $ answers in a row (bigger, not smaller)', test: s => runOf(s, 'fx-gbp-usd') >= 5 },
  { id: 'usdgbp', name: '× 0.79', how: '5 $ → £ answers in a row', test: s => runOf(s, 'fx-usd-gbp') >= 5 },
  { id: 'toman', name: 'Toman fluent', how: 'Reach Toman level 3', test: s => s.skills.toman.level >= 3 },
  { id: 'estimator', name: 'Good estimator', how: '20 good estimates', test: s => s.attempts.filter(a => a.result === 'estimate' || (a.estimate && isRight(a.result))).length >= 20 },
  { id: 'reviewer', name: 'Clean slate', how: 'Clear the review queue after 10+ answers', test: s => s.attempts.length >= 10 && s.reviews.length === 0 && s.attempts.some(a => a.review) },
];

function runOf(s: State, kind: string) {
  let run = 0, best = 0;
  for (const a of s.attempts) if (a.kind.startsWith(kind)) { run = isRight(a.result) && a.result !== 'estimate' && a.tries === 1 ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}

export function checkAwards(state: State): Award[] {
  const fresh: Award[] = [];
  for (const a of AWARDS) if (!state.awards[a.id] && a.test(state)) { state.awards[a.id] = new Date().toISOString(); fresh.push(a); }
  return fresh;
}

/* ---------- weekly review ---------- */
export function weekSummary(state: State, monday: string) {
  const end = addDays(monday, 7), prevMon = addDays(monday, -7);
  const inRange = (a: Attempt, from: string, to: string) => { const d = localDay(a.at); return d >= from && d < to; };
  const cur = state.attempts.filter(a => inRange(a, monday, end));
  const prev = state.attempts.filter(a => inRange(a, prevMon, monday));
  const sessions = state.sessions.filter(s => { const d = localDay(s.startedAt); return d >= monday && d < end; });
  const days = new Set(sessions.map(s => localDay(s.startedAt))).size;
  const bySkill = SKILL_IDS.map(id => ({ id, now: accuracy(cur.filter(a => a.skill === id)), before: accuracy(prev.filter(a => a.skill === id)), n: cur.filter(a => a.skill === id).length }));
  const tried = bySkill.filter(x => x.n >= 3 && x.now !== null);
  const best = tried.length ? tried.reduce((a, b) => ((b.now! - (b.before ?? b.now!)) > (a.now! - (a.before ?? a.now!)) ? b : a)) : null;
  const worst = tried.length ? tried.reduce((a, b) => (b.now! < a.now! ? b : a)) : null;
  return { monday, cur, prev, sessions, days, acc: accuracy(cur), prevAcc: accuracy(prev), bySkill, best, worst,
    medianMs: median(cur.filter(a => isRight(a.result)).map(a => a.ms)) };
}

import type { SkillId } from '../types';

export interface SkillMeta {
  id: SkillId;
  name: string;
  glyph: string;
  levels: string[]; // level n is levels[n-1]
}

/**
 * Levels follow the pace of Adrian's practice chat: each level changes ONE thing.
 * Moving up is always his choice (a step-up offer he accepts), and a new level is phased in
 * a few questions at a time.
 */
export const SKILLS: SkillMeta[] = [
  { id: 'mul', name: 'Multiply', glyph: '×', levels: [
    'Teens × 12 (like 14 × 12)',
    'Teens × teens (like 17 × 14)',
    'Low 20s × teens (like 21 × 13)',
    '23–25 × teens (like 24 × 16)',
    '26–29 × teens (like 27 × 14)',
    '×11 and ×25 tricks (like 34 × 11, 18 × 25)',
    '20s × 20s (like 23 × 26)',
    '30s × teens (like 34 × 16)',
    '30s × 20s (like 34 × 23)',
    'Bigger: 250 × 18, 3-digit × 1-digit'] },
  { id: 'pct', name: 'Percent of', glyph: '%', levels: [
    '10%, 20% and 50%',
    '15% and 25%',
    '30% and 40%',
    '12%',
    'Odd percentages (18%, 22%, 35%)'] },
  { id: 'chg', name: '% change', glyph: '±%', levels: [
    'New value after 10/20/25/50%',
    '% increase between two numbers',
    '% increase or decrease',
    'New value after 15/30/40%',
    'New value after an odd % (like −18%)',
    'Less round % changes (like 400 → 460)'] },
  { id: 'fx', name: 'Dollars', glyph: '£$', levels: [
    '£100s → $',
    '£30–£95 → $, and $100s → £',
    '£110–£190 → $, and $150–$950 → £',
    'Adds € → £',
    'Less round amounts both ways'] },
  { id: 'toman', name: 'Toman', glyph: 'T', levels: [
    'Round £ → Toman (£10, £100, £200)',
    '£25–£95 → Toman',
    '£100–£300 → Toman',
    'Toman → £',
    'Closer rate (nearest 10,000), £ → Toman',
    'Closer rate, both ways',
    'Exact rate, odd amounts'] },
  { id: 'two', name: 'Two-step', glyph: '2×', levels: [
    '£ grows by 15/20/25%, then → $',
    '£ grows or drops, then → $',
    '$ grows or drops, then → £',
    'Adds € → £ and £ → Toman',
    'Odd percentages, then convert'] },
  { id: 'div', name: 'Divide', glyph: '÷', levels: [
    'Times-table division (like 45 ÷ 9)',
    '2-digit answers (like 84 ÷ 6)',
    '3-digit ÷ 12 (like 936 ÷ 12)',
    'Estimate (like 4,870 ÷ 12)'] },
];

export const SKILL_IDS: SkillId[] = SKILLS.map(s => s.id);
export const skillMeta = (id: SkillId) => SKILLS.find(s => s.id === id)!;
export const maxLevel = (id: SkillId) => skillMeta(id).levels.length;

/** Where the practice chat had got to by session 22 */
export const START_LEVELS: Record<SkillId, number> = { mul: 3, pct: 2, chg: 3, fx: 2, toman: 2, two: 1, div: 2 };

/** Toman rate rounding per Toman level: rounder rates at the lower levels keep the multiplying simple */
export const TOMAN_STEP = [100000, 50000, 50000, 50000, 10000, 10000, 1000];
export const tomanStep = (level: number) => TOMAN_STEP[Math.max(1, Math.min(TOMAN_STEP.length, level)) - 1];

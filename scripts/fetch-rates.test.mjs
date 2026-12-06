import { describe, expect, it } from 'vitest';
import { parsePoundBazar } from './fetch-rates.mjs';

describe('PoundBazar parser', () => {
  it('reads the newest base rate, with &nbsp;, tags and Persian digits', () => {
    const html = `<div class="tgme_widget_message_text">درخواست فروش 40 پوند بر روی نرخ&nbsp;پایه&nbsp;365،000 تومان به ازای هر پوند</div><time datetime="2026-12-06T12:13:00+00:00">12:13</time>
      <div class="tgme_widget_message_text">درخواست فروش 400 پوند بر روی نرخ&nbsp;پایه&nbsp;<b>۳۷۱،۰۰۰</b> تومان به ازای هر پوند</div><a><time datetime="2026-12-06T14:12:51+00:00" class="time">14:12</time></a>`;
    expect(parsePoundBazar(html)).toEqual({ gbpToman: 371000, tomanAt: '2026-12-06T14:12:51.000Z' });
  });
  it('returns null when nothing sensible is found', () => {
    expect(parsePoundBazar('<div>no rate here</div>')).toBe(null);
    expect(parsePoundBazar('نرخ پایه 12 تومان')).toBe(null);
  });
});

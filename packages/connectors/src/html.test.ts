import { describe, expect, it } from 'vitest';
import { loadHtml } from './html';

describe('HTML reader (S-11: replaces cheerio and its vulnerable parsers)', () => {
  it('reads a table the way a browser does, adding the <tbody> the page left out', () => {
    const $ = loadHtml('<table><tr><td>GEM/2026/B/1</td></tr></table>');
    expect($('table > tbody > tr > td').text()).toBe('GEM/2026/B/1');
  });

  it('closes tags the page left open (a new <li> ends the last) and decodes entities and Hindi text', () => {
    const $ = loadHtml('<ul><li class=buyer>Pune &amp; Mumbai<li><p>ई-निविदा</ul>');
    expect($('.buyer').first().text()).toBe('Pune & Mumbai');
    expect($('p').text()).toBe('ई-निविदा');
  });

  it('finds only inside the element, never the element itself, and each match once', () => {
    const $ = loadHtml('<div class=a><div class=a><span>x</span></div></div>');
    const outer = $('div.a').first();
    expect(outer.find('div.a').length).toBe(1);
    expect($('div.a').find('span').length).toBe(1);
  });

  it('gives undefined for a missing attribute or an empty selection, never an empty string', () => {
    const $ = loadHtml('<a href="/bid/1" data-total="">GEM/1</a>');
    expect($('a').attr('href')).toBe('/bid/1');
    expect($('a').attr('data-total')).toBe('');
    expect($('a').attr('title')).toBeUndefined();
    expect($('.missing').attr('href')).toBeUndefined();
    expect($('.missing').text()).toBe('');
  });

  it('wraps an element already found, filters, maps, and stops each() on false', () => {
    const $ = loadHtml('<ul><li>1</li><li>2</li><li>3</li></ul>');
    const items = $('li');
    expect(items.filter((_, el) => $(el).text() !== '2').map((_, el) => $(el).text())).toEqual(['1', '3']);
    const seen: number[] = [];
    items.each((i) => (seen.push(i), i < 1));
    expect(seen).toEqual([0, 1]);
  });
});

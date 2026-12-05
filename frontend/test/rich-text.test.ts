import { describe, expect, it } from 'vitest';
import {
  clearFormatting,
  plainText,
  renderRich,
  richParagraphs,
  wrapSelection,
} from '../src/lib/rich-text.ts';

describe('renderRich', () => {
  it('turns the known tags into fixed elements', () => {
    expect(renderRich('[b]Смело[/b] и [i]нежно[/i]')).toBe(
      '<strong class="rt-b">Смело</strong> и <em class="rt-i">нежно</em>',
    );
    expect(
      renderRich('[accent]а[/accent][serif]б[/serif][sans]в[/sans][big]г[/big][small]д[/small]'),
    ).toBe(
      '<span class="rt-accent">а</span><span class="rt-serif">б</span><span class="rt-sans">в</span>' +
        '<span class="rt-big">г</span><span class="rt-small">д</span>',
    );
  });

  it('escapes everything else, also inside tags', () => {
    expect(renderRich('[b]<img src=x onerror="a()">[/b] & \'')).toBe(
      '<strong class="rt-b">&lt;img src=x onerror=&quot;a()&quot;&gt;</strong> &amp; &#39;',
    );
    expect(renderRich('[script]x[/script] [B]y[/B]')).toBe('[script]x[/script] [B]y[/B]');
  });

  it('repairs broken nesting, drops stray closing tags and closes open ones', () => {
    expect(renderRich('[b][i]а[/b]б[/i]')).toBe(
      '<strong class="rt-b"><em class="rt-i">а</em></strong><em class="rt-i">б</em>',
    );
    expect(renderRich('а[/b]б')).toBe('аб');
    expect(renderRich('[b]без край')).toBe('<strong class="rt-b">без край</strong>');
  });

  it('keeps line breaks', () => {
    expect(renderRich('ред 1\nред 2')).toBe('ред 1<br />ред 2');
  });
});

describe('richParagraphs and plainText', () => {
  it('splits paragraphs on empty lines', () => {
    expect(richParagraphs('[b]А[/b]\nб\n\n\nВ')).toBe(
      '<p><strong class="rt-b">А</strong><br />б</p><p>В</p>',
    );
    expect(richParagraphs('  ')).toBe('');
  });

  it('strips the tags for structured data', () => {
    expect(plainText('Почти [b]не[/b] [x]боли[/x].')).toBe('Почти не [x]боли[/x].');
  });
});

describe('toolbar edits', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(wrapSelection('Здравей свят', 8, 12, 'b')).toEqual({
      value: 'Здравей [b]свят[/b]',
      start: 11,
      end: 15,
    });
  });

  it('keeps spaces of a double-clicked word outside the tags', () => {
    expect(wrapSelection('една дума тук', 5, 10, 'i').value).toBe('една [i]дума[/i] тук');
  });

  it('inserts an empty pair at the cursor', () => {
    expect(wrapSelection('аб', 1, 1, 'accent')).toEqual({
      value: 'а[accent][/accent]б',
      start: 9,
      end: 9,
    });
  });

  it('clears the formatting of the selection, or of everything', () => {
    expect(clearFormatting('[b]а[/b] [i]б[/i]', 0, 8).value).toBe('а [i]б[/i]');
    expect(clearFormatting('[b]а[/b] [i]б[/i]', 3, 3).value).toBe('а б');
  });
});

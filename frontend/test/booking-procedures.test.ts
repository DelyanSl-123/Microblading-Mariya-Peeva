import { expect, it } from 'vitest';
import { applySiteContent } from '../src/modules/site-content.ts';
import {
  DEFAULT_CONTENT,
  renderProcedureOptions,
  type Procedure,
  type SiteContent,
} from '../src/lib/site-content.ts';

const PROCEDURES: Procedure[] = [
  { name: 'Lash Filler', category: 'lashes' },
  { name: 'Косъм <по> косъм', category: 'brows' },
];

it('the procedures are grouped, escaped and start with "not decided"', () =>
  expect(renderProcedureOptions(PROCEDURES)).toBe(
    '<option value="">Още не знам</option>' +
      '<optgroup label="Вежди"><option value="Косъм &lt;по&gt; косъм">Косъм &lt;по&gt; косъм</option></optgroup>' +
      '<optgroup label="Мигли"><option value="Lash Filler">Lash Filler</option></optgroup>',
  ));

it('a change in the admin keeps the choice while the procedure is still there', () => {
  document.body.innerHTML = `<div data-content-section="procedure-options">
    <select data-content="procedure-options"></select></div>`;
  const select = document.querySelector('select')!;
  const show = (procedures: Procedure[]) => {
    const content: SiteContent = { ...DEFAULT_CONTENT, procedures };
    applySiteContent(document, content, { assetBase: '/', supabaseUrl: null });
  };
  show(PROCEDURES);
  select.value = 'Lash Filler';
  show([...PROCEDURES, { name: 'Ретуш', category: 'brows' }]);
  expect(select.options).toHaveLength(4);
  expect(select.value).toBe('Lash Filler');
  show(PROCEDURES.slice(1));
  expect(select.selectedIndex).toBe(0);
  show([]);
  expect(select.parentElement!.hidden).toBe(true);
});

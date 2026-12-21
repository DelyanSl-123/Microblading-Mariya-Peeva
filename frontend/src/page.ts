// Shared entry for secondary pages (privacy, 404): styles + theme toggle only.
import '@fontsource/bona-nova/cyrillic-400.css';
import '@fontsource/bona-nova/latin-400.css';
import '@fontsource/bona-nova/cyrillic-400-italic.css';
import '@fontsource/bona-nova/latin-400-italic.css';
import '@fontsource/ysabeau-office/cyrillic-400.css';
import '@fontsource/ysabeau-office/latin-400.css';
import '@fontsource/ysabeau-office/cyrillic-600.css';
import '@fontsource/ysabeau-office/latin-600.css';
import '@fontsource/ysabeau-office/cyrillic-700.css';
import '@fontsource/ysabeau-office/latin-700.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/sections.css';
import './styles/page.css';
import { initTheme } from './modules/theme.ts';
import { initConsentReset } from './modules/consent-banner.ts';

initTheme();
initConsentReset();

// Only on the "not found" page: a procedure newer than the last build (see the module).
if (document.querySelector('[data-not-found]')) {
  void import('./modules/procedure-redirect.ts').then((m) => m.redirectMissingProcedure());
}

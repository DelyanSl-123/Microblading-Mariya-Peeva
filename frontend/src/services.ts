// Procedures page (services.html): the same header and footer as the home page, and the price
// list split into the tabs Вежди / Мигли / Премахване на стар пигмент.
import '@fontsource/bona-nova/cyrillic-400.css';
import '@fontsource/bona-nova/latin-400.css';
import '@fontsource/ysabeau-office/cyrillic-400.css';
import '@fontsource/ysabeau-office/latin-400.css';
import '@fontsource/ysabeau-office/cyrillic-500.css';
import '@fontsource/ysabeau-office/latin-500.css';
import '@fontsource/ysabeau-office/cyrillic-600.css';
import '@fontsource/ysabeau-office/latin-600.css';
import '@fontsource/ysabeau-office/cyrillic-700.css';
import '@fontsource/ysabeau-office/latin-700.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/sections.css';

import { initTheme } from './modules/theme.ts';
import { initNav } from './modules/nav.ts';
import { initSiteContent } from './modules/site-content.ts';
import { initAdminLink } from './modules/admin-link.ts';
import { initProcedureTabs } from './modules/procedure-tabs.ts';
import { initBaCarousel } from './modules/ba-carousel.ts';

initTheme();
initNav();
initProcedureTabs();
initBaCarousel();
// The admin's latest procedures replace the built ones: wire up their photo carousels.
document.addEventListener('content:change', () => initBaCarousel());
void initSiteContent();
void initAdminLink();

const year = document.querySelector('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());

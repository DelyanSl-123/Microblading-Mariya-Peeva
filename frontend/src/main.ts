import '@fontsource/bona-nova/cyrillic-400.css';
import '@fontsource/bona-nova/latin-400.css';
import '@fontsource/bona-nova/cyrillic-400-italic.css';
import '@fontsource/bona-nova/latin-400-italic.css';
import '@fontsource/bona-nova/cyrillic-700.css';
import '@fontsource/bona-nova/latin-700.css';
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
import { initCompare } from './modules/compare.ts';
import { initCarousels } from './modules/carousel.ts';
import { initFilter } from './modules/filter.ts';
import { initPricelist } from './modules/pricelist.ts';
import { initBooking } from './modules/booking.ts';
import { initStickyCta } from './modules/sticky.ts';

initTheme();
initNav();
initCompare();
const refreshCarousels = initCarousels();
initFilter(document, () => refreshCarousels.forEach((fn) => fn()));
initPricelist();
const booking = initBooking();
initStickyCta(booking);

const year = document.querySelector('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());

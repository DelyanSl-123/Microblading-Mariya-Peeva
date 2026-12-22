import '@fontsource/bona-nova/cyrillic-400.css';
import '@fontsource/bona-nova/latin-400.css';
import '@fontsource/bona-nova/cyrillic-400-italic.css';
import '@fontsource/bona-nova/latin-400-italic.css';
import '@fontsource/bona-nova/cyrillic-700.css';
import '@fontsource/bona-nova/latin-700.css';
import '@fontsource/ysabeau-office/cyrillic-400.css';
import '@fontsource/ysabeau-office/latin-400.css';
// Italic text the admin formats (only downloaded when such text is on the page).
import '@fontsource/ysabeau-office/cyrillic-400-italic.css';
import '@fontsource/ysabeau-office/latin-400-italic.css';
import '@fontsource/ysabeau-office/cyrillic-500.css';
import '@fontsource/ysabeau-office/latin-500.css';
import '@fontsource/ysabeau-office/cyrillic-600.css';
import '@fontsource/ysabeau-office/latin-600.css';
import '@fontsource/ysabeau-office/cyrillic-700.css';
import '@fontsource/ysabeau-office/latin-700.css';
import './fonts.ts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/sections.css';
import './styles/auth.css';
import './styles/home-fonts.css';

import { initTheme } from './modules/theme.ts';
import { initNav } from './modules/nav.ts';
import { initBaCarousel } from './modules/ba-carousel.ts';
import { initSiteContent } from './modules/site-content.ts';
import { initAdminLink } from './modules/admin-link.ts';
import { initReviewDates, initReviewMore } from './modules/review-dates.ts';
import { initWorkCalendar } from './modules/work-calendar.ts';
import { initStickyCta } from './modules/sticky.ts';
import { initFitTitle } from './modules/fit-title.ts';
import { initExperience } from './modules/experience.ts';
import { initHeroVideo } from './modules/hero-video.ts';
import { initMapEmbed } from './modules/map-embed.ts';
import { initConsentBanner } from './modules/consent-banner.ts';

initTheme();
initNav();
initBaCarousel();
void initSiteContent();
void initAdminLink();
initReviewDates();
initReviewMore();
// The admin's latest reviews replace the built ones: refresh their dates and "Прочети още".
document.addEventListener('content:change', (e) => {
  if ((e.target as HTMLElement).id !== 'reviews-list') return;
  initReviewDates();
  initReviewMore();
});
void initWorkCalendar();
initStickyCta();
initExperience();
initFitTitle();
initHeroVideo();
initMapEmbed();
initConsentBanner();

const year = document.querySelector('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());

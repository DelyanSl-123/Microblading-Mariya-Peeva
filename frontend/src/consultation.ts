// Free consultation page (consultation.html): the form that sends a photo and a phone number.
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
import { initAdminLink } from './modules/admin-link.ts';
import { initConsultationForm } from './modules/consultation-form.ts';

initTheme();
initNav();
initConsultationForm();
void initAdminLink();

const year = document.querySelector('[data-year]');
if (year) year.textContent = String(new Date().getFullYear());

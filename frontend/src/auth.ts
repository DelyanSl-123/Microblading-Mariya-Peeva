// Entry for the admin pages: login and the work-day page (account.html).
// <body data-auth-page="…"> picks the controller. The Supabase SDK is loaded lazily.
import '@fontsource/bona-nova/cyrillic-400.css';
import '@fontsource/bona-nova/latin-400.css';
import '@fontsource/bona-nova/cyrillic-400-italic.css';
import '@fontsource/bona-nova/latin-400-italic.css';
import '@fontsource/bona-nova/cyrillic-700.css';
import '@fontsource/bona-nova/latin-700.css';
import '@fontsource/ysabeau-office/cyrillic-400.css';
import '@fontsource/ysabeau-office/latin-400.css';
// Format preview in the admin editors (bold / italic text).
import '@fontsource/ysabeau-office/cyrillic-400-italic.css';
import '@fontsource/ysabeau-office/latin-400-italic.css';
import '@fontsource/ysabeau-office/cyrillic-600.css';
import '@fontsource/ysabeau-office/latin-600.css';
import '@fontsource/ysabeau-office/cyrillic-700.css';
import '@fontsource/ysabeau-office/latin-700.css';
import './fonts.ts';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/sections.css';
import './styles/page.css';
import './styles/auth.css';
import './styles/home-fonts.css';
import { initTheme } from './modules/theme.ts';
import { initAuthPage, type AuthPage } from './modules/auth-pages.ts';

initTheme();
const page = document.body.dataset.authPage as AuthPage | undefined;
if (page) void initAuthPage(page);

// Entry for the gift voucher pages: buy (gift.html) and view (voucher.html).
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
import './styles/auth.css';
import './styles/gift.css';
import { initTheme } from './modules/theme.ts';
import { initGiftBuy } from './modules/gift-buy.ts';
import { initGiftView } from './modules/gift-view.ts';

initTheme();
if (document.body.dataset.giftPage === 'buy') initGiftBuy();
else if (document.body.dataset.giftPage === 'view') void initGiftView();

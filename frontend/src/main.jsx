import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { SessionProvider } from './session';
import { CategoriesProvider } from './categories';
import { ModalProvider, ToastProvider } from './ui';
import './styles.css';
import './design.css';

// App dùng HashRouter; cổng thanh toán (VNPay) và link ngoài trỏ vào đường dẫn thật
// như /payment/vnpay-return?vnp_..., nên chuyển sang /#/... trước khi render.
const { pathname, search, hash } = window.location;
if (pathname !== '/' && !hash) {
  window.history.replaceState(null, '', '/#' + pathname + search);
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HashRouter>
      <SessionProvider>
        <CategoriesProvider>
          <ToastProvider>
            <ModalProvider>
              <App />
            </ModalProvider>
          </ToastProvider>
        </CategoriesProvider>
      </SessionProvider>
    </HashRouter>
  </StrictMode>,
);

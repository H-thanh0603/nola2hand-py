"""Run with Vite on port 5173: python3 frontend/tests/test_promo_checkout_ui.py.

Uses the locally installed Playwright and Chrome; intercepts every API request.
"""
import json
import re
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


LISTING = {
    'id': 101, 'title': 'Sản phẩm kiểm tra khuyến mãi', 'sellerId': 2,
    'description': 'Dữ liệu thử trên trình duyệt.', 'price': 200000,
    'status': 'ACTIVE', 'isFree': False, 'condition': 'USED_GOOD', 'images': [],
    'seller': {'id': 2, 'fullName': 'Người bán QA'},
    'category': {'slug': 'laptop', 'name': 'Laptop'}, 'specifications': {},
}
OFFER = {
    'id': 301, 'listingId': 101, 'listing': LISTING, 'buyerId': 1,
    'status': 'ACCEPTED', 'offeredPrice': 150000, 'expiresAt': '2099-01-01T00:00:00Z',
}


def check_checkout(browser, width):
    context = browser.new_context(viewport={'width': width, 'height': 900})
    context.add_init_script("""
        localStorage.setItem('nola_token', 'qa-token');
        localStorage.setItem('nola_user', JSON.stringify({
            id: 1, fullName: 'Người mua QA', phone: '0987654321', roles: ['BUYER']
        }));
    """)
    page = context.new_page()
    errors, validations, orders = [], [], []
    state = {'cart_count': 1}
    page.on('pageerror', lambda error: errors.append(str(error)))

    def handle(route):
        request = route.request
        path = urlparse(request.url).path.removeprefix('/api/v1')
        status, body = 200, {}
        if path == '/listings/101':
            body = LISTING
        elif path == '/categories' or path.endswith('/price-history'):
            body = []
        elif path.endswith('/related'):
            body = {'items': []}
        elif path == '/notifications':
            body = {'data': [], 'meta': {'total': 0}}
        elif path == '/cart':
            body = {'items': [
                {'id': i + 1, 'listingId': 101 + i, 'listing': {**LISTING, 'id': 101 + i}}
                for i in range(state['cart_count'])
            ], 'count': state['cart_count'], 'total': 200000 * state['cart_count']}
        elif path == '/offers/mine':
            body = {'data': [OFFER], 'meta': {'page': 1, 'total': 1, 'totalPages': 1}}
        elif path == '/reviews/listings/101':
            body = {'data': [], 'meta': {'page': 1, 'total': 0, 'totalPages': 0}}
        elif path == '/reviews/listings/101/summary':
            body = {'totalReviews': 0}
        elif path == '/promos/validate':
            payload = request.post_data_json
            validations.append(payload)
            if payload['code'] in ('GIAM15', 'MAX'):
                body = {
                    'valid': True, 'promo': {'name': 'Mã kiểm tra', 'code': payload['code']},
                    'discount': round(payload['orderAmount'] * 0.15) if payload['code'] == 'GIAM15' else 999999,
                }
            else:
                status, body = 400, {'message': 'Mã không hợp lệ hoặc đã hết hạn'}
        elif path == '/orders' and request.method == 'POST':
            orders.append(request.post_data_json)
            status, body = 400, {'message': 'QA: giữ biểu mẫu để kiểm tra yêu cầu đặt hàng'}
        route.fulfill(status=status, content_type='application/json', body=json.dumps(body))

    page.route('**/api/v1/**', handle)
    cases = (
        ('listing/101', 'Mua ngay', 200000),
        ('cart', '💳 Đặt hàng (1 món)', 200000),
        ('offers', '🛒 Mua với giá này', 150000),
    )
    for path, button, amount in cases:
        page.goto('http://127.0.0.1:5173/#/' + path)
        page.get_by_role('button', name=button, exact=True).click()
        dialog = page.get_by_role('dialog')
        fields = dialog.locator('input')
        for index, value in enumerate(('Người mua QA', '0987654321', '123 Đường QA, TP.HCM')):
            fields.nth(index).fill(value)
        code = dialog.get_by_label('Mã khuyến mãi', exact=True)
        submit = dialog.get_by_role('button', name=re.compile('^(Tạo đơn hàng|Xác nhận đặt hàng)$'))
        apply = dialog.get_by_role('button', name='Áp dụng', exact=True)
        expect(code).to_be_visible()
        expect(submit).to_be_enabled()

        code.fill('SAI_MA')
        expect(submit).to_be_disabled()
        apply.click()
        expect(dialog.get_by_text('Mã không hợp lệ hoặc đã hết hạn', exact=True)).to_be_visible()
        expect(submit).to_be_disabled()

        code.fill(' GIAM15 ')
        apply.click()
        saving = '30.000' if amount == 200000 else '22.500'
        expect(dialog.get_by_text(re.compile('Mã kiểm tra · giảm ' + re.escape(saving)))).to_be_visible()
        expect(submit).to_be_enabled()
        assert validations[-1] == {'code': 'GIAM15', 'orderAmount': amount}

        code.fill('MAX')
        expect(submit).to_be_disabled()
        expect(dialog.get_by_text(re.compile('Mã kiểm tra · giảm'))).to_have_count(0)
        apply.click()
        cap = '200.000' if amount == 200000 else '150.000'
        expect(dialog.get_by_text(re.compile('Mã kiểm tra · giảm ' + re.escape(cap)))).to_be_visible()

        code.fill(' GIAM15 ')
        apply.click()
        expect(submit).to_be_enabled()
        submit.click()
        expect(page.get_by_text('QA: giữ biểu mẫu để kiểm tra yêu cầu đặt hàng', exact=False)).to_be_visible()
        assert orders[-1]['promoCode'] == 'GIAM15'
        assert orders[-1]['listingId'] == 101
        assert orders[-1].get('offerId') == (301 if path == 'offers' else None)
        expect(fields.nth(2)).to_have_value('123 Đường QA, TP.HCM')
        code.fill('')
        expect(submit).to_be_enabled()
        submit.click()
        expect(submit).to_be_enabled()
        assert 'promoCode' not in orders[-1]
        assert not errors, errors
        page.keyboard.press('Escape')
        expect(dialog).not_to_be_visible()
        print(f'PASS {width}px: {path}; valid/invalid/edited/cleared code, discount cap, request payload', flush=True)

    page.goto('http://127.0.0.1:5173/#/cart')
    page.get_by_label('Mã khuyến mãi', exact=True).fill('GIAM15')
    page.get_by_role('button', name='Áp dụng', exact=True).click()
    expect(page.get_by_text(re.compile('Mã kiểm tra · giảm 30.000'))).to_be_visible()
    page.get_by_role('button', name='💳 Đặt hàng (1 món)', exact=True).click()
    dialog = page.get_by_role('dialog')
    expect(dialog.get_by_label('Mã khuyến mãi', exact=True)).to_have_value('GIAM15')
    expect(dialog.get_by_text(re.compile('Mã kiểm tra · giảm 30.000'))).to_be_visible()

    state['cart_count'] = 2
    page.reload()
    expect(page.get_by_label('Mã khuyến mãi', exact=True)).to_be_disabled()
    page.get_by_role('button', name='💳 Đặt hàng (2 món)', exact=True).click()
    dialog = page.get_by_role('dialog')
    expect(dialog.get_by_label('Mã khuyến mãi', exact=True)).to_be_disabled()
    expect(dialog.get_by_text('Mã chỉ áp dụng khi đặt 1 món.', exact=True)).to_be_visible()
    assert not errors, errors
    print(f'PASS {width}px: cart preserves applied code; multiple-item restriction preserved; no JS errors', flush=True)
    context.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path='/usr/bin/google-chrome-stable', headless=True, args=['--no-sandbox'],
        )
        for width in (1280, 390):
            check_checkout(browser, width)
        browser.close()
    print('All API calls were mocked; no real orders or payments were created.')

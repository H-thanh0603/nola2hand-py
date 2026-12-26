"""Thống kê theo danh mục trên SQLite riêng, không đụng DB dùng chung."""
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.db import get_db
from app.deps import CurrentUser, current_user
from app.errors import ApiError, api_error_handler
from app.routers.finance import router

PATH = '/finance/charts/revenue-by-category'


@pytest.fixture
def category_client():
    engine = create_engine('sqlite://', poolclass=StaticPool, connect_args={'check_same_thread': False})
    with engine.begin() as db:
        for sql in (
            'CREATE TABLE "Category" (id INTEGER PRIMARY KEY, name TEXT)',
            'CREATE TABLE "Listing" (id INTEGER PRIMARY KEY, "categoryId" INTEGER)',
            'CREATE TABLE "Order" (code TEXT UNIQUE, "listingId" INTEGER)',
            'CREATE TABLE "WalletTransaction" (amount INTEGER, reference TEXT, "createdAt" DATETIME, status TEXT, type TEXT)',
            "INSERT INTO \"Category\" VALUES (1, 'Laptop'), (2, 'Điện thoại')",
            'INSERT INTO "Listing" VALUES (1, 1), (2, 2), (3, NULL)',
            "INSERT INTO \"Order\" VALUES ('ORDER-1', 1), ('ORDER-2', 2), ('ORDER-3', 3)",
        ):
            db.execute(text(sql))
        rows = [
            (-60000, 'ORDER-1', '2026-01-10 00:00:00.000000', 'SUCCESS', 'PLATFORM_FEE'),
            (-5000, 'ORDER-1', '2026-01-10 23:59:59.999000', 'SUCCESS', 'PLATFORM_FEE'),
            (-30000, 'ORDER-2', '2026-01-10 12:00:00.000000', 'SUCCESS', 'PLATFORM_FEE'),
            (-10000, 'ORDER-3', '2026-01-10 12:00:00.000000', 'SUCCESS', 'PLATFORM_FEE'),
            (-900000, 'ORDER-1', '2026-01-10 12:00:00.000000', 'FAILED', 'PLATFORM_FEE'),
            (-900000, 'ORDER-1', '2026-01-10 12:00:00.000000', 'PENDING', 'PLATFORM_FEE'),
            (1000000, 'ORDER-1', '2026-01-10 12:00:00.000000', 'SUCCESS', 'ORDER_INCOME'),
            (20000, 'ORDER-1', '2026-01-10 12:00:00.000000', 'SUCCESS', 'PLATFORM_FEE'),
            (-1000, 'WITHDRAW-1', '2026-01-10 12:00:00.000000', 'SUCCESS', 'PLATFORM_FEE'),
            (-5000, 'ORDER-1', '2026-01-09 23:59:59.000000', 'SUCCESS', 'PLATFORM_FEE'),
            (-5000, 'ORDER-1', '2026-01-11 00:00:00.000000', 'SUCCESS', 'PLATFORM_FEE'),
        ]
        db.execute(text('INSERT INTO "WalletTransaction" VALUES (:amount, :reference, :created, :status, :type)'),
                   [dict(zip(('amount', 'reference', 'created', 'status', 'type'), row)) for row in rows])
    app = FastAPI()
    app.add_exception_handler(ApiError, api_error_handler)
    app.include_router(router, prefix='/finance')
    app.dependency_overrides[current_user] = lambda: CurrentUser(id=1, roles=['ADMIN_FINANCE'])

    def test_db():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_db] = test_db
    with TestClient(app) as client:
        yield client
    engine.dispose()


def test_category_revenue_counts_only_collected_order_fees_in_range(category_client):
    response = category_client.get(PATH, params={'from': '2026-01-10', 'to': '2026-01-10'})
    assert response.status_code == 200, response.text
    assert response.json()['data'] == [
        {'categoryId': 1, 'category': 'Laptop', 'revenue': 65000},
        {'categoryId': 2, 'category': 'Điện thoại', 'revenue': 30000},
        {'categoryId': None, 'category': 'Chưa phân loại', 'revenue': 10000},
    ]


def test_category_revenue_empty_range(category_client):
    assert category_client.get(PATH, params={'from': '2026-01-12', 'to': '2026-01-12'}).json() == {'data': []}


@pytest.mark.parametrize('start,end', [('bad', '2026-01-10'), ('2026-02-30', '2026-03-01'), ('2026-01-11', '2026-01-10')])
def test_category_revenue_rejects_invalid_dates(category_client, start, end):
    assert category_client.get(PATH, params={'from': start, 'to': end}).status_code == 400


def test_category_revenue_requires_finance_role(category_client):
    category_client.app.dependency_overrides[current_user] = lambda: CurrentUser(id=2, roles=['ADMIN_CONTENT'])
    assert category_client.get(PATH).status_code == 403

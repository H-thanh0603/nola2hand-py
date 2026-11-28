# AGENTS.md

## Backend (FastAPI, `backend/`)
- Test: `cd backend && .venv/bin/python -m pytest tests -q -p no:warnings` (dùng `python -m`, gọi `pytest` trực tiếp sẽ lỗi `No module named 'app'`).
- Test chạy thẳng vào DB Supabase dùng chung (`backend/.env`), cả bộ mất ~12 phút; chạy riêng file khi có thể.
- Migration: `.venv/bin/alembic upgrade head`. DB dùng chung với nhánh khác: chỉ THÊM bảng/cột, kiểm tra `alembic current` trước.
- Model thêm tay đặt ở `app/models_*.py` rồi import cuối `app/models.py` (file `models.py` sinh tự động).

## Frontend (`frontend/`)
- Build kiểm tra: `cd frontend && npm run build`.

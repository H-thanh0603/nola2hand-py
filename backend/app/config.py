"""Cấu hình đọc từ .env — dùng chung biến với bản Node."""
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    jwt_secret: str = "dev-only-secret"
    jwt_expires_in: str = "7d"
    port: int = 4000
    node_env: str = "development"
    client_url: str = "http://localhost:5173"
    cors_origins: str = ""
    app_url: str = "http://localhost:4000"
    resend_api_key: str = ""
    mail_from: str = ""
    gmail_user: str = ""
    gmail_app_password: str = ""
    google_client_id: str = ""
    openai_api_key: str = ""
    openai_model: str = ""
    ai_review_analysis: bool = False
    video_agent_url: str = "http://127.0.0.1:48910"
    video_agent_enabled: bool = False
    enable_fake_topup: bool = False
    trust_proxy_headers: bool = False
    vnpay_tmn_code: str = ""
    vnpay_hash_secret: str = ""
    vnpay_url: str = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html"
    vnpay_return_url: str = ""
    sepay_bank_code: str = ""
    sepay_bank_name: str = ""
    sepay_account_number: str = ""
    sepay_account_name: str = ""
    sepay_webhook_secret: str = ""

    @field_validator("database_url")
    @classmethod
    def _strip_prisma_schema(cls, value: str) -> str:
        # Prisma thêm ?schema=public, libpq không hiểu tham số này.
        parts = urlsplit(value)
        query = [(k, v) for k, v in parse_qsl(parts.query) if k != "schema"]
        return urlunsplit(parts._replace(query=urlencode(query)))

    @property
    def allowed_origins(self) -> list[str]:
        if self.cors_origins.strip():
            return [item.strip() for item in self.cors_origins.split(",") if item.strip()]
        return [self.client_url, self.app_url]

    @property
    def vnpay_enabled(self) -> bool:
        return bool(self.vnpay_tmn_code and self.vnpay_hash_secret)

    @property
    def bank_qr_enabled(self) -> bool:
        return all(value.strip() for value in (self.sepay_bank_code, self.sepay_bank_name, self.sepay_account_number, self.sepay_account_name))

    @property
    def sepay_enabled(self) -> bool:
        return self.bank_qr_enabled and len(self.sepay_webhook_secret) >= 32

    @property
    def live_payments_enabled(self) -> bool:
        return self.bank_qr_enabled or (self.vnpay_enabled and urlsplit(self.vnpay_url).hostname != 'sandbox.vnpayment.vn')

    @property
    def is_development(self) -> bool:
        return self.node_env != "production"

    @model_validator(mode="after")
    def _production_safety(self):
        if self.node_env != "production":
            return self
        weak = {"dev-only-secret", "thay-bang-chuoi-bi-mat-cua-ban", ""}
        if self.jwt_secret in weak or len(self.jwt_secret) < 32:
            raise ValueError("JWT_SECRET phải là chuỗi bí mật riêng, dài ít nhất 32 ký tự khi NODE_ENV=production")
        if self.enable_fake_topup:
            raise ValueError("Không được bật ENABLE_FAKE_TOPUP khi NODE_ENV=production")
        return self


settings = Settings()

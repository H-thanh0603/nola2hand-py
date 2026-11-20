"""Công cụ tìm kiếm thông minh (Fuzzy Search & Ranking)."""
import re
import unicodedata
from difflib import SequenceMatcher

# 1. Từ điển đồng nghĩa (không dấu để khớp sau remove_accents)
SYNONYMS = {
    "laptop": [
        "laptop", "may tinh xach tay", "macbook", "notebook",
        "thinkpad", "dell xps", "dell latitude", "dell inspiron",
        "asus rog", "zephyrus", "zenbook", "vivobook", "macbook air", "macbook pro",
    ],
    "dien thoai": [
        "dien thoai", "dtdd", "smartphone", "iphone",
        "samsung galaxy", "galaxy s23", "galaxy s24", "xiaomi", "oppo", "vivo", "realme",
    ],
    "tai nghe": [
        "tai nghe", "headphone", "airpods", "earphone", "earbuds",
        "sony wh", "sony wf", "bose quietcomfort",
    ],
    "ban phim": [
        "ban phim", "keyboard", "phim co", "keycap",
        "keychron", "akko", "aula",
    ],
    "chuot": [
        "chuot", "mouse", "mx master", "gaming mouse", "chuot khong day",
    ],
    "man hinh": [
        "man hinh", "monitor", "ultrasharp", "24 inch", "27 inch", "32 inch",
    ],
    "may tinh bang": [
        "may tinh bang", "tablet", "ipad", "galaxy tab",
    ],
    "may doc sach": [
        "may doc sach", "kindle", "e-reader", "paperwhite", "kobo",
    ],
    "may choi game": [
        "may choi game", "console", "nintendo", "nintendo switch",
        "ps5", "ps4", "playstation", "xbox", "steam deck",
    ],
    "loa": [
        "loa", "speaker", "marshall", "jbl", "bluetooth speaker", "loa bluetooth",
    ],
    "tu lanh": [
        "tu lanh", "fridge", "tu mat",
    ],
    "may anh": [
        "may anh", "camera", "dslr", "mirrorless", "ong kinh",
        "fujifilm", "canon", "nikon", "sony fe", "sony alpha",
    ],
}

# 2. Từ điển Phân loại (không dấu, tránh từ chung chung gây nhiễu chéo giữa các nhóm)
CATEGORY_MAP = {
    "laptop": [
        "macbook", "thinkpad", "dell xps", "dell latitude", "dell inspiron",
        "asus rog", "zephyrus", "zenbook", "vivobook", "laptop", "notebook", "surface",
    ],
    "dien thoai": [
        "iphone", "samsung galaxy", "galaxy s23", "galaxy s24",
        "xiaomi", "oppo", "vivo", "realme", "nokia", "dien thoai",
    ],
    "ban phim": [
        "ban phim", "keyboard", "keycap", "phim co", "aula", "akko", "keychron",
    ],
    "tai nghe": [
        "tai nghe", "airpods", "headphone", "earbuds", "sony wh", "sony wf", "bose",
    ],
    "chuot": [
        "chuot", "mouse", "mx master", "logitech g",
    ],
    "may anh": [
        "may anh", "camera", "canon", "nikon", "fujifilm", "ong kinh", "sony fe", "sony alpha",
    ],
    "may choi game": [
        "nintendo", "nintendo switch", "playstation", "ps5", "ps4",
        "xbox", "steam deck", "may choi game",
    ],
    "may tinh bang": [
        "ipad", "galaxy tab", "tablet", "may tinh bang",
    ],
    "may doc sach": [
        "kindle", "paperwhite", "kobo", "may doc sach",
    ],
    "man hinh": [
        "man hinh", "monitor", "ultrasharp",
    ],
    "loa": [
        "loa", "marshall", "jbl", "speaker",
    ],
}


def remove_accents(text: str) -> str:
    text = unicodedata.normalize("NFD", text)
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    return text.replace("đ", "d").replace("Đ", "D").lower()


def tokenize(text: str) -> list[str]:
    if not text:
        return []
    text = remove_accents(text)
    text = re.sub(r"[^a-z0-9\s]", " ", text)
    words = text.split()
    stop_words = {
        "toi", "minh", "can", "tim", "mua", "ban", "mot", "cai", "chiec",
        "con", "cua", "voi", "va", "hoac", "de", "lam", "gia", "re", "tot",
        "co", "khong", "ai", "dang", "o", "tai",
    }
    return [w for w in words if w not in stop_words and len(w) > 1]


def similarity(a: str, b: str) -> float:
    return SequenceMatcher(None, a, b).ratio()


def _has_whole_term(term: str, text: str) -> bool:
    return bool(re.search(rf"\b{re.escape(term)}\b", text))


def smart_match(query: str, title: str, description: str) -> float:
    if not query:
        return 50.0

    clean_q = remove_accents(query).strip()
    clean_title = remove_accents(title).strip()
    clean_desc = remove_accents(description or "").strip()
    all_text = clean_title + " " + clean_desc

    # 1. Strict Category Intent Guard:
    # Nếu query là tên một nhóm sản phẩm (VD: "dien thoai", "ban phim", "may choi game"),
    # CHỈ khớp các sản phẩm thuộc nhóm đó — trả về 0.0 ngay nếu không khớp để tránh tách lẻ từ.
    for cat_key, cat_brands in CATEGORY_MAP.items():
        if cat_key == clean_q or _has_whole_term(cat_key, clean_q):
            for brand in cat_brands:
                if _has_whole_term(brand, clean_title):
                    return 95.0
                if _has_whole_term(brand, clean_desc):
                    return 80.0
            return 0.0

    # 2. Exact Phrase Match
    if _has_whole_term(clean_q, clean_title):
        return 100.0
    if _has_whole_term(clean_q, clean_desc):
        return 85.0

    # 3. Synonym Mapping (VD: "airpods" -> "tai nghe", "macbook" -> "laptop")
    for syn_key, syn_list in SYNONYMS.items():
        if clean_q == syn_key or clean_q in syn_list:
            for syn in syn_list:
                if _has_whole_term(syn, clean_title):
                    return 90.0
                if _has_whole_term(syn, clean_desc):
                    return 75.0
            return 0.0

    # 4. Token-based & Fuzzy Match cho các từ khóa tự do khác
    q_words = tokenize(query)
    title_words = tokenize(title)
    desc_words = tokenize(description)

    if not q_words:
        return 50.0

    score = 0.0
    max_score = len(q_words) * 100

    for qw in q_words:
        word_score = 0
        for tw in title_words:
            if qw == tw:
                word_score = max(word_score, 100)
            elif qw in tw and len(qw) >= 3:
                word_score = max(word_score, 80)
            elif similarity(qw, tw) > 0.82:
                word_score = max(word_score, 85)
        if word_score < 50:
            for dw in desc_words:
                if qw == dw or (qw in dw and len(qw) >= 3):
                    word_score = max(word_score, 40)
                    break

        score += word_score

    return (score / max_score) * 100
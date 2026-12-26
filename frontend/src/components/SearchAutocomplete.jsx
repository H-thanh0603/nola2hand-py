import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Icon } from '../ui';
import { fmtVND, img, onImgError } from '../utils';
import './search-autocomplete.css';

const fold = (text) => [...text]
  .map((ch) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()[0] || ch)
  .join('');

function Highlight({ text, query }) {
  const needle = fold(query.trim());
  const at = fold(text).indexOf(needle);
  if (at < 0) return <b>{text}</b>;
  return <b>{text.slice(0, at)}<mark>{text.slice(at, at + needle.length)}</mark>{text.slice(at + needle.length)}</b>;
}

export default function SearchAutocomplete({ id, label, value, onChange, categoryId, onSelect, placeholder, className }) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const root = useRef(null);
  const visible = open && value.trim().length >= 2;
  const listId = id + '-suggestions';

  useEffect(() => {
    setSuggestions([]);
    setHighlight(-1);
    setError(false);
    setLoading(visible);
    if (!visible) return;
    let live = true;
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: value.trim().slice(0, 100), limit: 8 });
      if (categoryId) params.set('categoryId', categoryId);
      api('/listings/suggest?' + params, { auth: false })
        .then((data) => { if (live) setSuggestions(data.suggestions || []); })
        .catch(() => { if (live) setError(true); })
        .finally(() => { if (live) setLoading(false); });
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [value, categoryId, visible]);

  useEffect(() => {
    if (highlight >= 0) root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [highlight]);

  function pick(item) {
    setOpen(false);
    onSelect(item);
  }

  function search(event) {
    const form = event.currentTarget.closest('form');
    setOpen(false);
    form?.requestSubmit();
  }

  return (
    <div className="search-autocomplete" ref={root} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <input
        id={id} className={className} aria-label={label} placeholder={placeholder}
        value={value} maxLength={150} autoComplete="off" role="combobox" aria-autocomplete="list"
        aria-expanded={visible} aria-controls={visible ? listId : undefined}
        aria-activedescendant={visible && highlight >= 0 ? `${listId}-${highlight}` : undefined}
        onChange={(event) => { onChange(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !visible) return;
          if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
          else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const length = suggestions.length + 1;
            setHighlight((current) => event.key === 'ArrowDown' ? (current + 1) % length : current <= 0 ? length - 1 : current - 1);
          } else if (event.key === 'Enter') {
            event.preventDefault();
            if (suggestions[highlight]) pick(suggestions[highlight]);
            else search(event);
          }
        }}
      />
      {visible && (
        <div className="search-suggest">
          {loading && <p className="suggest-status" role="status">Đang tìm gợi ý…</p>}
          {error && <p className="suggest-status" role="status">Chưa tải được gợi ý. Bạn vẫn có thể tìm kiếm.</p>}
          {!loading && !error && !suggestions.length && <p className="suggest-status" role="status">Không có gợi ý phù hợp.</p>}
          <div id={listId} role="listbox" aria-label="Gợi ý tìm kiếm">
            {suggestions.map((item, index) => (
              <button
                key={item.type + (item.listingId || item.categoryId)} type="button" role="option" tabIndex={-1}
                id={`${listId}-${index}`} aria-selected={index === highlight} className={index === highlight ? 'on' : ''}
                onMouseDown={(event) => event.preventDefault()} onClick={() => pick(item)}
              >
                {item.type === 'category' ? <span className="suggest-ico"><Icon name="grid" /></span> : <img src={img(item.image)} alt="" onError={onImgError} />}
                <span><Highlight text={item.text} query={value} /><span>{item.type === 'category' ? 'Loại sản phẩm' : item.isFree ? 'Cho tặng 0đ' : fmtVND(item.price)}</span></span>
              </button>
            ))}
            <button type="button" role="option" tabIndex={-1} id={`${listId}-${suggestions.length}`}
              aria-selected={highlight === suggestions.length} className={highlight === suggestions.length ? 'on' : ''}
              onMouseDown={(event) => event.preventDefault()} onClick={search}>
              <Icon name="search" /> Xem kết quả cho “{value.trim()}”
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

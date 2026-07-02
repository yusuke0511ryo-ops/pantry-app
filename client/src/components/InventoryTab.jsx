import { useState } from 'react';

const CATEGORIES = ['全て', '野菜・果物', '肉・魚・卵', '乳製品', '調味料', '穀物・パン', '飲み物', 'その他'];
const CATEGORY_COLORS = {
  '野菜・果物': '#34C759',
  '肉・魚・卵': '#FF6B6B',
  '乳製品':     '#FFD93D',
  '調味料':     '#FF9500',
  '穀物・パン': '#C69C6D',
  '飲み物':     '#5BC0EB',
  'その他':     '#8E8E93',
};
const UNITS = ['個', '本', '袋', '枚', 'パック', 'g', 'kg', 'ml', 'L', '束', '缶', '箱', '大さじ', '小さじ'];
const CATS  = ['野菜・果物', '肉・魚・卵', '乳製品', '調味料', '穀物・パン', '飲み物', 'その他'];

export default function InventoryTab({ inventory, onRefresh }) {
  const [search, setSearch]       = useState('');
  const [activeCat, setActiveCat] = useState('全て');
  const [modal, setModal]         = useState(null); // null | 'add' | item-object
  const [toast, setToast]         = useState(null);

  const showToast = msg => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const filtered = inventory.filter(item => {
    const q = search.toLowerCase();
    return (
      item.name.toLowerCase().includes(q) &&
      (activeCat === '全て' || item.category === activeCat)
    );
  });

  const changeQty = async (item, delta) => {
    await fetch(`/api/inventory/${item.id}/quantity`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta }),
    });
    onRefresh();
  };

  const deleteItem = async id => {
    if (!confirm('このアイテムを削除しますか？')) return;
    await fetch(`/api/inventory/${id}`, { method: 'DELETE' });
    onRefresh();
    showToast('削除しました');
  };

  const saveItem = async data => {
    const isEdit = modal && modal !== 'add';
    await fetch(isEdit ? `/api/inventory/${modal.id}` : '/api/inventory', {
      method: isEdit ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    setModal(null);
    onRefresh();
    showToast(isEdit ? '更新しました' : '追加しました');
  };

  return (
    <div className="page-container">
      {toast && <div className="toast">{toast}</div>}

      <div className="page-header">
        <span className="page-title">在庫管理</span>
        <span className="page-subtitle">{inventory.length}品目</span>
      </div>

      <div className="search-bar">
        <div className="search-wrapper">
          <span className="search-icon">🔍</span>
          <input
            className="search-input"
            placeholder="食材を検索..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="category-chips">
        {CATEGORIES.map(cat => (
          <button
            key={cat}
            className={`chip ${activeCat === cat ? 'active' : ''}`}
            onClick={() => setActiveCat(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="scroll-area">
        {filtered.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">📦</div>
            <div className="empty-title">食材がありません</div>
            <div className="empty-hint">右下の ＋ ボタンで追加してください</div>
          </div>
        ) : (
          filtered.map(item => (
            <div key={item.id} className="item-card">
              <div
                className="item-dot"
                style={{ background: CATEGORY_COLORS[item.category] ?? CATEGORY_COLORS['その他'] }}
              />
              <div className="item-info">
                <div className="item-name">{item.name}</div>
                <div className="item-cat">{item.category}</div>
              </div>
              <div className="qty-ctrl">
                <button className="qty-btn" onClick={() => changeQty(item, -1)}>−</button>
                <div className={`qty-val ${item.quantity <= 1 ? 'low' : ''}`}>
                  {item.quantity % 1 === 0 ? item.quantity : item.quantity.toFixed(1)}
                  <span className="qty-unit">{item.unit}</span>
                </div>
                <button className="qty-btn" onClick={() => changeQty(item, 1)}>＋</button>
              </div>
              <div className="item-btns">
                <button className="icon-btn" onClick={() => setModal(item)}>✏️</button>
                <button className="icon-btn" onClick={() => deleteItem(item.id)}>🗑️</button>
              </div>
            </div>
          ))
        )}
      </div>

      <button className="fab" onClick={() => setModal('add')}>＋</button>

      {modal && (
        <ItemModal
          item={modal === 'add' ? null : modal}
          units={UNITS}
          cats={CATS}
          onSave={saveItem}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}

function ItemModal({ item, units, cats, onSave, onClose }) {
  const [form, setForm] = useState({
    name:     item?.name     ?? '',
    quantity: item?.quantity ?? 0,
    unit:     item?.unit     ?? '個',
    category: item?.category ?? 'その他',
  });

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-sheet">
        <div className="modal-handle" />
        <div className="modal-header">
          <span className="modal-title">{item ? '食材を編集' : '食材を追加'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="form-group">
            <label className="form-label">食材名</label>
            <input
              className="form-input"
              placeholder="例: トマト"
              value={form.name}
              onChange={e => set('name', e.target.value)}
              autoFocus
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">数量</label>
              <input
                className="form-input"
                type="number"
                min="0"
                step="0.5"
                inputMode="decimal"
                value={form.quantity}
                onChange={e => set('quantity', parseFloat(e.target.value) || 0)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">単位</label>
              <select
                className="form-select"
                value={form.unit}
                onChange={e => set('unit', e.target.value)}
              >
                {units.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">カテゴリー</label>
            <select
              className="form-select"
              value={form.category}
              onChange={e => set('category', e.target.value)}
            >
              {cats.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <button
            className="btn-primary"
            disabled={!form.name.trim()}
            onClick={() => onSave(form)}
          >
            {item ? '更新する' : '追加する'}
          </button>
        </div>
      </div>
    </div>
  );
}

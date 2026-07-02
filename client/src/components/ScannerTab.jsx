import { useState } from 'react';

const UNITS = ['個', '本', '袋', '枚', 'パック', '束', '缶', 'g', 'kg', 'ml', 'L', '合', '箱', '切れ'];

const CATEGORY_MAP = {
  '野菜': '野菜・果物', '果物': '野菜・果物', 'フルーツ': '野菜・果物',
  '肉': '肉・魚・卵', '魚': '肉・魚・卵', '卵': '肉・魚・卵', 'たまご': '肉・魚・卵',
  '牛乳': '乳製品', 'チーズ': '乳製品', 'ヨーグルト': '乳製品',
  '醤油': '調味料', '塩': '調味料', '砂糖': '調味料', '味噌': '調味料',
  '酢': '調味料', 'みりん': '調味料', '油': '調味料',
  '米': '穀物・パン', 'パン': '穀物・パン', '小麦粉': '穀物・パン',
  'パスタ': '穀物・パン', 'うどん': '穀物・パン',
};

function guessCategory(name) {
  for (const [k, v] of Object.entries(CATEGORY_MAP)) {
    if (name.includes(k)) return v;
  }
  return 'その他';
}

function normalizeNum(s) {
  return s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
}

function parseIngredientText(rawText) {
  const text = normalizeNum(rawText);
  const results = [];

  const segments = text
    .split(/[\n\r]+/)
    .flatMap(line => line.split(/[ 　]{2,}|\t/))
    .map(s => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    const colonIdx = seg.search(/[：:]/);
    if (colonIdx > 0) {
      const namePart = seg.slice(0, colonIdx).trim();
      const rest = seg.slice(colonIdx + 1).trim();
      if (!namePart) continue;
      const qm = rest.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
      if (qm) {
        results.push({
          name: namePart,
          quantity: parseFloat(qm[1]) || 1,
          unit: qm[2].trim() || '個',
          category: guessCategory(namePart),
          selected: true,
        });
      } else {
        results.push({
          name: namePart,
          quantity: 1,
          unit: rest.trim() || '個',
          category: guessCategory(namePart),
          selected: true,
        });
      }
    } else {
      const m = seg.match(/^(.+?)\s+(\d+(?:\.\d+)?)\s*(\S+)?\s*$/);
      if (m) {
        results.push({
          name: m[1].trim(),
          quantity: parseFloat(m[2]) || 1,
          unit: (m[3] || '個').trim(),
          category: guessCategory(m[1].trim()),
          selected: true,
        });
      }
    }
  }
  return results;
}

export default function ScannerTab({ onInventoryChange }) {
  const [text, setText]     = useState('');
  const [items, setItems]   = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast]   = useState(null);

  const showToast = msg => { setToast(msg); setTimeout(() => setToast(null), 3000); };

  const handleParse = () => {
    const parsed = parseIngredientText(text);
    if (parsed.length === 0) {
      showToast('食材が見つかりませんでした');
      return;
    }
    setItems(parsed);
  };

  const toggleItem = idx =>
    setItems(prev => prev.map((it, i) => i === idx ? { ...it, selected: !it.selected } : it));

  const updateItem = (idx, field, value) =>
    setItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it));

  const removeItem = idx => {
    setItems(prev => {
      const next = prev.filter((_, i) => i !== idx);
      return next.length ? next : null;
    });
  };

  const handleSave = async () => {
    const selected = items.filter(it => it.selected);
    if (selected.length === 0) { showToast('追加する食材を選択してください'); return; }
    setSaving(true);
    try {
      for (const it of selected) {
        await fetch('/api/inventory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name:     it.name,
            quantity: parseFloat(it.quantity) || 1,
            unit:     it.unit || '個',
            category: it.category || 'その他',
          }),
        });
      }
      showToast(`${selected.length}件を在庫に追加しました`);
      setText('');
      setItems(null);
      onInventoryChange?.();
    } catch (e) {
      showToast('エラーが発生しました');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container">
      {toast && <div className="toast">{toast}</div>}

      <div className="page-header">
        <span className="page-title">食材リスト入力</span>
      </div>

      <div className="scroll-area" style={{ paddingTop: 8 }}>
        {!items ? (
          <>
            <div style={{ padding: '0 4px' }}>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10, lineHeight: 1.7 }}>
                食材リストをテキストで貼り付けるか入力してください。
              </p>
              <textarea
                className="form-input"
                style={{ minHeight: 200, resize: 'vertical', fontFamily: 'inherit', fontSize: 14, lineHeight: 1.8 }}
                placeholder={'玉ねぎ： 1パック\n人参： 1パック\n小松菜： 1袋\nピーマン： 1袋'}
                value={text}
                onChange={e => setText(e.target.value)}
              />
              <button
                className="btn-primary"
                style={{ marginTop: 12 }}
                disabled={!text.trim()}
                onClick={handleParse}
              >
                解析する
              </button>
            </div>

            <div style={{ marginTop: 20, padding: '12px 16px', background: 'var(--bg-secondary)', borderRadius: 12 }}>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.8, margin: 0 }}>
                <strong>対応フォーマット</strong><br />
                ・ <code style={{ fontSize: 11 }}>食材名： 数量単位</code>（コロン区切り）<br />
                ・ <code style={{ fontSize: 11 }}>食材名 数量 単位</code>（スペース区切り）<br />
                ・ 全角数字・全角コロンも対応<br />
                ・ 複数列（全角スペース2つ以上で区切り）も解析
              </p>
            </div>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, padding: '0 4px' }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>{items.length}件を検出</span>
              <button
                style={{ fontSize: 13, color: 'var(--text-secondary)', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 8px' }}
                onClick={() => setItems(null)}
              >
                ← 入力に戻る
              </button>
            </div>

            {items.map((it, idx) => (
              <div
                key={idx}
                style={{
                  opacity: it.selected ? 1 : 0.4,
                  transition: 'opacity 0.15s',
                  marginBottom: 10,
                  background: 'var(--bg-secondary)',
                  borderRadius: 12,
                  padding: '10px 12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="checkbox"
                    checked={it.selected}
                    onChange={() => toggleItem(idx)}
                    style={{ width: 18, height: 18, flexShrink: 0, accentColor: 'var(--primary)' }}
                  />
                  <div style={{ flex: 1, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <input
                      className="form-input"
                      style={{ flex: '2 1 100px', minWidth: 80 }}
                      value={it.name}
                      onChange={e => updateItem(idx, 'name', e.target.value)}
                    />
                    <input
                      className="form-input"
                      type="number"
                      min="0"
                      inputMode="decimal"
                      style={{ flex: '1 1 56px', maxWidth: 72 }}
                      value={it.quantity}
                      onChange={e => updateItem(idx, 'quantity', e.target.value)}
                    />
                    <select
                      className="form-input"
                      style={{ flex: '1 1 64px', maxWidth: 84 }}
                      value={UNITS.includes(it.unit) ? it.unit : UNITS[0]}
                      onChange={e => updateItem(idx, 'unit', e.target.value)}
                    >
                      {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                      {!UNITS.includes(it.unit) && <option value={it.unit}>{it.unit}</option>}
                    </select>
                  </div>
                  <button
                    className="icon-btn"
                    style={{ flexShrink: 0 }}
                    onClick={() => removeItem(idx)}
                  >🗑️</button>
                </div>
                <div style={{ marginTop: 6, marginLeft: 28, display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>カテゴリ</span>
                  <select
                    className="form-input"
                    style={{ fontSize: 12, padding: '3px 6px', height: 'auto' }}
                    value={it.category}
                    onChange={e => updateItem(idx, 'category', e.target.value)}
                  >
                    {['野菜・果物', '肉・魚・卵', '乳製品', '調味料', '穀物・パン', 'その他'].map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
            ))}

            <div style={{ display: 'flex', gap: 10, marginTop: 16, padding: '0 4px' }}>
              <button
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={() => setItems(null)}
              >
                キャンセル
              </button>
              <button
                className="btn-primary"
                style={{ flex: 2 }}
                disabled={saving || !items.some(it => it.selected)}
                onClick={handleSave}
              >
                {saving ? '追加中...' : `${items.filter(it => it.selected).length}件を在庫に追加`}
              </button>
            </div>
            <div style={{ height: 12 }} />
          </>
        )}
      </div>
    </div>
  );
}

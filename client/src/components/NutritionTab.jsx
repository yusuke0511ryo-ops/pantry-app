import { useState, useEffect, useCallback } from 'react';

const MEAL_TYPES  = ['朝食', '昼食', '夕食', 'おやつ'];
const MEAL_ICONS  = { '朝食': '🌅', '昼食': '☀️', '夕食': '🌙', 'おやつ': '🍪' };
const MEAL_COLORS = { '朝食': '#FF9500', '昼食': '#34C759', '夕食': '#5856D6', 'おやつ': '#FF6B6B' };

const TARGETS = { calories: 2000, protein: 60, fat: 60, carbs: 260 };

const fmt   = d => d.toISOString().split('T')[0];
const addDay = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const rnd   = n => Math.round(n * 10) / 10;

export default function NutritionTab({ recipes }) {
  const [date, setDate]   = useState(new Date());
  const [logs, setLogs]   = useState([]);
  const [addFor, setAddFor] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = msg => { setToast(msg); setTimeout(() => setToast(null), 3000); };

  const fetchLogs = useCallback(async () => {
    const res = await fetch(`/api/meals?date=${fmt(date)}`);
    setLogs(await res.json());
  }, [date]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  const del = async id => {
    await fetch(`/api/meals/${id}`, { method: 'DELETE' });
    fetchLogs();
    showToast('削除しました');
  };

  const add = async data => {
    await fetch('/api/meals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, date: fmt(date) }),
    });
    setAddFor(null);
    fetchLogs();
    showToast('記録しました');
  };

  const totals = logs.reduce(
    (acc, l) => ({
      calories: acc.calories + l.calories,
      protein:  acc.protein  + l.protein,
      fat:      acc.fat      + l.fat,
      carbs:    acc.carbs    + l.carbs,
    }),
    { calories: 0, protein: 0, fat: 0, carbs: 0 }
  );

  const isToday = fmt(date) === fmt(new Date());
  const dateLabel = date.toLocaleDateString('ja-JP', {
    month: 'long', day: 'numeric', weekday: 'short',
  });

  return (
    <div className="page-container">
      {toast && <div className="toast">{toast}</div>}

      <div className="page-header">
        <span className="page-title">栄養管理</span>
      </div>

      {/* Date navigation */}
      <div className="date-nav">
        <button className="date-arrow" onClick={() => setDate(d => addDay(d, -1))}>‹</button>
        <div className="date-center">
          <span className="date-text">{dateLabel}</span>
          {!isToday && (
            <button className="today-tag" onClick={() => setDate(new Date())}>今日に戻る</button>
          )}
        </div>
        <button
          className="date-arrow"
          onClick={() => !isToday && setDate(d => addDay(d, 1))}
          style={{ opacity: isToday ? 0.25 : 1 }}
        >›</button>
      </div>

      {/* Macro summary */}
      <MacroSummary totals={totals} />

      <div className="scroll-area" style={{ paddingTop: 8 }}>
        {MEAL_TYPES.map(type => {
          const mealLogs = logs.filter(l => l.meal_type === type);
          const mealCal  = mealLogs.reduce((s, l) => s + l.calories, 0);
          return (
            <div key={type} className="meal-section">
              <div className="meal-section-header" style={{ borderLeftColor: MEAL_COLORS[type] }}>
                <span className="meal-section-title">{MEAL_ICONS[type]} {type}</span>
                <span className="meal-section-cal">{Math.round(mealCal)} kcal</span>
              </div>

              {mealLogs.map(log => (
                <div key={log.id} className="meal-log-row">
                  <div className="meal-log-info">
                    <div className="meal-log-name">
                      {log.name}
                      {log.servings !== 1 && (
                        <span className="meal-log-servings"> ×{log.servings}人分</span>
                      )}
                    </div>
                    <div className="meal-log-macros">
                      <span className="macro-pill cal">{Math.round(log.calories)}kcal</span>
                      <span className="macro-pill prot">P {rnd(log.protein)}g</span>
                      <span className="macro-pill fat">F {rnd(log.fat)}g</span>
                      <span className="macro-pill carb">C {rnd(log.carbs)}g</span>
                    </div>
                  </div>
                  <button className="icon-btn" onClick={() => del(log.id)}>🗑️</button>
                </div>
              ))}

              <button className="add-meal-btn" onClick={() => setAddFor(type)}>
                ＋ {type}に追加
              </button>
            </div>
          );
        })}
        <div style={{ height: 12 }} />
      </div>

      {addFor && (
        <AddMealModal
          mealType={addFor}
          recipes={recipes}
          onAdd={add}
          onClose={() => setAddFor(null)}
        />
      )}
    </div>
  );
}

// ── Macro summary ──────────────────────────────────────────────────────────────

function MacroSummary({ totals }) {
  const MACROS = [
    { key: 'calories', label: 'カロリー', unit: 'kcal', color: '#FF9500' },
    { key: 'protein',  label: 'タンパク質', unit: 'g',   color: '#007AFF' },
    { key: 'fat',      label: '脂質',       unit: 'g',   color: '#FF3B30' },
    { key: 'carbs',    label: '炭水化物',   unit: 'g',   color: '#34C759' },
  ];

  return (
    <div className="macro-grid">
      {MACROS.map(m => {
        const val    = Math.round(totals[m.key]);
        const target = TARGETS[m.key];
        const pct    = Math.min(100, (val / target) * 100);
        const over   = val > target;
        return (
          <div key={m.key} className="macro-card">
            <div className="macro-card-label">{m.label}</div>
            <div className="macro-card-value" style={{ color: over ? 'var(--danger)' : m.color }}>
              {val}<span className="macro-card-unit">{m.unit}</span>
            </div>
            <div className="macro-bar-track">
              <div
                className="macro-bar-fill"
                style={{ width: `${pct}%`, background: over ? 'var(--danger)' : m.color }}
              />
            </div>
            <div className="macro-card-target">目標 {target}{m.unit}</div>
          </div>
        );
      })}
    </div>
  );
}

// ── Add meal modal ─────────────────────────────────────────────────────────────

function AddMealModal({ mealType, recipes, onAdd, onClose }) {
  const [mode, setMode]       = useState('recipe');
  const [search, setSearch]   = useState('');
  const [picked, setPicked]   = useState(null);
  const [servings, setServings] = useState(1);
  const [custom, setCustom]   = useState({ name: '', calories: '', protein: '', fat: '', carbs: '' });

  const filtered = recipes.filter(r =>
    r.name.toLowerCase().includes(search.toLowerCase())
  );

  const perSv = picked
    ? {
        calories: picked.calories / picked.servings,
        protein:  picked.protein  / picked.servings,
        fat:      picked.fat      / picked.servings,
        carbs:    picked.carbs    / picked.servings,
      }
    : null;

  const preview = perSv && {
    calories: Math.round(perSv.calories * servings),
    protein:  rnd(perSv.protein  * servings),
    fat:      rnd(perSv.fat      * servings),
    carbs:    rnd(perSv.carbs    * servings),
  };

  const canSubmit = mode === 'recipe' ? picked !== null : custom.name.trim() !== '';

  const handleAdd = () => {
    if (mode === 'recipe' && picked && perSv) {
      onAdd({
        meal_type: mealType,
        name:      picked.name,
        calories:  rnd(perSv.calories * servings),
        protein:   rnd(perSv.protein  * servings),
        fat:       rnd(perSv.fat      * servings),
        carbs:     rnd(perSv.carbs    * servings),
        servings,
        recipe_id: picked.id,
      });
    } else {
      onAdd({
        meal_type: mealType,
        name:      custom.name,
        calories:  parseFloat(custom.calories) || 0,
        protein:   parseFloat(custom.protein)  || 0,
        fat:       parseFloat(custom.fat)      || 0,
        carbs:     parseFloat(custom.carbs)    || 0,
        servings:  1,
      });
    }
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-sheet">
        <div className="modal-handle" />
        <div className="modal-header">
          <span className="modal-title">{mealType}を記録</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">

          {/* Mode toggle */}
          <div className="mode-toggle">
            <button
              className={`mode-btn ${mode === 'recipe' ? 'active' : ''}`}
              onClick={() => setMode('recipe')}
            >レシピから</button>
            <button
              className={`mode-btn ${mode === 'custom' ? 'active' : ''}`}
              onClick={() => setMode('custom')}
            >手動入力</button>
          </div>

          {mode === 'recipe' ? (
            <>
              <div className="search-wrapper" style={{ marginBottom: 10 }}>
                <span className="search-icon">🔍</span>
                <input
                  className="search-input"
                  placeholder="レシピ名で検索..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  autoFocus
                />
              </div>

              {filtered.length === 0 ? (
                <p style={{ color: 'var(--text-secondary)', fontSize: 13, padding: '12px 0', textAlign: 'center' }}>
                  レシピが見つかりません
                </p>
              ) : (
                <div style={{ maxHeight: 200, overflowY: 'auto', marginBottom: 10 }}>
                  {filtered.map(r => (
                    <div
                      key={r.id}
                      className={`recipe-select-item ${picked?.id === r.id ? 'selected' : ''}`}
                      onClick={() => { setPicked(r); setServings(1); }}
                    >
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{r.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {r.calories}kcal · P{r.protein}g · F{r.fat}g · C{r.carbs}g（{r.servings}人分）
                        </div>
                      </div>
                      {picked?.id === r.id && (
                        <span style={{ color: 'var(--primary)', fontSize: 16, flexShrink: 0 }}>✓</span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {picked && (
                <>
                  <div className="divider" />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0' }}>
                    <span style={{ fontWeight: 600, fontSize: 14 }}>食べた量</span>
                    <button className="qty-btn" onClick={() => setServings(s => Math.max(0.5, Math.round((s - 0.5) * 2) / 2))}>−</button>
                    <span style={{ fontWeight: 700, fontSize: 17, minWidth: 56, textAlign: 'center' }}>{servings}人分</span>
                    <button className="qty-btn" onClick={() => setServings(s => Math.round((s + 0.5) * 2) / 2)}>＋</button>
                  </div>
                  {preview && (
                    <div className="nutrition-preview">
                      <div className="np-item">
                        <span className="np-val" style={{ color: '#FF9500' }}>{preview.calories}</span>
                        <span className="np-unit">kcal</span>
                      </div>
                      <div className="np-item">
                        <span className="np-val" style={{ color: '#007AFF' }}>{preview.protein}</span>
                        <span className="np-unit">P(g)</span>
                      </div>
                      <div className="np-item">
                        <span className="np-val" style={{ color: '#FF3B30' }}>{preview.fat}</span>
                        <span className="np-unit">F(g)</span>
                      </div>
                      <div className="np-item">
                        <span className="np-val" style={{ color: '#34C759' }}>{preview.carbs}</span>
                        <span className="np-unit">C(g)</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <div className="form-group">
                <label className="form-label">食事名</label>
                <input
                  className="form-input"
                  placeholder="例: バナナ、プロテインバー..."
                  value={custom.name}
                  onChange={e => setCustom(c => ({ ...c, name: e.target.value }))}
                  autoFocus
                />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">カロリー (kcal)</label>
                  <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                    value={custom.calories}
                    onChange={e => setCustom(c => ({ ...c, calories: e.target.value }))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">タンパク質 (g)</label>
                  <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                    value={custom.protein}
                    onChange={e => setCustom(c => ({ ...c, protein: e.target.value }))}
                  />
                </div>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">脂質 (g)</label>
                  <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                    value={custom.fat}
                    onChange={e => setCustom(c => ({ ...c, fat: e.target.value }))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">炭水化物 (g)</label>
                  <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                    value={custom.carbs}
                    onChange={e => setCustom(c => ({ ...c, carbs: e.target.value }))}
                  />
                </div>
              </div>
            </>
          )}

          <button
            className="btn-primary"
            style={{ marginTop: 10 }}
            disabled={!canSubmit}
            onClick={handleAdd}
          >
            記録する
          </button>
        </div>
      </div>
    </div>
  );
}

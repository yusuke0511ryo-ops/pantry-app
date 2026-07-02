import { useState, useMemo, useRef } from 'react';

const UNITS = ['個', '本', '袋', '枚', 'パック', 'g', 'kg', 'ml', 'L', '束', '缶', '箱', '大さじ', '小さじ', '片', '粒', '個分'];

export const RECIPE_CATEGORIES = [
  '和食', '洋食', '中華', 'イタリアン', 'アジア料理', 'デザート', 'サラダ', 'スープ', 'その他',
];

const CAT_ICON = {
  '和食':       '🍱',
  '洋食':       '🍽️',
  '中華':       '🥢',
  'イタリアン':  '🍝',
  'アジア料理':  '🌏',
  'デザート':    '🍰',
  'サラダ':     '🥗',
  'スープ':     '🍲',
  'その他':     '🍴',
};

const CAT_COLOR = {
  '和食':       '#C62828',
  '洋食':       '#1565C0',
  '中華':       '#E65100',
  'イタリアン':  '#2E7D32',
  'アジア料理':  '#6A1B9A',
  'デザート':    '#AD1457',
  'サラダ':     '#388E3C',
  'スープ':     '#BF360C',
  'その他':     '#546E7A',
};

const CAT_BG = {
  '和食':       '#FFEBEE',
  '洋食':       '#E3F2FD',
  '中華':       '#FBE9E7',
  'イタリアン':  '#E8F5E9',
  'アジア料理':  '#F3E5F5',
  'デザート':    '#FCE4EC',
  'サラダ':     '#F1F8E9',
  'スープ':     '#FBE9E7',
  'その他':     '#ECEFF1',
};

const catOf = r => r.category || 'その他';

const ingMatch = (ingName, filterName) => {
  const a = ingName.toLowerCase();
  const b = filterName.toLowerCase();
  return a.includes(b) || b.includes(a);
};

// ── Recipe text parser ────────────────────────────────────────────────────────

function normalizeText(s) {
  return s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
}

function parseFraction(s) {
  const m = s.match(/^(\d+)\/(\d+)$/);
  return m ? parseInt(m[1]) / parseInt(m[2]) : null;
}

function parseQtyUnit(raw) {
  const s = raw.trim();
  if (!s) return null;

  // 小さじ / 大さじ prefix: "小さじ1", "大さじ1/2", "小さじ1強"
  const measM = s.match(/^(小さじ|大さじ)(\d+(?:\/\d+)?)\s*(強|弱)?/);
  if (measM) {
    const qty = parseFraction(measM[2]) ?? parseFloat(measM[2]) ?? 1;
    return { quantity: qty, unit: measM[1] };
  }

  // Number at start: "400g", "1/2個分", "15本", "1片", "1強"
  const numM = s.match(/^(\d+(?:\/\d+)?)\s*([^\s強弱ほど]*?)\s*(強|弱|ほど|程度)?$/);
  if (numM) {
    const qty = parseFraction(numM[1]) ?? parseFloat(numM[1]) ?? 1;
    const unit = numM[2].trim() || '個';
    return { quantity: qty, unit };
  }

  return null;
}

function parseRecipeText(rawText) {
  const text = normalizeText(rawText);
  const lines = text.split(/[\n\r]+/).map(l => l.trim()).filter(Boolean);

  let name = '';
  let servings = 2;
  const ingredients = [];

  for (const line of lines) {
    // Servings: 材料（4人分）
    const servM = line.match(/材料[（(]\s*(\d+)\s*人分\s*[）)]/);
    if (servM) { servings = parseInt(servM[1]); continue; }

    // Ingredient: must have colon and a parseable quantity after it
    const colonIdx = line.search(/[：:]/);
    if (colonIdx > 0) {
      const rawName = line.slice(0, colonIdx).trim();
      const rest    = line.slice(colonIdx + 1).trim();
      const parsed  = parseQtyUnit(rest);
      if (parsed && rawName) {
        // Strip prep notes like （みじん切り）
        const cleanName = rawName.replace(/[（(][^）)]*[）)]/g, '').trim();
        if (cleanName) {
          ingredients.push({ item_name: cleanName, quantity: parsed.quantity, unit: parsed.unit });
          continue;
        }
      }
    }

    // First qualifying line → recipe name
    if (!name) {
      // Strip parenthetical notes like （レシピ本表記：Variation: 08）
      const cleaned = line.replace(/[（(][^）)]*[）)]/g, '').trim();
      if (cleaned && !cleaned.match(/^[〈【《]/) && cleaned.length > 1) {
        name = cleaned;
      }
    }
  }

  return { name, servings, ingredients };
}

// ── Main component ────────────────────────────────────────────────────────────

export default function RecipesTab({ recipes, inventory, onRefresh }) {
  const [search, setSearch]         = useState('');
  const [activeCat, setActiveCat]   = useState('すべて');
  const [ingFilter, setIngFilter]   = useState(null);
  const [showAdd, setShowAdd]       = useState(false);
  const [selected, setSelected]     = useState(null);
  const [editRecipe, setEditRecipe] = useState(null);
  const [toast, setToast]           = useState(null);

  const showToast = msg => { setToast(msg); setTimeout(() => setToast(null), 3000); };

  const q = search.toLowerCase().trim();

  const filtered = useMemo(() => recipes.filter(recipe => {
    const textOk = !q
      || recipe.name.toLowerCase().includes(q)
      || recipe.ingredients.some(i => i.item_name.toLowerCase().includes(q));
    const chipOk = !ingFilter || recipe.ingredients.some(i => ingMatch(i.item_name, ingFilter));
    const catOk  = activeCat === 'すべて' || catOf(recipe) === activeCat;
    return textOk && chipOk && catOk;
  }), [recipes, q, ingFilter, activeCat]);

  const isGrouped = activeCat === 'すべて' && !q && !ingFilter;

  const grouped = useMemo(() => {
    if (!isGrouped) return null;
    return RECIPE_CATEGORIES
      .map(cat => ({ cat, items: filtered.filter(r => catOf(r) === cat) }))
      .filter(g => g.items.length > 0);
  }, [filtered, isGrouped]);

  const hitIngredient = recipe => {
    if (ingFilter) return recipe.ingredients.find(i => ingMatch(i.item_name, ingFilter))?.item_name ?? null;
    if (q && !recipe.name.toLowerCase().includes(q))
      return recipe.ingredients.find(i => i.item_name.toLowerCase().includes(q))?.item_name ?? null;
    return null;
  };

  const saveRecipe = async data => {
    if (editRecipe) {
      await fetch(`/api/recipes/${editRecipe.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      showToast('レシピを更新しました');
    } else {
      await fetch('/api/recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      showToast('レシピを追加しました');
    }
    setShowAdd(false);
    setEditRecipe(null);
    onRefresh();
  };

  const deleteRecipe = async id => {
    if (!confirm('このレシピを削除しますか？')) return;
    await fetch(`/api/recipes/${id}`, { method: 'DELETE' });
    setSelected(null);
    onRefresh();
    showToast('削除しました');
  };

  const cookRecipe = async (recipe, servings) => {
    const res  = await fetch(`/api/recipes/${recipe.id}/cook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ servings }),
    });
    const data = await res.json();
    const missing = (data.results ?? []).filter(r => !r.found).map(r => r.item_name);
    showToast(missing.length
      ? `在庫を更新しました（未登録: ${missing.join(', ')}）`
      : '在庫を更新しました！'
    );
    setSelected(null);
    onRefresh();
  };

  const clearFilters = () => { setSearch(''); setIngFilter(null); setActiveCat('すべて'); };
  const isFiltering  = !!q || !!ingFilter || activeCat !== 'すべて';

  const renderCard = recipe => {
    const hit = hitIngredient(recipe);
    const cat = catOf(recipe);
    return (
      <div key={recipe.id} className="recipe-card" onClick={() => setSelected(recipe)}>
        <div className="recipe-card-top">
          <div className="recipe-name">{recipe.name}</div>
          <span className="recipe-cat-badge" style={{ background: CAT_BG[cat], color: CAT_COLOR[cat] }}>
            {CAT_ICON[cat]} {cat}
          </span>
        </div>
        {recipe.description && <div className="recipe-desc">{recipe.description}</div>}
        <div className="recipe-tags">
          <span className="tag">👤 {recipe.servings}人分</span>
          <span className="tag">🥕 {recipe.ingredients.length}食材</span>
          {recipe.calories > 0 && (
            <span className="tag" style={{ background: '#FFF3E0', color: '#E65100' }}>
              🔥 {recipe.calories}kcal
            </span>
          )}
          {hit && <span className="tag ing-hit-tag">🎯 {hit}</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="page-container">
      {toast && <div className="toast">{toast}</div>}

      <div className="page-header">
        <span className="page-title">レシピ</span>
        <span className="page-subtitle">
          {isFiltering ? `${filtered.length} / ${recipes.length}件` : `${recipes.length}件`}
        </span>
      </div>

      <div className="search-bar">
        <div className="search-wrapper">
          <span className="search-icon">🔍</span>
          <input
            className="search-input"
            placeholder="レシピ名・食材名で検索..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && <button className="search-clear" onClick={() => setSearch('')}>✕</button>}
        </div>
      </div>

      <div className="category-chips">
        {['すべて', ...RECIPE_CATEGORIES].map(cat => (
          <button
            key={cat}
            className={`chip ${activeCat === cat ? 'active' : ''}`}
            style={activeCat === cat && cat !== 'すべて'
              ? { background: CAT_COLOR[cat], borderColor: CAT_COLOR[cat] }
              : {}}
            onClick={() => setActiveCat(cat)}
          >
            {cat !== 'すべて' && `${CAT_ICON[cat]} `}{cat}
          </button>
        ))}
      </div>

      {inventory.length > 0 && (
        <div className="ing-filter-row">
          <button className={`chip ${!ingFilter ? 'active' : ''}`} onClick={() => setIngFilter(null)}>
            食材: すべて
          </button>
          {inventory.map(item => (
            <button
              key={item.id}
              className={`chip ${ingFilter === item.name ? 'active' : ''}`}
              onClick={() => setIngFilter(prev => prev === item.name ? null : item.name)}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}

      <div className="scroll-area">
        {isFiltering && (
          <div className="filter-status">
            <span>
              {activeCat !== 'すべて' && (
                <span className="filter-badge" style={{ background: CAT_BG[activeCat], color: CAT_COLOR[activeCat], borderColor: CAT_COLOR[activeCat] }}>
                  {CAT_ICON[activeCat]} {activeCat}
                </span>
              )}
              {ingFilter && <span className="filter-badge">🥕 {ingFilter}</span>}
              {q && <span className="filter-badge">🔍 "{search}"</span>}
            </span>
            <button className="filter-clear-btn" onClick={clearFilters}>クリア</button>
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon">{recipes.length === 0 ? '🍳' : '🔍'}</div>
            <div className="empty-title">
              {recipes.length === 0 ? 'レシピがありません' : '該当するレシピがありません'}
            </div>
            <div className="empty-hint">
              {recipes.length === 0 ? '右下の ＋ ボタンで追加してください' : '検索条件を変えてみてください'}
            </div>
            {isFiltering && (
              <button className="btn-primary" style={{ marginTop: 12, width: 'auto', padding: '10px 24px' }} onClick={clearFilters}>
                フィルターをクリア
              </button>
            )}
          </div>
        ) : isGrouped ? (
          grouped.map(({ cat, items }) => (
            <div key={cat} className="recipe-cat-section">
              <button
                className="recipe-cat-section-header"
                style={{ borderLeftColor: CAT_COLOR[cat] }}
                onClick={() => setActiveCat(cat)}
              >
                <span className="recipe-cat-section-title">{CAT_ICON[cat]} {cat}</span>
                <span className="recipe-cat-section-count" style={{ color: CAT_COLOR[cat] }}>{items.length}件 ›</span>
              </button>
              {items.map(renderCard)}
            </div>
          ))
        ) : (
          filtered.map(renderCard)
        )}
      </div>

      <button className="fab" onClick={() => { setEditRecipe(null); setShowAdd(true); }}>＋</button>

      {showAdd && (
        <AddRecipeModal
          recipe={editRecipe}
          units={UNITS}
          onSave={saveRecipe}
          onClose={() => { setShowAdd(false); setEditRecipe(null); }}
        />
      )}

      {selected && (
        <RecipeDetailModal
          recipe={selected}
          inventory={inventory}
          onCook={cookRecipe}
          onEdit={() => { setEditRecipe(selected); setSelected(null); setShowAdd(true); }}
          onDelete={deleteRecipe}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

// ── Recipe detail modal ────────────────────────────────────────────────────────

function RecipeDetailModal({ recipe, inventory, onCook, onEdit, onDelete, onClose }) {
  const [servings, setServings] = useState(recipe.servings);

  const stockFor = name =>
    inventory.find(i => i.name.includes(name) || name.includes(i.name)) ?? null;

  const ratio      = servings / recipe.servings;
  const hasNutrition = recipe.calories > 0 || recipe.protein > 0;

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-sheet">
        <div className="modal-handle" />
        <div className="modal-header">
          <span className="modal-title">{recipe.name}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="icon-btn" onClick={onEdit}>✏️</button>
            <button className="modal-close" onClick={onClose}>✕</button>
          </div>
        </div>
        <div className="modal-body">
          {(() => {
            const cat = catOf(recipe);
            return (
              <span className="recipe-cat-badge" style={{ background: CAT_BG[cat], color: CAT_COLOR[cat], marginBottom: 12, display: 'inline-flex' }}>
                {CAT_ICON[cat]} {cat}
              </span>
            );
          })()}

          {recipe.description && (
            <p style={{ color: 'var(--text-secondary)', marginBottom: 14, fontSize: 14 }}>
              {recipe.description}
            </p>
          )}

          <div className="servings-ctrl">
            <span className="servings-label">人数</span>
            <button className="qty-btn" onClick={() => setServings(s => Math.max(1, s - 1))}>−</button>
            <span className="servings-val">{servings}人分</span>
            <button className="qty-btn" onClick={() => setServings(s => s + 1)}>＋</button>
          </div>

          {hasNutrition && (
            <div className="recipe-nutrition-row">
              {[
                { label: 'カロリー', val: Math.round(recipe.calories * ratio), unit: 'kcal', color: '#FF9500' },
                { label: 'P',       val: Math.round(recipe.protein  * ratio), unit: 'g',    color: '#007AFF' },
                { label: 'F',       val: Math.round(recipe.fat      * ratio), unit: 'g',    color: '#FF3B30' },
                { label: 'C',       val: Math.round(recipe.carbs    * ratio), unit: 'g',    color: '#34C759' },
              ].map(({ label, val, unit, color }) => (
                <div key={label} className="recipe-nutrition-item">
                  <span className="rn-label">{label}</span>
                  <span className="rn-val" style={{ color }}>{val}</span>
                  <span className="rn-unit">{unit}</span>
                </div>
              ))}
            </div>
          )}

          <div className="section-title" style={{ marginBottom: 8 }}>食材</div>
          {recipe.ingredients.map((ing, i) => {
            const needed = ing.quantity * ratio;
            const stock  = stockFor(ing.item_name);
            const enough = stock && stock.quantity >= needed;
            return (
              <div key={i} className="ing-row">
                <span className="ing-name">{ing.item_name}</span>
                <span className="ing-qty">
                  {needed % 1 === 0 ? needed : needed.toFixed(1)}{ing.unit}
                </span>
                {stock !== null ? (
                  <span className={`ing-status ${enough ? 'ok' : 'ng'}`}>
                    {enough ? '✓ OK' : `残${stock.quantity}`}
                  </span>
                ) : (
                  <span className="ing-status" style={{ color: 'var(--text-secondary)' }}>未登録</span>
                )}
              </div>
            );
          })}

          <button className="btn-primary" style={{ marginTop: 20 }} onClick={() => onCook(recipe, servings)}>
            🍳 料理して在庫を減らす
          </button>
          <button className="btn-danger" onClick={() => onDelete(recipe.id)}>
            🗑️ レシピを削除
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Add / edit recipe modal ────────────────────────────────────────────────────

function AddRecipeModal({ recipe, units, onSave, onClose }) {
  const [form, setForm] = useState({
    name:        recipe?.name        ?? '',
    description: recipe?.description ?? '',
    category:    recipe?.category    ?? 'その他',
    servings:    recipe?.servings    ?? 2,
    calories:    recipe?.calories    ?? '',
    protein:     recipe?.protein     ?? '',
    fat:         recipe?.fat         ?? '',
    carbs:       recipe?.carbs       ?? '',
    ingredients: recipe?.ingredients?.length
      ? recipe.ingredients.map(i => ({ ...i }))
      : [{ item_name: '', quantity: 1, unit: '個' }],
  });

  const [inputMode, setInputMode]     = useState('none'); // 'none' | 'photo' | 'text'
  const [scanning, setScanning]       = useState(false);
  const [scanPreview, setScanPreview] = useState(null);
  const [scanError, setScanError]     = useState(null);
  const [recipeText, setRecipeText]   = useState('');
  const [parseError, setParseError]   = useState(null);
  const scanRef = useRef(null);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const addIng = () =>
    setForm(f => ({ ...f, ingredients: [...f.ingredients, { item_name: '', quantity: 1, unit: '個' }] }));

  const removeIng = idx =>
    setForm(f => ({ ...f, ingredients: f.ingredients.filter((_, i) => i !== idx) }));

  const updateIng = (idx, k, v) =>
    setForm(f => ({
      ...f,
      ingredients: f.ingredients.map((ing, i) => i === idx ? { ...ing, [k]: v } : ing),
    }));

  const mergeData = data => {
    setForm(f => ({
      name:        data.name        || f.name,
      description: data.description || f.description,
      category:    RECIPE_CATEGORIES.includes(data.category) ? data.category : f.category,
      servings:    data.servings    || f.servings,
      calories:    data.calories    != null ? String(data.calories) : f.calories,
      protein:     data.protein     != null ? String(data.protein)  : f.protein,
      fat:         data.fat         != null ? String(data.fat)      : f.fat,
      carbs:       data.carbs       != null ? String(data.carbs)    : f.carbs,
      ingredients: data.ingredients?.length
        ? data.ingredients.map(i => ({
            item_name: i.item_name ?? '',
            quantity:  i.quantity  ?? 1,
            unit:      i.unit      ?? '個',
          }))
        : f.ingredients,
    }));
  };

  const handleScan = async file => {
    if (!file) return;
    setScanPreview(URL.createObjectURL(file));
    setScanError(null);
    setScanning(true);
    const fd = new FormData();
    fd.append('image', file);
    try {
      const res  = await fetch('/api/scan-recipe', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.error) { setScanError(data.error); return; }
      mergeData(data);
    } catch (_) {
      setScanError('スキャンに失敗しました。もう一度お試しください。');
    } finally {
      setScanning(false);
      if (scanRef.current) scanRef.current.value = '';
    }
  };

  const handleTextParse = () => {
    setParseError(null);
    const result = parseRecipeText(recipeText);
    if (!result.name && result.ingredients.length === 0) {
      setParseError('レシピを読み取れませんでした。フォーマットを確認してください。');
      return;
    }
    mergeData(result);
    setInputMode('none');
    setRecipeText('');
  };

  const handleSave = () => {
    if (!form.name.trim()) return;
    onSave({
      ...form,
      category: form.category || 'その他',
      calories: parseFloat(form.calories) || 0,
      protein:  parseFloat(form.protein)  || 0,
      fat:      parseFloat(form.fat)      || 0,
      carbs:    parseFloat(form.carbs)    || 0,
      ingredients: form.ingredients.filter(i => i.item_name.trim()),
    });
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal-sheet">
        <div className="modal-handle" />
        <div className="modal-header">
          <span className="modal-title">{recipe ? 'レシピを編集' : 'レシピを追加'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">

          {/* ── Input method toggle ── */}
          <div className="mode-toggle" style={{ marginBottom: 14 }}>
            <button
              className={`mode-btn ${inputMode === 'text' ? 'active' : ''}`}
              onClick={() => setInputMode(m => m === 'text' ? 'none' : 'text')}
            >📝 テキスト入力</button>
            <button
              className={`mode-btn ${inputMode === 'photo' ? 'active' : ''}`}
              onClick={() => setInputMode(m => m === 'photo' ? 'none' : 'photo')}
            >📷 写真スキャン</button>
          </div>

          {/* ── Text input mode ── */}
          {inputMode === 'text' && (
            <div style={{ marginBottom: 16, background: 'var(--bg-secondary)', borderRadius: 14, padding: '12px 14px' }}>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8, lineHeight: 1.6 }}>
                レシピ本やサイトのテキストをそのまま貼り付けてください。<br />
                料理名・人数・食材リストを自動で読み取ります。
              </p>
              <textarea
                className="form-input"
                style={{ minHeight: 180, resize: 'vertical', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.8 }}
                placeholder={'バターチキンカレー\n\n材料（4人分）\n鶏もも肉（ひと口大に切る）：400g\nプレーンヨーグルト：100g\n塩：小さじ1強\nバター：50g\nトマトピューレ：80ml\n生クリーム：200ml'}
                value={recipeText}
                onChange={e => { setRecipeText(e.target.value); setParseError(null); }}
                autoFocus
              />
              {parseError && (
                <p style={{ fontSize: 12, color: 'var(--danger)', marginTop: 6 }}>⚠️ {parseError}</p>
              )}
              <button
                className="btn-primary"
                style={{ marginTop: 10 }}
                disabled={!recipeText.trim()}
                onClick={handleTextParse}
              >
                フォームに反映する
              </button>
            </div>
          )}

          {/* ── Photo scan mode ── */}
          {inputMode === 'photo' && (
            <div className="recipe-scan-box" style={{ marginBottom: 16 }}>
              {scanning ? (
                <div className="recipe-scan-loading">
                  <div className="spinner" style={{ width: 32, height: 32 }} />
                  <span>AIがレシピを読み取り中...</span>
                </div>
              ) : scanPreview ? (
                <div className="recipe-scan-preview-area">
                  <img src={scanPreview} alt="scanned recipe" className="recipe-scan-preview" />
                  <div className="recipe-scan-overlay">
                    {scanError ? (
                      <span className="recipe-scan-err">⚠️ {scanError}</span>
                    ) : (
                      <span className="recipe-scan-ok">✓ 読み取り完了 — 内容を確認してください</span>
                    )}
                    <button className="recipe-rescan-btn" onClick={() => scanRef.current.click()}>
                      📷 再スキャン
                    </button>
                  </div>
                </div>
              ) : (
                <button className="recipe-scan-trigger" onClick={() => scanRef.current.click()}>
                  <span className="recipe-scan-icon">📷</span>
                  <span className="recipe-scan-label">写真からレシピを読み取る</span>
                  <span className="recipe-scan-hint">料理本・メモ・スクショ対応</span>
                </button>
              )}
              <input
                ref={scanRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={e => handleScan(e.target.files[0])}
              />
            </div>
          )}

          {/* ── Manual form ── */}
          <div className="form-group">
            <label className="form-label">料理名</label>
            <input
              className="form-input"
              placeholder="例: カレーライス"
              value={form.name}
              onChange={e => set('name', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">説明（任意）</label>
            <input
              className="form-input"
              placeholder="例: 野菜たっぷり本格カレー"
              value={form.description}
              onChange={e => set('description', e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label">カテゴリー</label>
            <div className="cat-select-grid">
              {RECIPE_CATEGORIES.map(cat => (
                <button
                  key={cat}
                  type="button"
                  className={`cat-select-btn ${form.category === cat ? 'active' : ''}`}
                  style={form.category === cat
                    ? { background: CAT_BG[cat], borderColor: CAT_COLOR[cat], color: CAT_COLOR[cat] }
                    : {}}
                  onClick={() => set('category', cat)}
                >
                  {CAT_ICON[cat]} {cat}
                </button>
              ))}
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">基準人数</label>
            <input
              className="form-input"
              type="number"
              min="1"
              inputMode="numeric"
              value={form.servings}
              onChange={e => set('servings', parseInt(e.target.value) || 2)}
            />
          </div>

          <div style={{ background: 'var(--bg)', borderRadius: 12, padding: '12px 14px', marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10, color: 'var(--text-secondary)' }}>
              栄養情報（料理全体・{form.servings}人分）
            </div>
            <div className="form-row">
              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label">カロリー (kcal)</label>
                <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                  value={form.calories} onChange={e => set('calories', e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label">タンパク質 (g)</label>
                <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                  value={form.protein} onChange={e => set('protein', e.target.value)} />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">脂質 (g)</label>
                <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                  value={form.fat} onChange={e => set('fat', e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">炭水化物 (g)</label>
                <input className="form-input" type="number" min="0" inputMode="decimal" placeholder="0"
                  value={form.carbs} onChange={e => set('carbs', e.target.value)} />
              </div>
            </div>
          </div>

          <div className="section-title" style={{ marginBottom: 10 }}>食材</div>
          {form.ingredients.map((ing, idx) => (
            <div key={idx} className="ing-editor">
              <input
                className="ing-name-input"
                placeholder="食材名"
                value={ing.item_name}
                onChange={e => updateIng(idx, 'item_name', e.target.value)}
              />
              <input
                className="ing-qty-input"
                type="number"
                min="0"
                step="0.5"
                inputMode="decimal"
                value={ing.quantity}
                onChange={e => updateIng(idx, 'quantity', parseFloat(e.target.value) || 0)}
              />
              <select
                className="ing-unit-select"
                value={units.includes(ing.unit) ? ing.unit : ing.unit}
                onChange={e => updateIng(idx, 'unit', e.target.value)}
              >
                {units.map(u => <option key={u} value={u}>{u}</option>)}
                {!units.includes(ing.unit) && <option value={ing.unit}>{ing.unit}</option>}
              </select>
              <button className="ing-del-btn" onClick={() => removeIng(idx)}>✕</button>
            </div>
          ))}

          <button className="add-ing-btn" onClick={addIng}>＋ 食材を追加</button>

          <button className="btn-primary" disabled={!form.name.trim()} onClick={handleSave}>
            {recipe ? '更新する' : 'レシピを保存'}
          </button>
        </div>
      </div>
    </div>
  );
}

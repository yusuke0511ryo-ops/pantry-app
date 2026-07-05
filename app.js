'use strict';

// ── IndexedDB ──────────────────────────────────────────────────────────────────
const IDB_NAME    = 'pantry-db';
const IDB_VERSION = 1;
const IDB_STORES  = ['ingredients','recipes','freezer','dailyLogs','targets','weeklyPlan'];
let _db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = ev => {
      const d = ev.target.result;
      IDB_STORES.forEach(s => { if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); });
    };
    req.onsuccess = ev => resolve(ev.target.result);
    req.onerror   = ev => reject(ev.target.error);
  });
}

function idbGet(key) {
  return new Promise((resolve, reject) => {
    const req = _db.transaction(key, 'readonly').objectStore(key).get('data');
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror   = () => reject(req.error);
  });
}

function idbSet(key, value) {
  return new Promise((resolve, reject) => {
    const req = _db.transaction(key, 'readwrite').objectStore(key).put(value, 'data');
    req.onsuccess = () => resolve();
    req.onerror   = () => reject(req.error);
  });
}

async function migrateFromLocalStorage() {
  if (localStorage.getItem('idb-migrated')) return;
  const map = { ingredients:'[]', recipes:'[]', freezer:'[]', dailyLogs:'[]' };
  for (const [k, fallback] of Object.entries(map)) {
    try { await idbSet(k, JSON.parse(localStorage.getItem(k) || fallback)); } catch {}
  }
  for (const k of ['targets', 'weeklyPlan']) {
    const v = localStorage.getItem(k);
    if (v) try { await idbSet(k, JSON.parse(v)); } catch {}
  }
  localStorage.setItem('idb-migrated', '1');
}

// ── State ──────────────────────────────────────────────────────────────────────
let ingredients = [];
let recipes     = [];
let freezer     = [];
let dailyLogs   = [];
let targets     = { protein: 120, fat: 60, carbs: 250, calories: 2000 };
const WEEK_DAYS = ['月','火','水','木','金','土','日'];
let weeklyPlan  = Object.fromEntries(WEEK_DAYS.map(d => [d, []]));

function save() {
  Promise.all([
    idbSet('ingredients', ingredients),
    idbSet('recipes',     recipes),
    idbSet('freezer',     freezer),
    idbSet('dailyLogs',   dailyLogs),
    idbSet('targets',     targets),
    idbSet('weeklyPlan',  weeklyPlan),
  ]).catch(err => {
    console.error('save error', err);
    showToast('❌ 保存に失敗しました', 4000);
  });
}

function compressBase64Jpeg(dataUrl, quality) {
  try {
    const canvas = document.createElement('canvas');
    const img = new Image();
    img.src = dataUrl;
    if (!img.width) return dataUrl;
    canvas.width = img.width; canvas.height = img.height;
    canvas.getContext('2d').drawImage(img, 0, 0);
    return canvas.toDataURL('image/jpeg', quality);
  } catch { return dataUrl; }
}

function showToast(msg, duration = 3000) {
  let t = document.getElementById('toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), duration);
}

function storageUsageKB() {
  let total = 0;
  for (const k of Object.keys(localStorage)) total += (localStorage.getItem(k) || '').length;
  return Math.round(total / 1024);
}

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }

// ── Routing ────────────────────────────────────────────────────────────────────
let currentTab = 'ingredients';
let ingCategory = 'all';
let ingSearch = '';
let openDrawers = new Set([1]);
let nutritionDate = todayStr();
let nutritionMode = 'daily';
let weekPlanDay   = '月';
let wpmRecipeCat  = 'all';
let wpmRecipeId   = null;
let wpmMealTime   = '朝食';
let mealRecipeCat = 'all';
let selectedMealRecipeId = null;
let selectedMealTime = '朝食';

const MEAL_TIMES = ['朝食', '昼食', '夕食', 'その他'];
const MEAL_TIME_ICON = { '朝食': '🌅', '昼食': '☀️', '夕食': '🌙', 'その他': '🍪' };

function switchTab(tab) {
  currentTab = tab;
  document.querySelectorAll('.nav-btn').forEach(b => {
    if (b.dataset.tab === tab) b.classList.add('active');
    else b.classList.remove('active');
  });
  document.querySelectorAll('.view').forEach(v => {
    if (v.id === tab + '-view') v.classList.add('active');
    else v.classList.remove('active');
  });
  render();
}

document.querySelector('nav').addEventListener('click', ev => {
  const btn = ev.target.closest('.nav-btn');
  if (btn && btn.dataset.tab) switchTab(btn.dataset.tab);
});

// ── Categories ────────────────────────────────────────────────────────────────
const CATS = ['野菜', '肉・魚', '乳製品', '調味料', '穀物', '缶詰', '飲み物', '米・パン', 'その他'];
const CAT_EMOJI = { '野菜':'🥬', '肉・魚':'🥩', '乳製品':'🧀', '調味料':'🫙', '穀物':'🌾', '缶詰':'🥫', '飲み物':'🥤', '米・パン':'🍚', 'その他':'📦' };

const RECIPE_CATS = ['主菜', '副菜', '汁物', 'ご飯・麺', 'デザート', 'その他'];
const RECIPE_CAT_EMOJI = { '主菜':'🍖', '副菜':'🥗', '汁物':'🍲', 'ご飯・麺':'🍜', 'デザート':'🍰', 'その他':'🍽️' };
let recipeCat = 'all';

// ── Render: Ingredients ───────────────────────────────────────────────────────
function renderIngredients() {
  const view = document.getElementById('ingredients-view');

  // category pills
  const lowCount = ingredients.filter(i => i.quantity <= (i.lowAlert || 1)).length;
  const cats = ['all', 'low', ...CATS];
  view.querySelector('.cat-scroll').innerHTML = cats.map(c => {
    if (c === 'all') return `<button class="cat-pill${ingCategory === 'all' ? ' active' : ''}" data-cat="all">🍽️ すべて</button>`;
    if (c === 'low') return `<button class="cat-pill low-pill${ingCategory === 'low' ? ' active' : ''}" data-cat="low">⚠️ 残り少ない${lowCount > 0 ? ` <span class="low-pill-badge">${lowCount}</span>` : ''}</button>`;
    return `<button class="cat-pill${c === ingCategory ? ' active' : ''}" data-cat="${c}">${(CAT_EMOJI[c]||'') + ' ' + c}</button>`;
  }).join('');

  // filter
  let list = ingredients.filter(i => {
    const matchCat = ingCategory === 'all' || (ingCategory === 'low' ? i.quantity <= (i.lowAlert || 1) : i.category === ingCategory);
    const matchSearch = !ingSearch || i.name.includes(ingSearch);
    return matchCat && matchSearch;
  });

  const container = view.querySelector('.ing-list');
  if (!list.length) {
    container.innerHTML = `<div class="empty"><div class="empty-icon">🥕</div><p>食材が見つかりません</p></div>`;
    return;
  }

  container.innerHTML = list.map(i => {
    const low = i.quantity <= (i.lowAlert || 1);
    return `
    <div class="card ing-card" data-id="${i.id}">
      <div class="ing-icon">${i.emoji || CAT_EMOJI[i.category] || '📦'}</div>
      <div class="ing-info">
        <div class="ing-name">${e(i.name)}${low ? '<span class="low-badge" title="残りわずか"></span>' : ''}</div>
        <div class="ing-meta">${e(i.category)} · ${e(i.unit||'個')}</div>
      </div>
      <div class="qty-ctrl">
        <button class="btn-round btn-minus" data-act="dec" data-id="${i.id}">−</button>
        <span class="qty-val">${i.quantity}</span>
        <button class="btn-round btn-plus"  data-act="inc" data-id="${i.id}">＋</button>
      </div>
    </div>`;
  }).join('');
}

// ── Render: Recipes ───────────────────────────────────────────────────────────
function renderRecipes() {
  const view = document.getElementById('recipes-view');
  const search = view.querySelector('.recipe-search').value.toLowerCase();

  // category pills
  const cats = ['all', ...RECIPE_CATS];
  view.querySelector('.recipe-cat-scroll').innerHTML = cats.map(c =>
    `<button class="cat-pill${c === recipeCat ? ' active' : ''}" data-rcat="${c}">
      ${c === 'all' ? '🍽️ すべて' : (RECIPE_CAT_EMOJI[c]||'') + ' ' + c}
    </button>`
  ).join('');

  const list = recipes.filter(r => {
    const matchCat = recipeCat === 'all' || r.category === recipeCat;
    const matchSearch = !search || r.name.toLowerCase().includes(search);
    return matchCat && matchSearch;
  });

  const container = view.querySelector('.recipe-list');
  if (!list.length) {
    container.innerHTML = `<div class="empty"><div class="empty-icon">👨‍🍳</div><p>レシピを追加してみましょう</p></div>`;
    return;
  }

  container.innerHTML = list.map(r => {
    const ingCount = (r.ingredients || []).length;
    const catLabel = r.category ? `<span class="tag" style="background:#e0f2fe;color:#0369a1">${RECIPE_CAT_EMOJI[r.category]||''} ${e(r.category)}</span>` : '';
    const firstPhoto = r.photos?.[0] || r.photo || null;
    const thumb = firstPhoto
      ? `<div class="recipe-thumb"><img src="${firstPhoto}" alt=""></div>`
      : `<div class="recipe-thumb">${r.emoji || '🍽️'}</div>`;
    return `
    <div class="card recipe-card" data-id="${r.id}">
      ${thumb}
      <div class="recipe-title">${e(r.name)}</div>
      <div class="recipe-meta">食材 ${ingCount}品目 · ${r.servings||1}人前</div>
      <div class="recipe-tags mt8">
        ${catLabel}
        ${(r.tags||[]).map(t => `<span class="tag">${e(t)}</span>`).join('')}
      </div>
    </div>`;
  }).join('');
}

// ── Render: Freezer ───────────────────────────────────────────────────────────
function renderFreezer() {
  const wrap = document.querySelector('.freezer-wrap');
  wrap.innerHTML = Array.from({length: 5}, (_, i) => {
    const id = i + 1;
    const items = freezer.filter(f => f.drawerId === id);
    const isOpen = openDrawers.has(id);
    const labels = ['最上段', '上段', '中段', '下段', '最下段'];
    return `
    <div class="drawer${isOpen ? ' open' : ''}" data-drawer="${id}">
      <div class="drawer-header" data-toggle="${id}">
        <div class="drawer-num">${id}</div>
        <div class="drawer-title">🧊 ${labels[i]}</div>
        <div class="drawer-count">${items.length}品</div>
        <span style="color:var(--gray)">${isOpen ? '▲' : '▼'}</span>
      </div>
      <div class="drawer-body">
        ${items.length ? items.map(item => `
        <div class="freezer-item">
          <span class="freezer-item-icon">${item.emoji || '❄️'}</span>
          <div class="freezer-item-info">
            <div class="freezer-item-name">${e(item.name)}</div>
            <div class="freezer-item-date">${item.date ? formatDate(item.date) : ''} ${item.note ? '· ' + e(item.note) : ''}</div>
          </div>
          <div class="freezer-item-qty">
            <button class="btn-round btn-minus" style="width:28px;height:28px;font-size:16px" data-fact="dec" data-fid="${item.id}">−</button>
            <span class="freezer-qty-val">${item.qty}</span>
            <button class="btn-round btn-plus"  style="width:28px;height:28px;font-size:16px" data-fact="inc" data-fid="${item.id}">＋</button>
          </div>
          <button class="btn btn-ghost btn-sm" data-fdel="${item.id}" style="padding:4px 8px;font-size:18px;background:none">🗑</button>
        </div>`) .join('') : `<p style="color:var(--text-sub);font-size:13px;text-align:center">空です</p>`}
        <button class="btn btn-ghost btn-sm w100 mt8" data-add-freezer="${id}">＋ 追加</button>
      </div>
    </div>`;
  }).join('');
}

// ── Render: Nutrition ─────────────────────────────────────────────────────────
function todayStr() { return new Date().toISOString().slice(0,10); }

function getLog(date) {
  let log = dailyLogs.find(l => l.date === date);
  if (!log) { log = { date, meals: [] }; dailyLogs.push(log); }
  return log;
}

function renderNutrition() {
  // date label
  const dt = new Date(nutritionDate + 'T00:00:00');
  const today = todayStr();
  const isToday = nutritionDate === today;
  const label = isToday ? `今日 (${dt.getMonth()+1}/${dt.getDate()})` : `${dt.getMonth()+1}月${dt.getDate()}日`;
  document.getElementById('nutrition-date-label').textContent = label;

  const log = getLog(nutritionDate);
  const totals = log.meals.reduce((a, m) => ({
    protein:  a.protein  + (m.protein  || 0),
    fat:      a.fat      + (m.fat      || 0),
    carbs:    a.carbs    + (m.carbs    || 0),
    calories: a.calories + (m.calories || 0),
  }), { protein: 0, fat: 0, carbs: 0, calories: 0 });

  const pct = (v, t) => t > 0 ? Math.min(100, Math.round(v / t * 100)) : 0;
  const rem = (v, t) => { const r = t - v; return r > 0 ? `あと ${Math.round(r*10)/10}` : `超過 ${Math.round((-r)*10)/10}`; };
  const remCls = (v, t) => v > t ? 'over' : 'ok';

  const cards = [
    { key:'protein',  label:'P タンパク質', unit:'g',   color:'var(--prot)', val:totals.protein,  tgt:targets.protein },
    { key:'fat',      label:'F 脂質',       unit:'g',   color:'var(--fat)',  val:totals.fat,      tgt:targets.fat },
    { key:'carbs',    label:'C 炭水化物',   unit:'g',   color:'var(--carb)', val:totals.carbs,    tgt:targets.carbs },
    { key:'calories', label:'カロリー',     unit:'kcal',color:'var(--kcal)', val:totals.calories, tgt:targets.calories, full:true },
  ];

  document.getElementById('pfc-summary').innerHTML = cards.map(c => `
    <div class="pfc-card${c.full?' full':''}">
      <div class="pfc-label">
        <span class="pfc-dot" style="background:${c.color}"></span>${c.label}
      </div>
      <div class="pfc-values">
        <span class="pfc-current" style="color:${c.color}">${Math.round(c.val*10)/10}<span style="font-size:13px;font-weight:500"> ${c.unit}</span></span>
        <span class="pfc-target">目標 ${c.tgt} ${c.unit}</span>
      </div>
      <div class="pfc-bar-wrap">
        <div class="pfc-bar" style="width:${pct(c.val,c.tgt)}%;background:${c.color}"></div>
      </div>
      <div class="pfc-remain ${remCls(c.val,c.tgt)}">${rem(c.val,c.tgt)} ${c.unit}</div>
    </div>`).join('');

  const list = document.getElementById('meal-log-list');
  if (!log.meals.length) {
    list.innerHTML = `<div class="empty" style="padding:24px"><div class="empty-icon">🍽️</div><p>食事を追加してみましょう</p></div>`;
    return;
  }

  list.innerHTML = MEAL_TIMES.map(time => {
    const meals = log.meals.filter(m => (m.mealTime || 'その他') === time);
    if (!meals.length) return '';
    const timeKcal = meals.reduce((s, m) => s + (m.calories || 0), 0);
    return `
      <div class="meal-time-group">
        <div class="meal-time-group-header">
          <span>${MEAL_TIME_ICON[time]} ${time}</span>
          <span class="kcal-sum">${Math.round(timeKcal)} kcal</span>
        </div>
        ${meals.map(m => `
        <div class="meal-item">
          <div class="meal-item-info">
            <div class="meal-item-name">${e(m.name)}${m.servings !== 1 ? ` <span style="font-size:12px;color:var(--text-sub)">${m.servings}人前</span>` : ''}</div>
            <div class="meal-item-pfc">P ${Math.round(m.protein||0)}g · F ${Math.round(m.fat||0)}g · C ${Math.round(m.carbs||0)}g</div>
          </div>
          <span class="meal-item-kcal">${Math.round(m.calories||0)} kcal</span>
          <button class="btn btn-ghost btn-sm" data-meal-del="${m.id}" style="padding:4px 8px;background:none;font-size:18px">🗑</button>
        </div>`).join('')}
      </div>`;
  }).join('');
}

function render() {
  if (currentTab === 'ingredients') renderIngredients();
  else if (currentTab === 'recipes') renderRecipes();
  else if (currentTab === 'freezer') renderFreezer();
  else if (currentTab === 'nutrition') { renderNutrition(); renderWeeklyPlan(); }
}

// ── Weekly Plan ───────────────────────────────────────────────────────────────
function calcDayNutrition(day) {
  return (weeklyPlan[day] || []).reduce((a, entry) => {
    const r = recipes.find(r => r.id === entry.recipeId);
    if (!r?.nutrition) return a;
    const s = entry.servings || 1;
    return {
      protein:  a.protein  + (r.nutrition.protein  || 0) * s,
      fat:      a.fat      + (r.nutrition.fat       || 0) * s,
      carbs:    a.carbs    + (r.nutrition.carbs     || 0) * s,
      calories: a.calories + (r.nutrition.calories  || 0) * s,
    };
  }, { protein:0, fat:0, carbs:0, calories:0 });
}

function renderWeeklyPlan() {
  const wrap = document.getElementById('week-plan-content');
  if (!wrap) return;

  // 週間サマリー（7日分kcalバー）
  const summaryHTML = `
    <div style="margin-bottom:16px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px">
        <h3 style="font-size:15px;font-weight:700">📆 週間カロリー概要</h3>
        <span style="font-size:12px;color:var(--text-sub)">目標 ${targets.calories}kcal/日</span>
      </div>
      <div class="week-summary-grid">
        ${WEEK_DAYS.map(d => {
          const n = calcDayNutrition(d);
          const kcal = Math.round(n.calories);
          const pct = targets.calories > 0 ? Math.min(100, kcal / targets.calories * 100) : 0;
          const cls = kcal === 0 ? '' : kcal > targets.calories ? 'over' : 'ok';
          return `<div class="week-summary-cell ${cls}">
            <div class="wday">${d}</div>
            <div class="wkcal">${kcal > 0 ? kcal : '—'}</div>
            <div class="wbar"><div class="wbar-fill" style="width:${pct}%"></div></div>
          </div>`;
        }).join('')}
      </div>
    </div>`;

  // 曜日選択ピル
  const dayPillsHTML = `
    <div class="week-day-scroll">
      ${WEEK_DAYS.map(d => {
        const n = calcDayNutrition(d);
        const kcal = Math.round(n.calories);
        return `<div class="week-day-pill${d === weekPlanDay ? ' active' : ''}" data-wday="${d}">
          <span>${d}</span>
          <span class="day-kcal">${kcal > 0 ? kcal+'kcal' : '未設定'}</span>
        </div>`;
      }).join('')}
    </div>`;

  // 選択された曜日の献立
  const dayEntries = weeklyPlan[weekPlanDay] || [];
  const dayNut = calcDayNutrition(weekPlanDay);

  const pfcBar = `
    <div style="background:var(--white);border:1px solid var(--gray-border);border-radius:12px;padding:12px;margin-bottom:16px">
      <div style="font-size:13px;font-weight:700;margin-bottom:8px">${weekPlanDay}曜日の栄養合計</div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center">
        ${[
          { label:'P', val:dayNut.protein, tgt:targets.protein, color:'var(--prot)', unit:'g' },
          { label:'F', val:dayNut.fat,     tgt:targets.fat,     color:'var(--fat)',  unit:'g' },
          { label:'C', val:dayNut.carbs,   tgt:targets.carbs,   color:'var(--carb)', unit:'g' },
          { label:'kcal', val:dayNut.calories, tgt:targets.calories, color:'var(--kcal)', unit:'' },
        ].map(c => {
          const pct = c.tgt > 0 ? Math.min(100, c.val/c.tgt*100) : 0;
          const over = c.val > c.tgt && c.tgt > 0;
          return `<div>
            <div style="font-size:11px;font-weight:600;color:${c.color}">${c.label}</div>
            <div style="font-size:14px;font-weight:700;color:${over?'var(--red)':c.color}">${Math.round(c.val*10)/10}${c.unit}</div>
            <div style="font-size:10px;color:var(--text-sub)">/${c.tgt}${c.unit}</div>
            <div style="height:4px;background:var(--gray-light);border-radius:2px;margin-top:4px;overflow:hidden">
              <div style="height:100%;width:${pct}%;background:${over?'var(--red)':c.color};border-radius:2px"></div>
            </div>
          </div>`;
        }).join('')}
      </div>
    </div>`;

  // 食事タイミング別献立リスト
  const mealGroupsHTML = MEAL_TIMES.map(time => {
    const entries = dayEntries.filter(en => en.mealTime === time);
    return `
      <div class="week-plan-group">
        <div class="week-plan-group-header">
          <span>${MEAL_TIME_ICON[time]} ${time}</span>
          <button type="button" class="btn btn-primary btn-sm" data-wpadd="${time}">＋ 追加</button>
        </div>
        ${entries.length ? entries.map(en => {
          const r = recipes.find(r => r.id === en.recipeId);
          if (!r) return '';
          const kcal = Math.round((r.nutrition?.calories||0) * en.servings);
          return `<div class="week-plan-item">
            <span style="font-size:18px">${r.emoji||'🍽️'}</span>
            <div class="week-plan-item-info">
              <div class="week-plan-item-name">${e(r.name)}</div>
              <div class="week-plan-item-pfc">${en.servings}人前 · ${kcal}kcal · P${Math.round((r.nutrition?.protein||0)*en.servings)}g F${Math.round((r.nutrition?.fat||0)*en.servings)}g C${Math.round((r.nutrition?.carbs||0)*en.servings)}g</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-wpdel="${en.id}" style="font-size:18px;background:none;padding:4px 8px">🗑</button>
          </div>`;
        }).join('') : `<p style="font-size:13px;color:var(--text-sub);padding:8px 0">未設定</p>`}
      </div>`;
  }).join('');

  wrap.innerHTML = summaryHTML + dayPillsHTML + pfcBar + mealGroupsHTML;
}

// 週間計画イベント
document.getElementById('nutrition-weekly').addEventListener('click', ev => {
  const dayPill = ev.target.closest('[data-wday]');
  if (dayPill) { weekPlanDay = dayPill.dataset.wday; renderWeeklyPlan(); return; }

  const addBtn = ev.target.closest('[data-wpadd]');
  if (addBtn) { openWpmModal(addBtn.dataset.wpadd); return; }

  const delBtn = ev.target.closest('[data-wpdel]');
  if (delBtn) {
    weeklyPlan[weekPlanDay] = weeklyPlan[weekPlanDay].filter(en => en.id !== delBtn.dataset.wpdel);
    save(); renderWeeklyPlan(); return;
  }
});

// モード切替
document.querySelector('.nutrition-mode-toggle').addEventListener('click', ev => {
  const btn = ev.target.closest('.nmode-btn');
  if (!btn) return;
  nutritionMode = btn.dataset.nmode;
  document.querySelectorAll('.nmode-btn').forEach(b => b.classList.toggle('active', b === btn));
  document.getElementById('nutrition-daily').style.display  = nutritionMode === 'daily'  ? '' : 'none';
  document.getElementById('nutrition-weekly').style.display = nutritionMode === 'weekly' ? '' : 'none';
  if (nutritionMode === 'weekly') renderWeeklyPlan();
});

// ── Week Plan Add Modal ────────────────────────────────────────────────────────
function openWpmModal(mealTime) {
  wpmMealTime = mealTime;
  wpmRecipeId = null;
  wpmRecipeCat = 'all';
  document.getElementById('wpm-title').textContent = `${MEAL_TIME_ICON[mealTime]} ${weekPlanDay}曜日 ${mealTime}`;
  document.getElementById('wpm-servings').value = 1;
  document.getElementById('wpm-selected').style.display = 'none';
  document.querySelectorAll('[data-wpmtime]').forEach(b => b.classList.toggle('active', b.dataset.wpmtime === mealTime));
  renderWpmRecipeList();
  openModal('week-plan-modal');
}

function renderWpmRecipeList() {
  const cats = ['all', ...RECIPE_CATS];
  document.querySelector('.wpm-cat-scroll').innerHTML = cats.map(c =>
    `<button type="button" class="cat-pill${c === wpmRecipeCat ? ' active' : ''}" data-wpmcat="${c}" style="font-size:12px;padding:5px 12px">
      ${c === 'all' ? '🍽️ すべて' : (RECIPE_CAT_EMOJI[c]||'') + ' ' + c}
    </button>`
  ).join('');
  const filtered = recipes.filter(r => wpmRecipeCat === 'all' || r.category === wpmRecipeCat);
  const list = document.getElementById('wpm-recipe-list');
  if (!filtered.length) { list.innerHTML = `<p style="text-align:center;color:var(--text-sub);font-size:13px;padding:12px">レシピがありません</p>`; return; }
  list.innerHTML = filtered.map(r => {
    const sel = r.id === wpmRecipeId;
    const kcal = r.nutrition?.calories ? ` · ${r.nutrition.calories}kcal/人前` : '';
    return `<button type="button" data-wpmrecipe="${r.id}"
      style="text-align:left;padding:9px 12px;border-radius:8px;border:1.5px solid ${sel?'var(--green)':'var(--gray-border)'};background:${sel?'var(--green-light)':'var(--white)'};cursor:pointer;font-size:13px;font-weight:${sel?700:500};color:${sel?'var(--green)':'var(--text)'}">
      ${e(r.name)}<span style="color:var(--text-sub);font-weight:400">${kcal}</span>
    </button>`;
  }).join('');
}

document.getElementById('week-plan-modal').addEventListener('click', ev => {
  const catBtn = ev.target.closest('[data-wpmcat]');
  if (catBtn) { wpmRecipeCat = catBtn.dataset.wpmcat; renderWpmRecipeList(); return; }

  const timeBtn = ev.target.closest('[data-wpmtime]');
  if (timeBtn) {
    wpmMealTime = timeBtn.dataset.wpmtime;
    document.querySelectorAll('[data-wpmtime]').forEach(b => b.classList.toggle('active', b === timeBtn));
    return;
  }

  const recipeBtn = ev.target.closest('[data-wpmrecipe]');
  if (recipeBtn) {
    wpmRecipeId = recipeBtn.dataset.wpmrecipe === wpmRecipeId ? null : recipeBtn.dataset.wpmrecipe;
    const r = recipes.find(r => r.id === wpmRecipeId);
    const sel = document.getElementById('wpm-selected');
    if (r) { sel.style.display = ''; sel.textContent = `✓ ${r.name}`; }
    else sel.style.display = 'none';
    renderWpmRecipeList();
  }
});

document.getElementById('wpm-save-btn').addEventListener('click', () => {
  if (!wpmRecipeId) return;
  const servings = parseFloat(document.getElementById('wpm-servings').value) || 1;
  weeklyPlan[weekPlanDay].push({ id: uid(), recipeId: wpmRecipeId, mealTime: wpmMealTime, servings });
  save();
  closeModal('week-plan-modal');
  renderWeeklyPlan();
});

function e(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function formatDate(d) { const dt = new Date(d); return `${dt.getMonth()+1}/${dt.getDate()}`; }

// ── Ingredient events ─────────────────────────────────────────────────────────
document.getElementById('ingredients-view').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-act]');
  if (btn) {
    const id = btn.dataset.id;
    const item = ingredients.find(i => i.id === id);
    if (!item) return;
    if (btn.dataset.act === 'inc') item.quantity++;
    else item.quantity = Math.max(0, item.quantity - 1);
    save();
    renderIngredients();
    return;
  }

  const card = ev.target.closest('.ing-card');
  if (card && !ev.target.closest('[data-act]')) openIngModal(card.dataset.id);

  const pill = ev.target.closest('.cat-pill');
  if (pill) { ingCategory = pill.dataset.cat; renderIngredients(); }
});

document.querySelector('.ing-search input').addEventListener('input', ev => {
  ingSearch = ev.target.value;
  renderIngredients();
});

document.getElementById('add-ing-btn').addEventListener('click', () => openIngModal(null));

// ── Ingredient modal ──────────────────────────────────────────────────────────
function openIngModal(id) {
  const item = id ? ingredients.find(i => i.id === id) : null;
  const modal = document.getElementById('ing-modal');
  modal.querySelector('#ing-form-name').value = item?.name || '';
  modal.querySelector('#ing-form-qty').value  = item?.quantity ?? 1;
  modal.querySelector('#ing-form-unit').value = item?.unit || '個';
  modal.querySelector('#ing-form-cat').value  = item?.category || '野菜';
  modal.querySelector('#ing-form-emoji').value= item?.emoji || '';
  modal.querySelector('#ing-form-low').value  = item?.lowAlert ?? 1;
  modal.querySelector('#ing-modal-title').textContent = item ? '食材を編集' : '食材を追加';
  const delBtn = modal.querySelector('#ing-del-btn');
  delBtn.style.display = item ? '' : 'none';
  delBtn.dataset.id = id || '';
  modal.dataset.editId = id || '';

  // 使用レシピ
  const recipeSection = modal.querySelector('#ing-used-recipes');
  if (item) {
    const norm = item.name.replace(/\s/g,'').toLowerCase();
    const used = recipes.filter(r =>
      (r.ingredients || []).some(ri => {
        const rn = ri.name.replace(/\s/g,'').toLowerCase();
        return rn.includes(norm) || norm.includes(rn);
      })
    );
    recipeSection.style.display = '';
    recipeSection.dataset.ingId = id;
    renderIngUsedRecipes(recipeSection, used, 'all');
  } else {
    recipeSection.style.display = 'none';
  }

  openModal('ing-modal');
}

function renderIngUsedRecipes(section, used, activeCat) {
  const usedCats = ['all', ...RECIPE_CATS.filter(c => used.some(r => (r.category||'その他') === c || (c==='その他' && !r.category)))];
  // カテゴリーに属さないものは「その他」扱い
  const filtered = activeCat === 'all' ? used : used.filter(r => (r.category || 'その他') === activeCat);

  section.innerHTML =
    `<div style="font-size:13px;font-weight:600;color:var(--text-sub);margin-bottom:10px">📋 使用レシピ（${used.length}件）</div>` +
    (used.length === 0 ? `<p style="font-size:13px;color:var(--text-sub)">使用レシピなし</p>` :
      `<div class="cat-scroll" style="margin-bottom:10px">` +
        usedCats.map(c =>
          `<button type="button" class="cat-pill${c === activeCat ? ' active' : ''}" data-urcat="${c}">
            ${c === 'all' ? `🍽️ すべて(${used.length})` : (RECIPE_CAT_EMOJI[c]||'') + ' ' + c + `(${used.filter(r=>(r.category||'その他')===c).length})`}
          </button>`
        ).join('') +
      `</div>` +
      (filtered.length
        ? filtered.map(r => `
            <div class="ing-recipe-link" data-recipe-id="${r.id}">
              <span style="font-size:18px">${r.emoji||'🍽️'}</span>
              <span style="flex:1;font-size:14px;font-weight:600">${e(r.name)}</span>
              <span style="font-size:12px;color:var(--text-sub)">${r.category||'その他'}</span>
              <span style="font-size:12px;color:var(--gray)">›</span>
            </div>`).join('')
        : `<p style="font-size:13px;color:var(--text-sub)">該当レシピなし</p>`
      )
    );
}

document.getElementById('ing-modal').addEventListener('click', ev => {
  const link = ev.target.closest('.ing-recipe-link');
  if (link) {
    closeModal('ing-modal');
    openRecipeDetail(link.dataset.recipeId);
    return;
  }
  const catBtn = ev.target.closest('[data-urcat]');
  if (catBtn) {
    const section = document.getElementById('ing-used-recipes');
    const ingId = section.dataset.ingId;
    const item = ingredients.find(i => i.id === ingId);
    if (!item) return;
    const norm = item.name.replace(/\s/g,'').toLowerCase();
    const used = recipes.filter(r =>
      (r.ingredients||[]).some(ri => {
        const rn = ri.name.replace(/\s/g,'').toLowerCase();
        return rn.includes(norm) || norm.includes(rn);
      })
    );
    renderIngUsedRecipes(section, used, catBtn.dataset.urcat);
  }
});

document.getElementById('ing-save-btn').addEventListener('click', () => {
  const modal = document.getElementById('ing-modal');
  const id = modal.dataset.editId;
  const data = {
    name:     modal.querySelector('#ing-form-name').value.trim(),
    quantity: +modal.querySelector('#ing-form-qty').value,
    unit:     modal.querySelector('#ing-form-unit').value.trim(),
    category: modal.querySelector('#ing-form-cat').value,
    emoji:    modal.querySelector('#ing-form-emoji').value.trim(),
    lowAlert: +modal.querySelector('#ing-form-low').value,
  };
  if (!data.name) { modal.querySelector('#ing-form-name').focus(); return; }
  if (id) Object.assign(ingredients.find(i => i.id === id), data);
  else ingredients.push({ id: uid(), ...data });
  save();
  closeModal('ing-modal');
  renderIngredients();
});

document.getElementById('ing-del-btn').addEventListener('click', function() {
  if (!confirm('この食材を削除しますか？')) return;
  ingredients = ingredients.filter(i => i.id !== this.dataset.id);
  save();
  closeModal('ing-modal');
  renderIngredients();
});

// ── Recipe events ─────────────────────────────────────────────────────────────
document.getElementById('recipes-view').addEventListener('click', ev => {
  const pill = ev.target.closest('[data-rcat]');
  if (pill) { recipeCat = pill.dataset.rcat; renderRecipes(); return; }

  const card = ev.target.closest('.recipe-card');
  if (card) openRecipeDetail(card.dataset.id);
});

document.querySelector('.recipe-search').addEventListener('input', () => renderRecipes());
document.getElementById('add-recipe-btn').addEventListener('click', () => openRecipeEditModal(null));

// ── Recipe edit modal ─────────────────────────────────────────────────────────
function openRecipeEditModal(id) {
  const item = id ? recipes.find(r => r.id === id) : null;
  const modal = document.getElementById('recipe-edit-modal');
  modal.dataset.editId = id || '';
  modal.querySelector('#re-name').value     = item?.name || '';
  modal.querySelector('#re-category').value = item?.category || '';
  modal.querySelector('#re-servings').value = item?.servings || 2;
  modal.querySelector('#re-protein').value  = item?.nutrition?.protein  || '';
  modal.querySelector('#re-fat').value      = item?.nutrition?.fat      || '';
  modal.querySelector('#re-carbs').value    = item?.nutrition?.carbs    || '';
  modal.querySelector('#re-calories').value = item?.nutrition?.calories || '';
  modal.querySelector('#re-tags').value     = (item?.tags||[]).join(', ');
  modal.querySelector('#re-steps').value    = item?.steps || '';
  modal.querySelector('#re-modal-title').textContent = item ? 'レシピを編集' : 'レシピを追加';
  // 複数写真: photos配列 または 旧photo単体を移行
  recipePhotos = item?.photos ? [...item.photos] : (item?.photo ? [item.photo] : []);
  renderPhotoRow();

  // ingredients lines
  const container = modal.querySelector('#re-ings');
  const ings = item?.ingredients || [];
  container.innerHTML = '';
  if (ings.length) ings.forEach(ing => addIngLine(container, ing));
  else addIngLine(container, null);

  const delBtn = modal.querySelector('#re-del-btn');
  delBtn.style.display = id ? '' : 'none';
  delBtn.dataset.id = id || '';

  openModal('recipe-edit-modal');
}

function addIngLine(container, ing) {
  const div = document.createElement('div');
  div.className = 'ing-line';
  div.innerHTML = `
    <input type="text" class="re-ing-name" placeholder="食材名" value="${e(ing?.name||'')}">
    <button type="button" class="btn btn-ghost btn-icon re-ing-pick" title="食材から選ぶ" style="flex-shrink:0;font-size:16px">📦</button>
    <input type="number" class="re-ing-amt amt" placeholder="量" value="${ing?.amount||''}" min="0" step="0.1">
    <input type="text" class="re-ing-unit unit" placeholder="単位" value="${e(ing?.unit||'')}">
    <button type="button" class="btn btn-ghost btn-icon" data-rm-ing style="flex-shrink:0">✕</button>`;
  div.querySelector('[data-rm-ing]').addEventListener('click', () => div.remove());
  div.querySelector('.re-ing-pick').addEventListener('click', () => openIngPicker(div));
  container.appendChild(div);
}

// ── Ingredient Picker ─────────────────────────────────────────────────────────
let ingPickerTarget = null;
let ingPickerCat = 'all';

function openIngPicker(lineEl) {
  ingPickerTarget = lineEl;
  ingPickerCat = 'all';
  document.getElementById('ing-picker-search').value = '';
  renderIngPicker();
  openModal('ing-picker-modal');
}

function renderIngPicker() {
  const search = document.getElementById('ing-picker-search').value.toLowerCase();
  const cats = ['all', ...CATS];
  document.getElementById('ing-picker-cats').innerHTML = cats.map(c =>
    `<button type="button" class="cat-pill${c === ingPickerCat ? ' active' : ''}" data-ipcat="${c}">
      ${c === 'all' ? '🍽️ すべて' : (CAT_EMOJI[c]||'') + ' ' + c}
    </button>`
  ).join('');

  const filtered = ingredients.filter(i => {
    const matchCat = ingPickerCat === 'all' || i.category === ingPickerCat;
    const matchSearch = !search || i.name.toLowerCase().includes(search);
    return matchCat && matchSearch;
  });

  const list = document.getElementById('ing-picker-list');
  if (!filtered.length) {
    list.innerHTML = `<p style="text-align:center;color:var(--text-sub);font-size:13px;padding:16px">見つかりません</p>`;
    return;
  }
  list.innerHTML = filtered.map(i => `
    <button type="button" data-ipselect="${i.id}"
      style="text-align:left;padding:10px 14px;border-radius:10px;border:1.5px solid var(--gray-border);background:var(--white);cursor:pointer;font-size:14px;font-weight:500;display:flex;align-items:center;gap:10px;width:100%">
      <span style="font-size:20px">${i.emoji || CAT_EMOJI[i.category] || '📦'}</span>
      <span style="flex:1">${e(i.name)}</span>
      <span style="font-size:12px;color:var(--text-sub)">${e(i.unit||'個')}</span>
    </button>`).join('');
}

document.getElementById('ing-picker-modal').addEventListener('click', ev => {
  const catBtn = ev.target.closest('[data-ipcat]');
  if (catBtn) { ingPickerCat = catBtn.dataset.ipcat; renderIngPicker(); return; }

  const selBtn = ev.target.closest('[data-ipselect]');
  if (selBtn) {
    const item = ingredients.find(i => i.id === selBtn.dataset.ipselect);
    if (item && ingPickerTarget) {
      ingPickerTarget.querySelector('.re-ing-name').value = item.name;
      ingPickerTarget.querySelector('.re-ing-unit').value = item.unit || '個';
    }
    closeModal('ing-picker-modal');
  }
});

document.getElementById('ing-picker-search').addEventListener('input', renderIngPicker);

document.getElementById('re-add-ing').addEventListener('click', () => {
  addIngLine(document.getElementById('re-ings'), null);
});

let recipePhotos = []; // array of base64

function renderPhotoRow() {
  const row = document.getElementById('re-photos-row');
  row.innerHTML = recipePhotos.map((src, i) => `
    <div class="photo-thumb-wrap">
      <img src="${src}" alt="">
      <button type="button" class="photo-thumb-del" data-photo-del="${i}">✕</button>
    </div>`).join('') +
    `<div class="photo-add-btn" id="re-photo-add-btn">
      <span>📷</span><span>追加</span>
    </div>`;
}

document.getElementById('re-photos-row').addEventListener('click', ev => {
  const delBtn = ev.target.closest('[data-photo-del]');
  if (delBtn) {
    recipePhotos.splice(+delBtn.dataset.photoDel, 1);
    renderPhotoRow();
    return;
  }
  if (ev.target.closest('#re-photo-add-btn')) {
    document.getElementById('re-photo-input').click();
  }
});

function resizePhoto(file, maxPx = 900, quality = 0.75) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w > maxPx || h > maxPx) {
          if (w > h) { h = Math.round(h * maxPx / w); w = maxPx; }
          else { w = Math.round(w * maxPx / h); h = maxPx; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

document.getElementById('re-photo-input').addEventListener('change', function() {
  const files = Array.from(this.files);
  if (!files.length) return;
  let loaded = 0;
  files.forEach(file => {
    resizePhoto(file).then(dataUrl => {
      recipePhotos.push(dataUrl);
      loaded++;
      if (loaded === files.length) renderPhotoRow();
    });
  });
  this.value = '';
});

document.getElementById('re-save-btn').addEventListener('click', () => {
  const modal = document.getElementById('recipe-edit-modal');
  const id = modal.dataset.editId;
  const nameVal = modal.querySelector('#re-name').value.trim();
  if (!nameVal) { modal.querySelector('#re-name').focus(); return; }

  const ingLines = modal.querySelectorAll('.ing-line');
  const ings = Array.from(ingLines).map(l => ({
    name:   l.querySelector('.re-ing-name').value.trim(),
    amount: parseFloat(l.querySelector('.re-ing-amt').value) || 0,
    unit:   l.querySelector('.re-ing-unit').value.trim(),
  })).filter(i => i.name);

  const tagsRaw = modal.querySelector('#re-tags').value;
  const data = {
    name:        nameVal,
    category:    modal.querySelector('#re-category').value,
    servings:    +modal.querySelector('#re-servings').value || 1,
    nutrition: {
      protein:  parseFloat(modal.querySelector('#re-protein').value)  || 0,
      fat:      parseFloat(modal.querySelector('#re-fat').value)      || 0,
      carbs:    parseFloat(modal.querySelector('#re-carbs').value)    || 0,
      calories: parseFloat(modal.querySelector('#re-calories').value) || 0,
    },
    tags:        tagsRaw ? tagsRaw.split(',').map(t => t.trim()).filter(Boolean) : [],
    steps:       modal.querySelector('#re-steps').value.trim(),
    photos:      [...recipePhotos],
    ingredients: ings,
  };
  if (id) Object.assign(recipes.find(r => r.id === id), data);
  else recipes.push({ id: uid(), emoji: '🍽️', ...data });
  save();
  const usedKB = storageUsageKB();
  if (usedKB > 4000) showToast(`⚠️ ストレージ残り僅か（${usedKB}KB/5120KB使用中）`, 4000);
  closeModal('recipe-edit-modal');
  renderRecipes();
});

document.getElementById('re-del-btn').addEventListener('click', function() {
  if (!confirm('このレシピを削除しますか？')) return;
  recipes = recipes.filter(r => r.id !== this.dataset.id);
  save();
  closeModal('recipe-edit-modal');
  renderRecipes();
});

// ── Recipe detail modal ───────────────────────────────────────────────────────
function openRecipeDetail(id) {
  const recipe = recipes.find(r => r.id === id);
  if (!recipe) return;
  const modal = document.getElementById('recipe-detail-modal');
  modal.dataset.recipeId = id;

  const photos = recipe.photos?.length ? recipe.photos : (recipe.photo ? [recipe.photo] : []);
  const thumb = photos.length
    ? `<div class="photo-carousel" id="rd-carousel">${photos.map(p => `<img src="${p}" alt="">`).join('')}</div>
       ${photos.length > 1 ? `<div class="photo-carousel-dots" id="rd-dots">${photos.map((_,i) => `<span data-idx="${i}"${i===0?' class="active"':''}></span>`).join('')}</div>` : ''}`
    : `<div class="recipe-detail-img">${recipe.emoji || '🍽️'}</div>`;

  const ingRows = (recipe.ingredients || []).map(ing => {
    const stock = findStockMatch(ing.name);
    const enough = stock === null || stock >= ing.amount;
    return `<div class="ing-row">
      <span>${e(ing.name)}</span>
      <span class="${enough ? '' : 'text-red'}">${ing.amount} ${e(ing.unit)}
        ${stock !== null ? `<span style="color:var(--gray-light);background:var(--gray);padding:1px 6px;border-radius:10px;font-size:11px;margin-left:4px">在庫:${stock}</span>` : ''}
      </span>
    </div>`;
  }).join('') || '<p style="color:var(--text-sub);font-size:13px">食材未登録</p>';

  const steps = recipe.steps
    ? recipe.steps.split('\n').filter(s => s.trim()).map((s, i) =>
        `<div class="step-item"><div class="step-num">${i+1}</div><div>${e(s)}</div></div>`).join('')
    : '<p style="color:var(--text-sub);font-size:13px">手順未登録</p>';

  modal.querySelector('.recipe-detail-content').innerHTML = `
    ${thumb}
    <h2>${e(recipe.name)}</h2>
    <p style="color:var(--text-sub);font-size:13px;margin-top:4px">${recipe.servings||1}人前</p>
    <div class="recipe-tags mt8">${(recipe.tags||[]).map(t=>`<span class="tag">${e(t)}</span>`).join('')}</div>
    <div class="section-title">食材</div>
    <div id="detail-ings">${ingRows}</div>
    <div class="section-title">手順</div>
    <div>${steps}</div>
    <div class="mt16" style="display:flex;gap:8px">
      <button class="btn btn-primary w100" id="cook-btn">🍳 作った！（在庫を減らす）</button>
    </div>
    <div class="mt8" style="display:flex;gap:8px">
      <button class="btn btn-ghost w100" id="freeze-from-recipe-btn">❄️ 冷凍庫に保存</button>
      <button class="btn btn-ghost" id="edit-recipe-btn">✏️</button>
    </div>`;

  // カルーセルドット更新
  const carousel = modal.querySelector('#rd-carousel');
  const dotsWrap = modal.querySelector('#rd-dots');
  if (carousel && dotsWrap && photos.length > 1) {
    const dots = dotsWrap.querySelectorAll('span');
    carousel.addEventListener('scroll', () => {
      const idx = Math.round(carousel.scrollLeft / carousel.offsetWidth);
      dots.forEach((d, i) => d.classList.toggle('active', i === idx));
    }, { passive: true });
    dotsWrap.addEventListener('click', ev => {
      const dot = ev.target.closest('[data-idx]');
      if (dot) carousel.scrollTo({ left: +dot.dataset.idx * carousel.offsetWidth, behavior: 'smooth' });
    });
  }

  modal.querySelector('#cook-btn').addEventListener('click', () => openCookModal(recipe));
  modal.querySelector('#freeze-from-recipe-btn').addEventListener('click', () => {
    closeModal('recipe-detail-modal');
    openFreezerAddModal(null, recipe.name, recipe.emoji||'🍽️');
  });
  modal.querySelector('#edit-recipe-btn').addEventListener('click', () => {
    closeModal('recipe-detail-modal');
    openRecipeEditModal(id);
  });

  openModal('recipe-detail-modal');
}

function findStockMatch(name) {
  const norm = name.replace(/\s/g,'').toLowerCase();
  const found = ingredients.find(i => i.name.replace(/\s/g,'').toLowerCase().includes(norm) || norm.includes(i.name.replace(/\s/g,'').toLowerCase()));
  return found ? found.quantity : null;
}

let cookTargetRecipe = null;

function openCookModal(recipe) {
  cookTargetRecipe = recipe;
  const defaultServings = recipe.servings || 1;
  document.getElementById('cook-modal-recipe-name').textContent = recipe.name;
  document.getElementById('cook-servings').value = defaultServings;
  updateCookPreview(recipe, defaultServings);
  openModal('cook-modal');
}

function updateCookPreview(recipe, servings) {
  const ratio = servings / (recipe.servings || 1);
  const ings = (recipe.ingredients || []).filter(i => i.name);
  const preview = document.getElementById('cook-preview');
  if (!ings.length) { preview.textContent = '食材の登録なし'; return; }
  preview.innerHTML = '<div style="font-weight:600;margin-bottom:6px">減らす食材：</div>' +
    ings.map(ing => {
      const need = Math.round(ing.amount * ratio * 10) / 10;
      const stock = findStockMatch(ing.name);
      const short = stock !== null && stock < need;
      return `<div style="color:${short ? 'var(--red)' : 'var(--text)'}">
        ${ing.name} ${need}${ing.unit}${stock !== null ? ` （在庫:${stock}）` : ''}${short ? ' ⚠️' : ''}
      </div>`;
    }).join('');
}

document.getElementById('cook-servings').addEventListener('input', function() {
  if (cookTargetRecipe) updateCookPreview(cookTargetRecipe, +this.value || 1);
});

document.getElementById('cook-confirm-btn').addEventListener('click', () => {
  const recipe = cookTargetRecipe;
  if (!recipe) return;
  const servings = parseFloat(document.getElementById('cook-servings').value) || 1;
  const ratio = servings / (recipe.servings || 1);
  const ings = recipe.ingredients || [];

  const lacking = ings.filter(ing => {
    const need = ing.amount * ratio;
    const stock = findStockMatch(ing.name);
    return stock !== null && stock < need;
  });
  if (lacking.length) {
    const msg = lacking.map(i => `・${i.name}（必要:${Math.round(i.amount*ratio*10)/10}${i.unit}）`).join('\n');
    if (!confirm(`以下の食材が不足しています。\n${msg}\n\nそれでも作りますか？`)) return;
  }

  ings.forEach(ing => {
    const item = ingredients.find(i => {
      const n = i.name.replace(/\s/g,'').toLowerCase();
      const q = ing.name.replace(/\s/g,'').toLowerCase();
      return n.includes(q) || q.includes(n);
    });
    if (item) item.quantity = Math.max(0, item.quantity - (ing.amount * ratio || 1));
  });
  save();
  closeModal('cook-modal');
  closeModal('recipe-detail-modal');
  renderIngredients();
  alert('✅ 在庫を更新しました！');
});

// ── Freezer events ────────────────────────────────────────────────────────────
document.querySelector('.freezer-wrap').addEventListener('click', ev => {
  const toggle = ev.target.closest('[data-toggle]');
  if (toggle) {
    const id = +toggle.dataset.toggle;
    if (openDrawers.has(id)) openDrawers.delete(id); else openDrawers.add(id);
    renderFreezer();
    return;
  }
  const addBtn = ev.target.closest('[data-add-freezer]');
  if (addBtn) { openFreezerAddModal(+addBtn.dataset.addFreezer); return; }

  const factBtn = ev.target.closest('[data-fact]');
  if (factBtn) {
    const fid = factBtn.dataset.fid;
    const item = freezer.find(f => f.id === fid);
    if (!item) return;
    if (factBtn.dataset.fact === 'inc') item.qty++;
    else { item.qty = Math.max(0, item.qty - 1); if (item.qty === 0 && confirm('数量が0になりました。削除しますか？')) freezer = freezer.filter(f => f.id !== fid); }
    save(); renderFreezer(); return;
  }

  const delBtn = ev.target.closest('[data-fdel]');
  if (delBtn) {
    if (!confirm('削除しますか？')) return;
    freezer = freezer.filter(f => f.id !== delBtn.dataset.fdel);
    save(); renderFreezer();
  }
});

document.getElementById('add-freezer-btn').addEventListener('click', () => openFreezerAddModal(1));

function openFreezerAddModal(drawerId, name='', emoji='') {
  const modal = document.getElementById('freezer-modal');
  modal.querySelector('#fm-name').value   = name;
  modal.querySelector('#fm-emoji').value  = emoji;
  modal.querySelector('#fm-qty').value    = 1;
  modal.querySelector('#fm-drawer').value = drawerId || 1;
  modal.querySelector('#fm-date').value   = new Date().toISOString().slice(0,10);
  modal.querySelector('#fm-note').value   = '';
  openModal('freezer-modal');
}

document.getElementById('freezer-save-btn').addEventListener('click', () => {
  const modal = document.getElementById('freezer-modal');
  const item = {
    id:       uid(),
    drawerId: +modal.querySelector('#fm-drawer').value,
    name:     modal.querySelector('#fm-name').value.trim(),
    emoji:    modal.querySelector('#fm-emoji').value.trim() || '❄️',
    qty:      +modal.querySelector('#fm-qty').value || 1,
    date:     modal.querySelector('#fm-date').value,
    note:     modal.querySelector('#fm-note').value.trim(),
  };
  if (!item.name) { modal.querySelector('#fm-name').focus(); return; }
  freezer.push(item);
  save();
  closeModal('freezer-modal');
  openDrawers.add(item.drawerId);
  renderFreezer();
});

// ── Nutrition events ──────────────────────────────────────────────────────────
document.getElementById('date-prev').addEventListener('click', () => {
  const d = new Date(nutritionDate + 'T00:00:00');
  d.setDate(d.getDate() - 1);
  nutritionDate = d.toISOString().slice(0,10);
  renderNutrition();
});
document.getElementById('date-next').addEventListener('click', () => {
  const d = new Date(nutritionDate + 'T00:00:00');
  d.setDate(d.getDate() + 1);
  nutritionDate = d.toISOString().slice(0,10);
  renderNutrition();
});

document.getElementById('open-targets-btn').addEventListener('click', () => {
  document.getElementById('tgt-protein').value  = targets.protein;
  document.getElementById('tgt-fat').value      = targets.fat;
  document.getElementById('tgt-carbs').value    = targets.carbs;
  document.getElementById('tgt-calories').value = targets.calories;
  openModal('targets-modal');
});
document.getElementById('targets-save-btn').addEventListener('click', () => {
  targets = {
    protein:  parseFloat(document.getElementById('tgt-protein').value)  || 0,
    fat:      parseFloat(document.getElementById('tgt-fat').value)      || 0,
    carbs:    parseFloat(document.getElementById('tgt-carbs').value)    || 0,
    calories: parseFloat(document.getElementById('tgt-calories').value) || 0,
  };
  save();
  closeModal('targets-modal');
  renderNutrition();
});

function renderMealRecipeList() {
  const cats = ['all', ...RECIPE_CATS];
  document.querySelector('.meal-cat-scroll').innerHTML = cats.map(c =>
    `<button type="button" class="cat-pill${c === mealRecipeCat ? ' active' : ''}" data-mcat="${c}" style="font-size:12px;padding:5px 12px">
      ${c === 'all' ? '🍽️ すべて' : (RECIPE_CAT_EMOJI[c]||'') + ' ' + c}
    </button>`
  ).join('');

  const filtered = recipes.filter(r => mealRecipeCat === 'all' || r.category === mealRecipeCat);
  const list = document.getElementById('meal-recipe-list');
  if (!filtered.length) {
    list.innerHTML = `<p style="font-size:13px;color:var(--text-sub);text-align:center;padding:12px">レシピがありません</p>`;
    return;
  }
  list.innerHTML = filtered.map(r => {
    const kcal = r.nutrition?.calories ? ` · ${r.nutrition.calories}kcal/人前` : '';
    const catLabel = r.category ? ` <span style="font-size:10px;color:var(--text-sub)">${r.category}</span>` : '';
    const isSelected = r.id === selectedMealRecipeId;
    return `<button type="button" data-mrecipe="${r.id}"
      style="text-align:left;padding:9px 12px;border-radius:8px;border:1.5px solid ${isSelected ? 'var(--green)' : 'var(--gray-border)'};background:${isSelected ? 'var(--green-light)' : 'var(--white)'};cursor:pointer;font-size:13px;font-weight:${isSelected ? '700' : '500'};color:${isSelected ? 'var(--green)' : 'var(--text)'}">
      ${e(r.name)}${catLabel}<span style="color:var(--text-sub);font-weight:400">${kcal}</span>
    </button>`;
  }).join('');
}

document.getElementById('add-meal-btn').addEventListener('click', () => {
  selectedMealRecipeId = null;
  mealRecipeCat = 'all';
  // default meal time by current hour
  const h = new Date().getHours();
  selectedMealTime = h < 10 ? '朝食' : h < 15 ? '昼食' : h < 21 ? '夕食' : 'その他';
  document.querySelectorAll('.meal-time-btn').forEach(b => b.classList.toggle('active', b.dataset.mtime === selectedMealTime));
  document.getElementById('meal-name').value     = '';
  document.getElementById('meal-servings').value = 1;
  document.getElementById('meal-protein').value  = '';
  document.getElementById('meal-fat').value      = '';
  document.getElementById('meal-carbs').value    = '';
  document.getElementById('meal-calories').value = '';
  document.getElementById('meal-selected-recipe').style.display = 'none';
  openModal('meal-modal');
  renderMealRecipeList();
});

document.getElementById('meal-modal').addEventListener('click', ev => {
  const timeBtn = ev.target.closest('.meal-time-btn');
  if (timeBtn) {
    selectedMealTime = timeBtn.dataset.mtime;
    document.querySelectorAll('.meal-time-btn').forEach(b => b.classList.toggle('active', b === timeBtn));
  }
}, true);

document.getElementById('meal-modal').addEventListener('click', ev => {
  const catBtn = ev.target.closest('[data-mcat]');
  if (catBtn) { mealRecipeCat = catBtn.dataset.mcat; renderMealRecipeList(); return; }

  const recipeBtn = ev.target.closest('[data-mrecipe]');
  if (recipeBtn) {
    const rid = recipeBtn.dataset.mrecipe;
    selectedMealRecipeId = selectedMealRecipeId === rid ? null : rid;
    const recipe = recipes.find(r => r.id === selectedMealRecipeId);
    if (recipe) {
      document.getElementById('meal-name').value = recipe.name;
      document.getElementById('meal-selected-name').textContent = `✓ ${recipe.name}`;
      document.getElementById('meal-selected-recipe').style.display = 'flex';
      fillMealPfc();
    } else {
      document.getElementById('meal-selected-recipe').style.display = 'none';
    }
    renderMealRecipeList();
  }
});

document.getElementById('meal-clear-recipe').addEventListener('click', () => {
  selectedMealRecipeId = null;
  document.getElementById('meal-selected-recipe').style.display = 'none';
  document.getElementById('meal-protein').value  = '';
  document.getElementById('meal-fat').value      = '';
  document.getElementById('meal-carbs').value    = '';
  document.getElementById('meal-calories').value = '';
  renderMealRecipeList();
});

function fillMealPfc() {
  if (!selectedMealRecipeId) return;
  const recipe = recipes.find(r => r.id === selectedMealRecipeId);
  if (!recipe?.nutrition) return;
  const servings = parseFloat(document.getElementById('meal-servings').value) || 1;
  const n = recipe.nutrition;
  document.getElementById('meal-protein').value  = Math.round(n.protein  * servings * 10) / 10;
  document.getElementById('meal-fat').value      = Math.round(n.fat      * servings * 10) / 10;
  document.getElementById('meal-carbs').value    = Math.round(n.carbs    * servings * 10) / 10;
  document.getElementById('meal-calories').value = Math.round(n.calories * servings);
}

document.getElementById('meal-servings').addEventListener('input', fillMealPfc);

document.getElementById('meal-save-btn').addEventListener('click', () => {
  const name = document.getElementById('meal-name').value.trim();
  if (!name) { document.getElementById('meal-name').focus(); return; }
  const meal = {
    id:       uid(),
    recipeId: selectedMealRecipeId || null,
    mealTime: selectedMealTime,
    name,
    servings: parseFloat(document.getElementById('meal-servings').value) || 1,
    protein:  parseFloat(document.getElementById('meal-protein').value)  || 0,
    fat:      parseFloat(document.getElementById('meal-fat').value)      || 0,
    carbs:    parseFloat(document.getElementById('meal-carbs').value)    || 0,
    calories: parseFloat(document.getElementById('meal-calories').value) || 0,
  };
  getLog(nutritionDate).meals.push(meal);
  save();
  closeModal('meal-modal');
  renderNutrition();
});

document.getElementById('meal-log-list').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-meal-del]');
  if (!btn) return;
  if (!confirm('削除しますか？')) return;
  const log = getLog(nutritionDate);
  log.meals = log.meals.filter(m => m.id !== btn.dataset.mealDel);
  save();
  renderNutrition();
});

// ── Modal helpers ─────────────────────────────────────────────────────────────
function openModal(id) {
  document.getElementById(id).classList.add('open');
}
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
  backdrop.addEventListener('click', ev => {
    if (ev.target === backdrop) closeModal(backdrop.id);
  });
});
document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

// ── Service Worker ────────────────────────────────────────────────────────────
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

// ── Init ──────────────────────────────────────────────────────────────────────
(async function initApp() {
  _db = await openDB();
  await migrateFromLocalStorage();

  ingredients = (await idbGet('ingredients')) ?? [];
  recipes     = (await idbGet('recipes'))     ?? [];
  freezer     = (await idbGet('freezer'))     ?? [];
  dailyLogs   = (await idbGet('dailyLogs'))   ?? [];
  targets     = (await idbGet('targets'))     ?? { protein: 120, fat: 60, carbs: 250, calories: 2000 };
  weeklyPlan  = (await idbGet('weeklyPlan'))  ?? Object.fromEntries(WEEK_DAYS.map(d => [d, []]));

  if (!Array.isArray(freezer))   freezer   = [];
  if (!Array.isArray(dailyLogs)) dailyLogs = [];

  if (!ingredients.length) {
    ingredients = [
      { id: uid(), name: '玉ねぎ',   quantity: 3,   unit: '個', category: '野菜',   emoji: '🧅', lowAlert: 1 },
      { id: uid(), name: 'にんじん', quantity: 2,   unit: '本', category: '野菜',   emoji: '🥕', lowAlert: 1 },
      { id: uid(), name: '豚肉',     quantity: 300, unit: 'g',  category: '肉・魚', emoji: '🥩', lowAlert: 100 },
      { id: uid(), name: '醤油',     quantity: 1,   unit: '本', category: '調味料', emoji: '🫙', lowAlert: 1 },
    ];
    save();
  }
  render();
})();

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const Anthropic = require('@anthropic-ai/sdk');
const { run, get, all, initDB } = require('./db');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
let anthropic;

const apiKey = process.env.ANTHROPIC_API_KEY || '';
if (apiKey) {
  anthropic = new Anthropic({ apiKey });
}

app.use(cors());
app.use(express.json());

// ------ Inventory ------
app.get('/api/inventory', async (req, res) => {
  try {
    res.json(await all('SELECT * FROM inventory ORDER BY category, name'));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/inventory', async (req, res) => {
  try {
    const { name, quantity, unit, category } = req.body;
    const r = await run(
      'INSERT INTO inventory (name, quantity, unit, category) VALUES (?, ?, ?, ?)',
      [name, quantity ?? 0, unit ?? '個', category ?? 'その他']
    );
    res.json(await get('SELECT * FROM inventory WHERE id = ?', [r.lastID]));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/inventory/:id', async (req, res) => {
  try {
    const { name, quantity, unit, category } = req.body;
    await run(
      'UPDATE inventory SET name=?, quantity=?, unit=?, category=? WHERE id=?',
      [name, quantity, unit, category, req.params.id]
    );
    res.json(await get('SELECT * FROM inventory WHERE id = ?', [req.params.id]));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/inventory/:id', async (req, res) => {
  try {
    await run('DELETE FROM inventory WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ------ Recipes ------
app.get('/api/recipes', async (req, res) => {
  try {
    const recipes = await all('SELECT * FROM recipes ORDER BY category, name');
    for (const r of recipes) {
      r.ingredients = await all(
        'SELECT * FROM recipe_ingredients WHERE recipe_id = ?',
        [r.id]
      );
    }
    res.json(recipes);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/recipes', async (req, res) => {
  try {
    const { name, description, servings, calories, protein, fat, carbs, category, ingredients } = req.body;
    const r = await run(
      `INSERT INTO recipes (name, description, servings, calories, protein, fat, carbs, category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, description ?? '', servings ?? 2, calories ?? 0, protein ?? 0, fat ?? 0, carbs ?? 0, category ?? 'その他']
    );
    const recipeId = r.lastID;
    if (Array.isArray(ingredients)) {
      for (const ing of ingredients) {
        await run(
          'INSERT INTO recipe_ingredients (recipe_id, item_name, quantity, unit) VALUES (?, ?, ?, ?)',
          [recipeId, ing.item_name, ing.quantity ?? 1, ing.unit ?? '個']
        );
      }
    }
    const recipe = await get('SELECT * FROM recipes WHERE id = ?', [recipeId]);
    recipe.ingredients = await all('SELECT * FROM recipe_ingredients WHERE recipe_id = ?', [recipeId]);
    res.json(recipe);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/recipes/:id', async (req, res) => {
  try {
    const { name, description, servings, calories, protein, fat, carbs, category, ingredients } = req.body;
    const id = req.params.id;
    await run(
      `UPDATE recipes SET name=?, description=?, servings=?, calories=?, protein=?, fat=?, carbs=?, category=?
       WHERE id=?`,
      [name, description ?? '', servings ?? 2, calories ?? 0, protein ?? 0, fat ?? 0, carbs ?? 0, category ?? 'その他', id]
    );
    await run('DELETE FROM recipe_ingredients WHERE recipe_id = ?', [id]);
    if (Array.isArray(ingredients)) {
      for (const ing of ingredients) {
        await run(
          'INSERT INTO recipe_ingredients (recipe_id, item_name, quantity, unit) VALUES (?, ?, ?, ?)',
          [id, ing.item_name, ing.quantity ?? 1, ing.unit ?? '個']
        );
      }
    }
    const recipe = await get('SELECT * FROM recipes WHERE id = ?', [id]);
    recipe.ingredients = await all('SELECT * FROM recipe_ingredients WHERE recipe_id = ?', [id]);
    res.json(recipe);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/recipes/:id', async (req, res) => {
  try {
    await run('DELETE FROM recipe_ingredients WHERE recipe_id = ?', [req.params.id]);
    await run('DELETE FROM recipes WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/recipes/:id/cook', async (req, res) => {
  try {
    const servings    = parseFloat(req.body?.servings) || null;
    const recipe      = await get('SELECT servings FROM recipes WHERE id = ?', [req.params.id]);
    const ratio       = (servings && recipe) ? servings / recipe.servings : 1;
    const ingredients = await all(
      'SELECT * FROM recipe_ingredients WHERE recipe_id = ?',
      [req.params.id]
    );
    const results = [];
    for (const ing of ingredients) {
      const item = await get(
        'SELECT * FROM inventory WHERE name LIKE ?',
        [`%${ing.item_name}%`]
      );
      if (item) {
        const newQty = Math.max(0, item.quantity - ing.quantity * ratio);
        await run('UPDATE inventory SET quantity=? WHERE id=?', [newQty, item.id]);
        results.push({ item_name: ing.item_name, found: true });
      } else {
        results.push({ item_name: ing.item_name, found: false });
      }
    }
    res.json({ success: true, results });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ------ Meal logs ------
app.get('/api/meals', async (req, res) => {
  try {
    const { date } = req.query;
    const rows = date
      ? await all('SELECT * FROM meal_logs WHERE date = ? ORDER BY created_at', [date])
      : await all('SELECT * FROM meal_logs ORDER BY date DESC, created_at DESC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/meals', async (req, res) => {
  try {
    const { date, meal_type, name, calories, protein, fat, carbs, servings, recipe_id, notes } = req.body;
    const r = await run(
      `INSERT INTO meal_logs (date, meal_type, name, calories, protein, fat, carbs, servings, recipe_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [date, meal_type, name, calories ?? 0, protein ?? 0, fat ?? 0, carbs ?? 0, servings ?? 1, recipe_id ?? null, notes ?? '']
    );
    res.json(await get('SELECT * FROM meal_logs WHERE id = ?', [r.lastID]));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/meals/:id', async (req, res) => {
  try {
    await run('DELETE FROM meal_logs WHERE id = ?', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ------ Scan recipe (photo → recipe form data) ------
app.post('/api/scan-recipe', upload.single('image'), async (req, res) => {
  try {
    if (!anthropic) {
      return res.status(500).json({ error: 'APIキーが設定されていません。.envファイルを確認してください。' });
    }
    if (!req.file) return res.status(400).json({ error: '画像がありません' });

    const base64Image = req.file.buffer.toString('base64');
    const mediaType = req.file.mimetype || 'image/jpeg';

    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 2048,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: mediaType, data: base64Image },
            },
            {
              type: 'text',
              text: `この画像に写っているレシピを読み取って、以下のJSON形式で返してください。余計な説明は不要で、JSONのみ出力してください。

{
  "name": "料理名",
  "description": "簡単な説明",
  "category": "和食/洋食/中華/イタリアン/アジア料理/デザート/サラダ/スープ/その他 のいずれか",
  "servings": 人数(数値),
  "calories": カロリー(kcal, 数値, 不明なら0),
  "protein": タンパク質(g, 数値, 不明なら0),
  "fat": 脂質(g, 数値, 不明なら0),
  "carbs": 炭水化物(g, 数値, 不明なら0),
  "ingredients": [
    { "item_name": "食材名", "quantity": 数量(数値), "unit": "単位" }
  ]
}`,
            },
          ],
        },
      ],
    });

    const text = response.content[0].text.trim();
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return res.status(500).json({ error: 'レシピを読み取れませんでした' });
    res.json(JSON.parse(jsonMatch[0]));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const PORT = process.env.PORT || 3001;
initDB().then(() => {
  app.listen(PORT, () => console.log(`Server: http://localhost:${PORT}`));
});

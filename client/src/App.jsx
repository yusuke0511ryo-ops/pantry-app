import { useState, useEffect, useCallback } from 'react';
import InventoryTab from './components/InventoryTab';
import RecipesTab from './components/RecipesTab';
import NutritionTab from './components/NutritionTab';
import ScannerTab from './components/ScannerTab';

export default function App() {
  const [tab, setTab]           = useState('inventory');
  const [inventory, setInventory] = useState([]);
  const [recipes, setRecipes]   = useState([]);
  const [loading, setLoading]   = useState(true);

  const fetchAll = useCallback(async () => {
    const [inv, rec] = await Promise.all([
      fetch('/api/inventory').then(r => r.json()),
      fetch('/api/recipes').then(r => r.json()),
    ]);
    setInventory(inv);
    setRecipes(rec);
  }, []);

  useEffect(() => {
    fetchAll().finally(() => setLoading(false));
  }, [fetchAll]);

  if (loading) {
    return <div className="loading"><div className="spinner" /></div>;
  }

  const TABS = [
    { id: 'inventory', icon: '📦', label: '在庫' },
    { id: 'recipes',   icon: '🍳', label: 'レシピ' },
    { id: 'nutrition', icon: '📊', label: '栄養' },
    { id: 'scanner',   icon: '📝', label: '食材入力' },
  ];

  return (
    <div className="app">
      <div className="tab-content">
        {tab === 'inventory'  && <InventoryTab inventory={inventory} onRefresh={fetchAll} />}
        {tab === 'recipes'    && <RecipesTab recipes={recipes} inventory={inventory} onRefresh={fetchAll} />}
        {tab === 'nutrition'  && <NutritionTab recipes={recipes} />}
        {tab === 'scanner'    && <ScannerTab onInventoryChange={fetchAll} />}
      </div>

      <nav className="bottom-nav">
        {TABS.map(({ id, icon, label }) => (
          <button
            key={id}
            className={`nav-btn ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            <span className="nav-icon">{icon}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

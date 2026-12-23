/**
 * UI管理クラス
 * 画面遷移、フォーム処理、データ表示を担当
 */
class UIManager {
  constructor() {
    this.currentScreen = 'dashboard';
    this.db = db;
    this.inventoryLogic = inventoryLogic;
    this.excelManager = excelManager;
  }

  /**
   * UIを初期化
   */
  async init() {
    this.setupNavigation();
    this.setupEventListeners();
    await this.showScreen('dashboard');
  }

  /**
   * ナビゲーションを設定
   */
  setupNavigation() {
    const navTabs = document.querySelectorAll('.nav-tab');
    navTabs.forEach(tab => {
      tab.addEventListener('click', (e) => {
        const screen = e.target.dataset.screen;
        this.showScreen(screen);
      });
    });
  }

  /**
   * 画面を表示
   * @param {string} screenName - 画面名
   */
  async showScreen(screenName) {
    // すべての画面とタブを非アクティブに
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));

    // 指定された画面とタブをアクティブに
    const screen = document.getElementById(`${screenName}-screen`);
    const tab = document.querySelector(`[data-screen="${screenName}"]`);

    if (screen) screen.classList.add('active');
    if (tab) tab.classList.add('active');

    this.currentScreen = screenName;

    // 検索マネージャーの画面情報を同期
    if (window.searchManager) {
      window.searchManager.setCurrentScreen(screenName);
    }

    // 画面ごとのデータをロード
    await this.loadScreenData(screenName);
  }

  /**
   * 画面データをロード
   * @param {string} screenName - 画面名
   */
  async loadScreenData(screenName) {
    switch (screenName) {
      case 'dashboard':
        await this.loadDashboard();
        break;
      case 'products':
        await this.loadProducts();
        break;
      case 'parts':
        await this.loadParts();
        break;
      case 'inventory':
        await this.loadInventory();
        break;
      case 'history':
        await this.loadHistory();
        break;
      case 'order':
        await this.loadOrder();
        break;
      case 'shipment':
        await this.loadShipment();
        break;
      case 'suppliers':
        await this.loadSuppliers();
        break;
    }
  }

  /**
   * イベントリスナーを設定
   */
  setupEventListeners() {
    // 製品追加
    document.getElementById('add-product-btn')?.addEventListener('click', () => this.showAddProductModal());
    document.getElementById('save-product-btn')?.addEventListener('click', () => this.saveProduct());

    // 部品追加
    document.getElementById('add-part-btn')?.addEventListener('click', () => this.showAddPartModal());
    document.getElementById('save-part-btn')?.addEventListener('click', () => this.savePart());

    // 部品編集
    document.getElementById('update-part-btn')?.addEventListener('click', () => this.updatePart());

    // 工程完了実行
    document.getElementById('execute-process-btn')?.addEventListener('click', () => this.executeProcess());

    // モーダル閉じる
    document.querySelectorAll('.modal-close, .modal-overlay').forEach(el => {
      el.addEventListener('click', (e) => {
        if (e.target.classList.contains('modal-close') || e.target.classList.contains('modal-overlay')) {
          this.closeAllModals();
        }
      });
    });
  }

  /**
   * ダッシュボードをロード
   */
  async loadDashboard() {
    const products = await this.db.getAll('products');
    const parts = await this.db.getAll('parts');
    const inventory = await this.inventoryLogic.getAllInventory();
    const recentHistory = (await this.inventoryLogic.getStockHistory()).slice(0, 10);

    const dashboardHTML = `
      <div class="grid grid-3">
        <div class="card">
          <h3 class="card-title">📦 製品数</h3>
          <div style="font-size: 2rem; font-weight: 700; color: var(--primary);">
            ${products.length}
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">🔧 部品数</h3>
          <div style="font-size: 2rem; font-weight: 700; color: var(--secondary);">
            ${parts.length}
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">📊 総在庫アイテム</h3>
          <div style="font-size: 2rem; font-weight: 700; color: var(--accent);">
            ${inventory.filter(i => i.currentStock > 0).length}
          </div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">🕒 最近の入出庫履歴</h3>
        ${recentHistory.length > 0 ? `
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>日時</th>
                  <th>部品</th>
                  <th>区分</th>
                  <th>変動数</th>
                  <th>理由</th>
                </tr>
              </thead>
              <tbody>
                ${recentHistory.map(h => `
                  <tr>
                    <td>${ModelUtils.formatDateTime(h.createdAt)}</td>
                    <td>${h.partCode} - ${h.partName}</td>
                    <td>${h.changeType}</td>
                    <td class="number-display ${h.changeAmount >= 0 ? 'positive' : 'negative'}">
                      ${h.changeAmount >= 0 ? '+' : ''}${h.changeAmount}
                    </td>
                    <td>${h.reason}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="empty-state">履歴がありません</div>'}
      </div>
    `;

    document.getElementById('dashboard-screen').innerHTML = dashboardHTML;
  }

  /**
   * 製品一覧をロード
   */
  async loadProducts() {
    const products = await this.db.getAll('products');

    const productsHTML = `
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--spacing-md); flex-wrap: wrap; gap: var(--spacing-sm);">
          <h3 class="card-title" style="margin: 0;">製品マスタ</h3>
          <div style="display: flex; gap: var(--spacing-xs);">
            <button id="import-excel-btn" class="btn btn-secondary" title="エクセル（.xlsx/.xls）またはCSV（.csv）を選択">📥 エクセル/CSVインポート</button>
            <button id="export-excel-btn" class="btn btn-secondary">📤 エクセルエクスポート</button>
            <button id="add-product-btn" class="btn btn-primary">+ 製品追加</button>
          </div>
        </div>
        ${products.length > 0 ? `
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>製品番号</th>
                  <th>製品名</th>
                  <th>登録日</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                ${products.map(p => `
                  <tr>
                    <td>${p.productCode}</td>
                    <td>${p.productName}</td>
                    <td>${ModelUtils.formatDateTime(p.createdAt)}</td>
                    <td class="table-actions">
                      <button class="btn btn-sm btn-outline" onclick="uiManager.viewProductParts('${p.productCode}')">部品一覧</button>
                      <button class="btn btn-sm btn-danger" onclick="uiManager.deleteProduct('${p.productCode}')">削除</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="empty-state"><div class="empty-state-icon">📦</div>製品が登録されていません</div>'}
      </div>
    `;

    document.getElementById('products-screen').innerHTML = productsHTML;
    document.getElementById('add-product-btn')?.addEventListener('click', () => this.showAddProductModal());
    document.getElementById('import-excel-btn')?.addEventListener('click', () => this.showImportExcelDialog());
    document.getElementById('export-excel-btn')?.addEventListener('click', () => this.exportToExcel());
  }

  /**
   * 部品一覧をロード
   */
  async loadParts() {
    const parts = await this.db.getAll('parts');
    const products = await this.db.getAll('products');

    // 製品でグループ化
    const partsByProduct = parts.reduce((acc, part) => {
      if (!acc[part.productCode]) acc[part.productCode] = [];
      acc[part.productCode].push(part);
      return acc;
    }, {});

    // 部品がある製品のみ表示
    const productList = products.map(product => ({
      ...product,
      parts: partsByProduct[product.productCode] || []
    })).filter(p => p.parts.length > 0);

    // 後で参照できるよう保存（遅延描画・検索用）
    this._partsData = productList;
    this._buildPartUsage(parts, products);
    if (!this._expandedParts) this._expandedParts = new Set();

    const accordionHTML = productList.length > 0
      ? productList.map(product => {
          const totalCost = product.parts.reduce((sum, p) => sum + (p.unitCost * p.quantity), 0);
          return `
          <div class="accordion-item" style="border: 1px solid var(--border); border-radius: 8px; margin-bottom: 8px; overflow: hidden;">
            <button class="accordion-header" data-product-code="${product.productCode}"
              style="width: 100%; text-align: left; padding: 12px 16px; background: var(--surface, #f8f9fa); border: none; cursor: pointer; display: flex; justify-content: space-between; align-items: center; font-weight: 600; color: var(--primary); font-size: 1rem;">
              <span>${product.productCode} - ${product.productName}</span>
              <span style="display: flex; gap: 16px; align-items: center;">
                <span style="color: var(--success); font-weight: 600; font-size: 0.9rem;">製品コスト: ${ModelUtils.formatCurrency(totalCost)}</span>
                <span class="accordion-indicator" style="font-size: 0.85rem; color: var(--text-muted); font-weight: 400;">${product.parts.length}点 ▼</span>
              </span>
            </button>
            <div class="accordion-body" id="parts-accordion-${product.productCode}" style="display: none;"></div>
          </div>
        `;
        }).join('')
      : '<div class="empty-state"><div class="empty-state-icon">🔧</div>部品が登録されていません</div>';

    document.getElementById('parts-screen').innerHTML = `
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--spacing-sm);">
          <h3 class="card-title" style="margin: 0;">部品マスタ</h3>
          <button id="add-part-btn" class="btn btn-primary">+ 部品追加</button>
        </div>
        <p style="color: var(--text-muted); margin-bottom: var(--spacing-md);">
          製品名をクリックすると部品一覧を表示します。
        </p>
        <div id="parts-accordion">${accordionHTML}</div>
      </div>
    `;

    // アコーディオン開閉イベント
    document.querySelectorAll('#parts-accordion .accordion-header').forEach(btn => {
      btn.addEventListener('click', () => {
        const productCode = btn.dataset.productCode;
        const body = btn.nextElementSibling;
        const indicator = btn.querySelector('.accordion-indicator');
        const product = this._partsData.find(p => p.productCode === productCode);
        const isOpen = body.style.display !== 'none';

        if (isOpen) {
          body.style.display = 'none';
          indicator.textContent = `${product.parts.length}点 ▼`;
          this._expandedParts.delete(productCode);
        } else {
          if (!body.dataset.rendered) {
            // 初回クリック時のみ描画（遅延レンダリング）
            body.innerHTML = this._renderPartsTable(product);
            body.dataset.rendered = '1';
          }
          body.style.display = 'block';
          indicator.textContent = `${product.parts.length}点 ▲`;
          this._expandedParts.add(productCode);
        }
      });
    });

    // 前回開いていた製品を自動展開（部品の編集・削除後の再表示で状態を復元）
    this._expandedParts.forEach(productCode => {
      const btn = Array.from(document.querySelectorAll('#parts-accordion .accordion-header'))
        .find(b => b.dataset.productCode === productCode);
      if (btn) btn.click();
    });

    document.getElementById('add-part-btn')?.addEventListener('click', () => this.showAddPartModal());
  }

  /**
   * 部品テーブルのHTMLを生成（部品管理アコーディオンの遅延描画用）
   * @param {object} product - 製品データ（parts を含む）
   * @returns {string} テーブルHTML
   */
  _renderPartsTable(product) {
    return `
      <div class="table-container" style="padding: 0 16px 16px;">
        <table class="data-table parts-table">
          <thead>
            <tr>
              <th>部品番号</th>
              <th>部品名</th>
              <th>単体費用</th>
              <th>構成数</th>
              <th>仕入先コード</th>
              <th>仕入先</th>
              <th>発注方法</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${product.parts.map(p => `
              <tr data-part-code="${p.partCode}">
                <td>${p.partCode} ${this._partUsageButton(p.partCode, product.productCode)}</td>
                <td>${p.partName}</td>
                <td>${ModelUtils.formatCurrency(p.unitCost)}</td>
                <td class="number-display">${p.quantity}</td>
                <td>${p.supplierCode || '-'}</td>
                <td>${p.supplier || '-'}</td>
                <td>${p.orderMethod ? `<span style="font-size:0.8rem; color: var(--primary);">${p.orderMethod}</span>` : '-'}</td>
                <td class="table-actions">
                  <button class="btn btn-sm btn-accent" onclick="uiManager.showOrderModal(${p.id})">📦 発注</button>
                  <button class="btn btn-sm btn-secondary" onclick="uiManager.showEditPartModal('${p.id}')">編集</button>
                  <button class="btn btn-sm btn-danger" onclick="uiManager.deletePart('${product.productCode}', '${p.partCode}')">削除</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // ─────────────────────────────────────────────
  // この部品を使っている製品（構成表の逆引き）
  // ─────────────────────────────────────────────

  /** 部品番号 → 使っている製品の一覧 を作っておく（画面を開くたびに作り直す） */
  _buildPartUsage(parts, products) {
    const nameOf = new Map(products.map(p => [p.productCode, p.productName]));
    const usage = new Map();
    for (const p of parts) {
      if (!p.partCode) continue;
      if (!usage.has(p.partCode)) usage.set(p.partCode, []);
      usage.get(p.partCode).push({
        productCode: p.productCode,
        productName: nameOf.get(p.productCode) || '（製品マスタに無し）',
        quantity: Number(p.quantity) || 0
      });
    }
    for (const list of usage.values()) list.sort((a, b) => String(a.productCode).localeCompare(String(b.productCode)));
    this._partUsage = usage;
  }

  /** 部品番号の横に出す「🔗 ○製品」ボタン */
  _partUsageButton(partCode, productCode) {
    const n = this._partUsage?.get(partCode)?.length || 0;
    if (n === 0) return '';
    const esc = (t) => this._escNote(t);
    return `<button class="part-usage-btn ${n > 1 ? 'shared' : ''}" type="button"
      data-part-code="${esc(partCode)}" data-product-code="${esc(productCode || '')}"
      onclick="event.stopPropagation(); uiManager.showPartUsage(this)"
      title="この部品を使っている製品を表示">🔗 ${n}製品</button>`;
  }

  /** この部品を使っている製品の一覧を、ボタンの近くに出す */
  showPartUsage(btn) {
    const partCode = btn.dataset.partCode;
    const current = btn.dataset.productCode;
    const list = this._partUsage?.get(partCode) || [];
    const esc = (t) => this._escNote(t);
    const screen = btn.closest('#inventory-screen') ? 'inventory' : 'parts';

    // 同じボタンをもう一度押したら閉じる
    const open = document.getElementById('part-usage-popover');
    if (open) {
      const same = open.dataset.partCode === partCode && open.dataset.productCode === current;
      open.remove();
      if (same) return;
    }

    const others = list.filter(u => u.productCode !== current);
    const pop = document.createElement('div');
    pop.id = 'part-usage-popover';
    pop.className = 'part-usage-popover';
    pop.dataset.partCode = partCode;
    pop.dataset.productCode = current;
    pop.innerHTML = `
      <div class="part-usage-head">
        <strong>${esc(partCode)}</strong> を使っている製品（${list.length}製品）
        <button class="part-usage-close" type="button" title="閉じる">✕</button>
      </div>
      ${others.length === 0 ? '<div class="part-usage-empty">ほかの製品では使われていません</div>' : ''}
      <table class="part-usage-table">
        <thead><tr><th>製品番号</th><th>製品名</th><th>構成数</th></tr></thead>
        <tbody>
          ${list.map(u => `
            <tr class="${u.productCode === current ? 'current' : ''}" data-product-code="${esc(u.productCode)}"
              title="${u.productCode === current ? '今見ている製品' : 'クリックでこの製品を開く'}">
              <td>${esc(u.productCode)}${u.productCode === current ? ' <span class="part-usage-here">この製品</span>' : ''}</td>
              <td>${esc(u.productName)}</td>
              <td class="num">${u.quantity.toLocaleString('ja-JP')}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
    document.body.appendChild(pop);

    // ボタンの下（はみ出すなら上）に出す
    const r = btn.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let left = Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - w - 8);
    let top = r.bottom + window.scrollY + 4;
    if (r.bottom + h + 8 > window.innerHeight && r.top - h - 4 > 0) top = r.top + window.scrollY - h - 4;
    pop.style.left = `${Math.max(window.scrollX + 8, left)}px`;
    pop.style.top = `${top}px`;

    const close = () => {
      pop.remove();
      document.removeEventListener('mousedown', onOutside, true);
      document.removeEventListener('keydown', onKey, true);
    };
    const onOutside = (e) => { if (!pop.contains(e.target) && e.target !== btn) close(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    setTimeout(() => {
      document.addEventListener('mousedown', onOutside, true);
      document.addEventListener('keydown', onKey, true);
    }, 0);
    pop.querySelector('.part-usage-close').addEventListener('click', close);
    pop.querySelectorAll('tbody tr:not(.current)').forEach(tr => {
      tr.addEventListener('click', () => {
        close();
        window.searchManager?.navigateToProduct(tr.dataset.productCode, screen);
      });
    });
  }

  /**
   * 指定の部品を含む製品のアコーディオンだけ事前描画（部品管理タブの検索用）
   */
  _renderPartsAccordionsContaining(partCode) {
    if (!this._partsData) return;
    for (const product of this._partsData) {
      if (!product.parts.some(p => p.partCode === partCode)) continue;
      const body = document.getElementById(`parts-accordion-${product.productCode}`);
      if (body && !body.dataset.rendered) {
        body.innerHTML = this._renderPartsTable(product);
        body.dataset.rendered = '1';
      }
    }
  }

  /**
   * 在庫一覧をロード（アコーディオン形式・遅延描画）
   */
  async loadInventory() {
    // 一括取得（DBアクセス3回のみ）
    const inventory = await this.inventoryLogic.getAllInventoryBulk();
    const products = await this.db.getAll('products');

    // 製品でグループ化・工程順にソート
    const inventoryByProduct = {};
    for (const item of inventory) {
      if (!inventoryByProduct[item.productCode]) inventoryByProduct[item.productCode] = [];
      inventoryByProduct[item.productCode].push(item);
    }
    for (const code in inventoryByProduct) {
      inventoryByProduct[code].sort((a, b) =>
        ModelUtils.getProcessOrder(a.process) - ModelUtils.getProcessOrder(b.process));
    }

    const productList = products
      .map(p => ({ ...p, items: inventoryByProduct[p.productCode] || [] }))
      .filter(p => p.items.length > 0);

    // 後で参照できるよう保存
    this._inventoryData = productList;
    this._buildPartUsage(await this.db.getAll('parts'), products);
    if (!this._expandedProducts) this._expandedProducts = new Set();

    const accordionHTML = productList.length > 0
      ? productList.map(product => `
          <div class="accordion-item" style="border: 1px solid var(--border); border-radius: 8px; margin-bottom: 8px; overflow: hidden;">
            <button class="accordion-header" data-product-code="${product.productCode}"
              style="width: 100%; text-align: left; padding: 12px 16px; background: var(--surface, #f8f9fa); border: none; cursor: pointer; display: flex; justify-content: space-between; align-items: center; font-weight: 600; color: var(--primary); font-size: 1rem;">
              <span>${product.productCode} - ${product.productName}</span>
              <span class="accordion-indicator" style="font-size: 0.85rem; color: var(--text-muted); font-weight: 400;">${product.items.length}点 ▼</span>
            </button>
            <div class="accordion-body" id="accordion-${product.productCode}" style="display: none;"></div>
          </div>
        `).join('')
      : '<div class="empty-state"><div class="empty-state-icon">📊</div>在庫データがありません</div>';

    document.getElementById('inventory-screen').innerHTML = `
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--spacing-sm); flex-wrap: wrap; gap: var(--spacing-sm);">
          <h3 class="card-title" style="margin: 0;">在庫管理</h3>
          <div style="display: flex; gap: var(--spacing-sm);">
            <input type="file" id="csv-import-input" accept=".csv" style="display: none;" />
            <button id="import-inventory-btn" class="btn btn-secondary">📥 CSV在庫インポート</button>
            <button id="export-inventory-btn" class="btn btn-secondary">📤 在庫エクスポート</button>
          </div>
        </div>
        <p style="color: var(--text-muted); margin-bottom: var(--spacing-md);">
          製品名をクリックして展開します。数えたら「🔢 この製品の部品を数える」から入力してください（まだ数えていない部品は「未確認」と表示されます）。
          在庫数の欄に直接入力して修正することもできます（この場合は「確認済み」にはなりません）。
        </p>
        <div id="inventory-accordion">${accordionHTML}</div>
      </div>
    `;

    // アコーディオン開閉イベント
    document.querySelectorAll('.accordion-header').forEach(btn => {
      btn.addEventListener('click', () => {
        const productCode = btn.dataset.productCode;
        const body = document.getElementById(`accordion-${productCode}`);
        const indicator = btn.querySelector('.accordion-indicator');
        const product = this._inventoryData.find(p => p.productCode === productCode);
        const isOpen = body.style.display !== 'none';

        if (isOpen) {
          body.style.display = 'none';
          indicator.textContent = `${product.items.length}点 ▼`;
          this._expandedProducts.delete(productCode);
        } else {
          if (!body.dataset.rendered) {
            // 初回クリック時のみ描画（遅延レンダリング）
            body.innerHTML = this._renderInventoryTable(product.items);
            body.dataset.rendered = '1';
          }
          body.style.display = 'block';
          indicator.textContent = `${product.items.length}点 ▲`;
          this._expandedProducts.add(productCode);
        }
      });
    });

    // 前回開いていた製品を自動展開（在庫更新後のリロード時に状態を復元）
    this._expandedProducts.forEach(productCode => {
      const btn = document.querySelector(`.accordion-header[data-product-code="${productCode}"]`);
      if (btn) btn.click();
    });

    // イベントリスナー
    document.getElementById('export-inventory-btn')?.addEventListener('click', () => this.exportInventoryToExcel());
    document.getElementById('import-inventory-btn')?.addEventListener('click', () => {
      document.getElementById('csv-import-input').click();
    });
    document.getElementById('csv-import-input')?.addEventListener('change', async (e) => {
      await this.handleCSVImport(e);
    });
  }

  /**
   * 指定の部品を含む製品のアコーディオンだけ事前描画（在庫タブの検索用）
   * display は変えず、HTMLだけ用意する
   */
  _renderAccordionsContaining(partCode) {
    if (!this._inventoryData) return;
    for (const product of this._inventoryData) {
      if (!product.items.some(i => i.partCode === partCode)) continue;
      const body = document.getElementById(`accordion-${product.productCode}`);
      if (body && !body.dataset.rendered) {
        body.innerHTML = this._renderInventoryTable(product.items);
        body.dataset.rendered = '1';
      }
    }
  }

  /**
   * 在庫管理タブへ切り替えて、指定製品のアコーディオンを開く
   * @param {string} productCode - 製品コード
   */
  async jumpToInventoryProduct(productCode) {
    await this.showScreen('inventory');
    window.searchManager?.navigateToProduct(productCode, 'inventory');
  }

  /**
   * 全アコーディオンの内容を事前描画（検索用）
   * display は変えず、HTMLだけ用意する
   */
  _prerenderAllAccordions() {
    if (!this._inventoryData) return;
    for (const product of this._inventoryData) {
      const body = document.getElementById(`accordion-${product.productCode}`);
      if (body && !body.dataset.rendered) {
        body.innerHTML = this._renderInventoryTable(product.items);
        body.dataset.rendered = '1';
      }
    }
  }

  /**
   * 在庫テーブルのHTMLを生成（アコーディオン内の遅延描画用）
   * @param {Array} items - 部品・在庫データの配列
   * @returns {string} テーブルHTML
   */
  _renderInventoryTable(items) {
    const productCode = items[0]?.productCode;
    const esc = (t) => this._escNote(t);
    const counted = items.filter(i => i.count).length;
    return `
      <div class="count-bar">
        <button class="btn btn-sm btn-primary" data-product-code="${esc(productCode)}"
          onclick="uiManager.showCountDialog(this.dataset.productCode)">🔢 この製品の部品を数える</button>
        <span class="count-summary">数えた部品 ${counted} / ${items.length}点</span>
        <button class="btn btn-sm btn-accent" style="margin-left: auto;" data-product-code="${esc(productCode)}"
          onclick="uiManager.requestCheckedParts(this.dataset.productCode)">📝 チェックした部品を発注依頼</button>
      </div>
      <div class="table-container" style="padding: 0 16px 16px;">
        <table class="data-table inv-table">
          <thead>
            <tr>
              <th title="チェックした部品をまとめて発注依頼できます"><input type="checkbox" class="rq-check-all"
                onchange="this.closest('table').querySelectorAll('.rq-check').forEach(x => { x.checked = this.checked; })" /></th>
              <th>部品番号</th>
              <th>部品名</th>
              <th title="数えた数（数えた日と人）。まだ数えていない部品は「未確認」">残り</th>
              <th title="出荷予定（遅れも含む）× 使用数。ほかの製品で使う分も含む">今後必要</th>
              <th title="発注済みでまだ届いていない数">発注残</th>
              <th title="発注依頼を出して、まだ発注されていない件数">依頼中</th>
              <th>判定</th>
              <th>発注依頼</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(i => `
                <tr>
                  <td><input type="checkbox" class="rq-check" data-part-code="${esc(i.partCode)}" /></td>
                  <td>${esc(i.partCode)} ${this._partUsageButton(i.partCode, i.productCode || productCode)}</td>
                  <td>
                    <button class="inv-part-link" type="button" data-part-code="${esc(i.partCode)}" data-product-code="${esc(i.productCode || productCode)}"
                      onclick="uiManager.showPartDetail(this.dataset.partCode, this.dataset.productCode)"
                      title="発注の履歴・使用量などを見る">${esc(i.partName)} ›</button>
                  </td>
                  <td>
                    <input
                      type="number"
                      class="form-input ${i.count ? '' : 'stock-unconfirmed'}"
                      style="width: 100px; display: inline-block; padding: 0.25rem 0.5rem;"
                      value="${i.currentStock}"
                      data-part-code="${esc(i.partCode)}"
                      data-current-stock="${i.currentStock}"
                      onkeydown="if(event.key === 'Enter' && !event.isComposing) { event.preventDefault(); event.target.blur(); }"
                      onblur="uiManager.handleStockInput(event)"
                    />
                    ${this._countStatusHtml(i.count)}
                  </td>
                  <td class="num">${(i.required || 0).toLocaleString('ja-JP')}${i.overdueRequired ? `<div class="inv-sub">うち遅れ ${i.overdueRequired.toLocaleString('ja-JP')}</div>` : ''}</td>
                  <td class="num">${(i.onOrder || 0).toLocaleString('ja-JP')}</td>
                  <td class="num">${i.requested ? `${i.requested.n}件${i.requested.qty ? `<div class="inv-sub">${i.requested.qty.toLocaleString('ja-JP')}個</div>` : ''}` : '-'}</td>
                  <td>${this._judgeHtml(i.judge)}</td>
                  <td><button class="btn btn-sm btn-accent" data-product-code="${esc(i.productCode || productCode)}" data-part-code="${esc(i.partCode)}"
                    onclick="uiManager.showRequestDialog(this.dataset.productCode, [this.dataset.partCode])">📝 依頼</button></td>
                </tr>
              `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /** 判定の表示（箱を確認／足りる／○個不足） */
  _judgeHtml(j) {
    if (!j || j.kind === 'check') return '<span class="judge judge-check" title="まだ数えていないので、箱を見て確認してください">箱を確認</span>';
    if (j.kind === 'short') return `<span class="judge judge-short" title="残り＋発注残では、今後必要な数に足りません">${j.short.toLocaleString('ja-JP')}個不足</span>`;
    return '<span class="judge judge-ok" title="残り＋発注残で、今後必要な数に足ります">足りる</span>';
  }

  /**
   * 部品の詳しい画面（在庫管理で部品名を押したとき）
   *  - 残り・今後必要（製品ごとの内訳、遅れ）・発注残・判定
   *  - 過去の発注（発注日・到着日・日数・数量・単価・発注先）
   *  - 使用量（完了した出荷 × 部品構成。直近12か月の合計・月平均・出荷回数）
   *  - 同じ部品を使う製品
   */
  async showPartDetail(partCode, fromProductCode) {
    const esc = (t) => this._escNote(t);
    const fmt = (n) => (Number(n) || 0).toLocaleString('ja-JP');
    const [parts, products, inventory, counts, schedules, history, orders] = await Promise.all([
      this.db.getAll('parts'), this.db.getAll('products'), this.db.get('inventory', partCode),
      this.db.get('partCounts', partCode), this.db.getAll('shipmentSchedules'),
      this.db.getAll('shipmentHistory'), this.db.getAll('purchaseOrders')
    ]);
    const nameOf = new Map(products.map(p => [p.productCode, p.productName]));
    const mine = parts.filter(p => p.partCode === partCode);
    if (mine.length === 0) return;
    const partName = mine[0].partName;
    const useBy = new Map();   // 製品 → 使用数（同じ製品に2行あれば合計）
    for (const p of mine) useBy.set(p.productCode, (useBy.get(p.productCode) || 0) + (Number(p.quantity) || 0));

    // 今後必要（製品ごと）
    const need = [];
    for (const [code, use] of useBy) {
      const act = schedules.filter(s => s.productCode === code && isActiveShipment(s));
      const qty = act.reduce((a, s) => a + (Number(s.shipmentQuantity) || 0), 0);
      const late = act.filter(isOverdueShipment).reduce((a, s) => a + (Number(s.shipmentQuantity) || 0), 0);
      const next = act.map(s => s.shipmentDate).filter(Boolean).sort()[0] || '';
      need.push({ code, name: nameOf.get(code) || '', use, qty, need: qty * use, late: late * use, next, n: act.length });
    }
    need.sort((a, b) => b.need - a.need || a.code.localeCompare(b.code));
    const required = need.reduce((a, r) => a + r.need, 0);
    const lateTotal = need.reduce((a, r) => a + r.late, 0);
    const stock = Number(inventory?.currentStock) || 0;

    // 発注（過去の発注・発注残）
    const lines = [];
    for (const o of orders) {
      if (o.status === '取消') continue;
      for (const l of o.lines || []) {
        if (l.partCode !== partCode) continue;
        const yieldN = PurchaseManager.num(l.yield) || 1;
        const qty = PurchaseManager.num(l.qty);
        const days = o.arrivedDate && o.orderDate
          ? Math.round((new Date(o.arrivedDate) - new Date(o.orderDate)) / 86400000) : null;
        lines.push({ o, l, qty, yieldN, pieces: qty * yieldN, days, price: PurchaseManager.unitPriceJPY(o, l) });
      }
    }
    lines.sort((a, b) => String(b.o.orderDate || b.o.arrivedDate || '').localeCompare(String(a.o.orderDate || a.o.arrivedDate || '')) || (b.o.createdAt || 0) - (a.o.createdAt || 0));
    const onOrder = lines.filter(x => x.o.status === '発注済').reduce((a, x) => a + x.pieces, 0);
    const judge = InventoryLogic.judge(counts, stock, onOrder, required);
    const leadDays = lines.map(x => x.days).filter(d => d !== null && d >= 0);
    const avgLead = leadDays.length ? Math.round(leadDays.reduce((a, d) => a + d, 0) / leadDays.length) : null;

    // 使用量（完了した出荷 × 部品構成）
    const since = new Date();
    since.setFullYear(since.getFullYear() - 1);
    const sinceStr = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`;
    let year = 0, times = 0, lastUsed = '';
    const months = new Set();
    for (const h of history) {
      const use = useBy.get(h.productCode);
      const q = Number(h.shipmentQuantity) || 0;
      if (!use || q <= 0 || !h.shipmentDate) continue;
      if (h.shipmentDate > lastUsed) lastUsed = h.shipmentDate;
      if (h.shipmentDate < sinceStr) continue;
      year += use * q;
      times++;
      months.add(h.shipmentDate.slice(0, 7));
    }

    document.getElementById('part-detail')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'part-detail';
    overlay.className = 'modal-overlay active';
    overlay.innerHTML = `
      <div class="modal part-detail-modal">
        <div class="modal-header">
          <h2 class="modal-title">${esc(partCode)} ${esc(partName)}</h2>
          <button class="modal-close" data-close>&times;</button>
        </div>

        <div class="pd-summary">
          <div class="pd-cell"><div class="pd-label">残り</div><div class="pd-value">${counts ? fmt(stock) : '未確認'}</div>
            <div class="pd-note">${counts ? `${ModelUtils.formatDateTime(counts.countedAt)} ${esc(counts.countedBy || '')}` : `記録上 ${fmt(stock)}`}</div></div>
          <div class="pd-cell"><div class="pd-label">今後必要</div><div class="pd-value">${fmt(required)}</div>
            <div class="pd-note">${lateTotal ? `うち遅れ ${fmt(lateTotal)}` : 'ほかの製品の分も含む'}</div></div>
          <div class="pd-cell"><div class="pd-label">発注残</div><div class="pd-value">${fmt(onOrder)}</div>
            <div class="pd-note">発注済み・未入荷</div></div>
          <div class="pd-cell"><div class="pd-label">判定</div><div class="pd-value">${this._judgeHtml(judge)}</div>
            <div class="pd-note">${avgLead !== null ? `届くまで平均 ${avgLead}日` : '&nbsp;'}</div></div>
        </div>

        <h3 class="pd-title">今後必要な数の内訳</h3>
        ${need.length === 0 ? '' : `
        <table class="data-table pd-table">
          <thead><tr><th>製品</th><th class="num">使用数</th><th class="num">出荷予定（残）</th><th class="num">必要</th><th>次の出荷日</th></tr></thead>
          <tbody>${need.map(r => `
            <tr class="${r.code === fromProductCode ? 'pd-here' : ''}">
              <td>${esc(r.code)} ${esc(r.name)}${r.code === fromProductCode ? ' <span class="part-usage-here">この製品</span>' : ''}</td>
              <td class="num">${fmt(r.use)}</td>
              <td class="num">${r.n ? `${fmt(r.qty)}（${r.n}件）` : '-'}</td>
              <td class="num">${fmt(r.need)}${r.late ? `<div class="inv-sub">うち遅れ ${fmt(r.late)}</div>` : ''}</td>
              <td>${esc(r.next || '-')}</td>
            </tr>`).join('')}
          </tbody>
        </table>`}

        <h3 class="pd-title">使用量（完了した出荷 × 部品構成）</h3>
        <div class="pd-usage">
          <span>直近12か月 <b>${fmt(year)}</b></span>
          <span>月平均 <b>${fmt(Math.round(year / 12 * 10) / 10)}</b></span>
          <span>出荷 <b>${fmt(times)}</b>回（使った月 ${months.size}/12か月）</span>
          <span>最後に使った日 <b>${esc(lastUsed || '-')}</b></span>
        </div>

        <h3 class="pd-title">過去の発注（${lines.length}件）</h3>
        ${lines.length === 0 ? '<div class="form-hint">発注の記録はまだありません。</div>' : `
        <div class="pd-scroll">
          <table class="data-table pd-table">
            <thead><tr><th>発注日</th><th>到着日</th><th class="num">日数</th><th class="num">数量</th><th class="num">単価</th><th>発注先</th><th>状態</th></tr></thead>
            <tbody>${lines.map(x => `
              <tr>
                <td>${esc(x.o.orderDate || '-')}</td>
                <td>${esc(x.o.arrivedDate || '-')}</td>
                <td class="num">${x.days !== null ? `${x.days}日` : '-'}</td>
                <td class="num">${fmt(x.qty)}${esc(x.l.unit || '')}${x.yieldN !== 1 ? `<div class="inv-sub">部品 ${fmt(x.pieces)}個</div>` : ''}</td>
                <td class="num">${x.price != null ? '¥' + fmt(Math.round(x.price * 100) / 100) : '-'}</td>
                <td>${esc(x.o.vendorName || '-')}</td>
                <td>${esc(x.o.status || '')}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>`}

        <h3 class="pd-title">同じ部品を使う製品（${useBy.size}製品）</h3>
        <div class="pd-products">
          ${[...useBy].map(([code, use]) => `
            <button type="button" class="pd-product ${code === fromProductCode ? 'current' : ''}" data-product-code="${esc(code)}"
              ${code === fromProductCode ? 'disabled' : ''}>${esc(code)} ${esc(nameOf.get(code) || '')}（使用数 ${fmt(use)}）</button>`).join('')}
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    overlay.querySelectorAll('.pd-product:not(.current)').forEach(b => b.addEventListener('click', () => {
      close();
      window.searchManager?.navigateToProduct(b.dataset.productCode, 'inventory');
    }));
  }

  /** 数えた記録の表示（確認済みなら日付と人、まだなら「未確認」） */
  _countStatusHtml(count) {
    if (!count) return '<span class="count-badge count-none" title="まだ数えていません。数字は記録上の値です">未確認</span>';
    const d = new Date(count.countedAt);
    const when = `${d.getMonth() + 1}/${d.getDate()}`;
    const detail = `数えた数 ${count.countedQty}` + (count.unshippedAdd ? ` ＋ 未出荷分 ${count.unshippedAdd}` : '') +
      `（${ModelUtils.formatDateTime(count.countedAt)} ${count.countedBy || ''}）`;
    return `<span class="count-badge count-done" title="${this._escNote(detail)}">確認 ${when} ${this._escNote(count.countedBy || '')}</span>`;
  }

  /**
   * 部品を数える画面（在庫管理で製品を開いたところから）
   *  - 数えた部品だけ入力する（空欄は飛ばす）。今と同じ数や0でも、入力すれば「確認済み」
   *  - 完成済みでまだ出荷していない台数を入れると、その分の部品（台数 × 使用数）を足して在庫として記録する
   *    （あとで出荷を取り込んだとき、使った分が二重に引かれないように）
   *  - 共通部品は、その部品を使うほかの製品の完成済み・未出荷の分も足す
   */
  async showCountDialog(productCode) {
    const esc = (t) => this._escNote(t);
    const product = (this._inventoryData || []).find(p => p.productCode === productCode);
    if (!product) return;

    // 部品番号ごとに1行（同じ部品が2行あれば使用数を合計）
    const rows = [];
    const byCode = new Map();
    for (const i of product.items) {
      if (byCode.has(i.partCode)) { byCode.get(i.partCode).use += Number(i.quantity) || 0; continue; }
      const r = { partCode: i.partCode, partName: i.partName, use: Number(i.quantity) || 0, currentStock: i.currentStock, count: i.count };
      byCode.set(i.partCode, r);
      rows.push(r);
    }
    // 共通部品を使うほかの製品（未出荷台数をここで聞く）
    const others = new Map();
    for (const r of rows) {
      for (const u of this._partUsage?.get(r.partCode) || []) {
        if (u.productCode !== productCode && !others.has(u.productCode)) others.set(u.productCode, u.productName);
      }
    }

    document.getElementById('count-dialog')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'count-dialog';
    overlay.className = 'modal-overlay active';
    overlay.innerHTML = `
      <div class="modal count-modal">
        <div class="modal-header">
          <h2 class="modal-title">🔢 部品を数える</h2>
          <button class="modal-close" data-close>&times;</button>
        </div>
        <div style="margin-bottom: var(--spacing-sm); font-weight: 600;">${esc(product.productCode)} - ${esc(product.productName)}</div>
        <div class="form-hint" style="margin-bottom: var(--spacing-md);">
          数えた部品だけ入力してください（空欄は飛ばします）。今と同じ数や0でも、入力すると「確認済み」になります。
        </div>

        <div class="count-unshipped">
          <label>この製品の、完成済みでまだ出荷していない台数
            <input type="number" min="0" step="1" inputmode="numeric" class="form-input count-unshipped-input"
              data-product-code="${esc(productCode)}" value="0" />
          </label>
          ${others.size ? `
          <details class="count-others">
            <summary>共通部品を使うほかの製品の、完成済み・未出荷の台数（${others.size}製品）</summary>
            ${[...others].map(([code, name]) => `
              <label class="count-other-row">
                <span>${esc(code)} ${esc(name)}</span>
                <input type="number" min="0" step="1" inputmode="numeric" class="form-input count-unshipped-input"
                  data-product-code="${esc(code)}" value="0" />
              </label>`).join('')}
          </details>` : ''}
          <div class="form-hint">今日出荷する（した）ものは含めないでください。</div>
        </div>

        <div class="table-container count-table-wrap">
          <table class="data-table count-table">
            <thead><tr><th>部品番号</th><th>部品名</th><th>使用数</th><th>今の記録</th><th>数えた数</th></tr></thead>
            <tbody>
              ${rows.map(r => `
                <tr data-part-code="${esc(r.partCode)}">
                  <td>${esc(r.partCode)}${(this._partUsage?.get(r.partCode)?.length || 0) > 1 ? ' <span class="count-shared" title="ほかの製品でも使う部品">共通</span>' : ''}</td>
                  <td>${esc(r.partName)}</td>
                  <td class="num">${r.use}</td>
                  <td>${r.count ? `${Number(r.currentStock).toLocaleString('ja-JP')} ${this._countStatusHtml(r.count)}` : this._countStatusHtml(null)}</td>
                  <td>
                    <input type="number" min="0" step="1" inputmode="numeric" class="form-input count-input" placeholder="空欄＝飛ばす" />
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div style="display: flex; gap: var(--spacing-sm); align-items: center; margin-top: var(--spacing-md);">
          <span class="count-entered" style="color: var(--text-secondary);">入力 0点</span>
          <button class="btn btn-secondary" data-close style="margin-left: auto;">やめる</button>
          <button class="btn btn-primary" id="count-save">保存</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    const updateEntered = () => {
      const n = [...overlay.querySelectorAll('.count-input')].filter(x => x.value.trim() !== '').length;
      overlay.querySelector('.count-entered').textContent = `入力 ${n}点`;
    };
    overlay.querySelectorAll('.count-input').forEach(x => {
      x.addEventListener('input', updateEntered);
      // Enter で次の部品へ
      x.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        const all = [...overlay.querySelectorAll('.count-input')];
        const next = all[all.indexOf(x) + 1];
        if (next) next.focus(); else overlay.querySelector('#count-save').focus();
      });
    });

    overlay.querySelector('#count-save').addEventListener('click', async () => {
      const isCount = (v) => /^\d+$/.test(v);
      // 未出荷台数
      const unshipped = new Map();
      for (const x of overlay.querySelectorAll('.count-unshipped-input')) {
        const v = x.value.trim() === '' ? '0' : x.value.trim();
        if (!isCount(v)) { this.showAlert('未出荷の台数は0以上の整数で入力してください', 'error'); x.focus(); return; }
        unshipped.set(x.dataset.productCode, Number(v));
      }
      // 数えた数
      const entries = [];
      for (const tr of overlay.querySelectorAll('.count-table tbody tr')) {
        const x = tr.querySelector('.count-input');
        const v = x.value.trim();
        if (v === '') continue;
        if (!isCount(v)) { this.showAlert('数えた数は0以上の整数で入力してください', 'error'); x.focus(); return; }
        entries.push({ partCode: tr.dataset.partCode, counted: Number(v) });
      }
      if (entries.length === 0) { this.showAlert('数えた数が入力されていません（数えた部品だけ入力してください）', 'error'); return; }

      const btn = overlay.querySelector('#count-save');
      btn.disabled = true;
      try {
        const n = await this._saveCounts(productCode, entries, unshipped);
        this.showAlert(`${n}点の部品を「確認済み」にしました`, 'success');
        close();
        await this.loadInventory();
      } catch (error) {
        console.error('数えた数の保存に失敗:', error);
        this.showAlert('保存に失敗しました: ' + error.message, 'danger');
        btn.disabled = false;
      }
    });
    overlay.querySelector('.count-input')?.focus();
  }

  /**
   * 数えた数を保存する
   * 在庫 = 数えた数 ＋ Σ（その部品を使う製品の 完成済み・未出荷の台数 × 使用数）
   * @returns {Promise<number>} 保存した部品の数
   */
  async _saveCounts(productCode, entries, unshipped) {
    const [inventory, partsAll] = await Promise.all([this.db.getAll('inventory'), this.db.getAll('parts')]);
    const invMap = new Map(inventory.map(i => [i.partCode, i]));
    const products = new Map((await this.db.getAll('products')).map(p => [p.productCode, p.productName]));
    const user = StockHistory.currentUserName();
    const now = Date.now();
    const ops = [];
    for (const { partCode, counted } of entries) {
      // その部品を使う製品ごとの使用数（同じ製品に2行あれば合計）
      const useBy = new Map();
      let process = '';
      for (const p of partsAll) {
        if (p.partCode !== partCode) continue;
        useBy.set(p.productCode, (useBy.get(p.productCode) || 0) + (Number(p.quantity) || 0));
        if (p.productCode === productCode && !process) process = p.process || '';
      }
      let add = 0;
      const detail = [];
      for (const [code, use] of useBy) {
        const n = unshipped.get(code) || 0;
        if (n > 0 && use > 0) {
          add += n * use;
          detail.push(`${code}${products.get(code) ? ' ' + products.get(code) : ''} ${n}台×${use}`);
        }
      }
      const inv = invMap.get(partCode);
      const before = Number(inv?.currentStock) || 0;
      const after = counted + add;
      ops.push({ op: 'put', store: 'inventory', data: { ...(inv || {}), partCode, currentStock: after, updatedAt: now } });
      ops.push({
        op: 'put', store: 'partCounts', data: {
          partCode, countedAt: now, countedBy: user, countedQty: counted,
          unshippedAdd: add, unshippedDetail: detail.join('、'), stock: after, productCode
        }
      });
      const reason = `数えた数 ${counted}` + (add ? ` ＋ 完成済み・未出荷の分 ${add}（${detail.join('、')}）` : '') +
        `（${productCode} を数える）`;
      ops.push({ op: 'add', store: 'stockHistory', data: new StockHistory(partCode, '棚卸', after - before, before, after, reason, process).toObject() });
    }
    await this.db.batch(ops);
    return entries.length;
  }

  /**
   * 工程完了フォームをロード
   */
  async loadProcessForm() {
    const products = await this.db.getAll('products');

    const processHTML = `
      <div class="card">
        <h3 class="card-title">工程完了入力</h3>
        <div class="form-group">
          <label class="form-label">製品選択</label>
          <select id="process-product-select" class="form-select">
            <option value="">-- 製品を選択 --</option>
            ${products.map(p => `<option value="${p.productCode}">${p.productCode} - ${p.productName}</option>`).join('')}
          </select>
        </div>
        <div id="process-parts-container"></div>
      </div>
      <div id="process-preview-container"></div>
    `;

    document.getElementById('process-screen').innerHTML = processHTML;

    document.getElementById('process-product-select').addEventListener('change', (e) => {
      this.loadProcessParts(e.target.value);
    });
  }

  /**
   * 工程選択と完了数入力フォームをロード
   */
  async loadProcessParts(productCode) {
    if (!productCode) {
      document.getElementById('process-parts-container').innerHTML = '';
      document.getElementById('process-preview-container').innerHTML = '';
      return;
    }

    const parts = await this.inventoryLogic.getProductPartsWithInventory(productCode);
    const processes = [...new Set(parts.map(p => p.process))].sort();

    const formHTML = `
      <div class="form-group">
        <label class="form-label">完了工程</label>
        <select id="process-select" class="form-select">
          <option value="">-- 工程を選択 --</option>
          ${processes.map(proc => `<option value="${proc}">工程 ${proc}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">完了数</label>
        <input type="number" id="process-quantity" class="form-input" min="1" value="1" />
      </div>
      <button id="preview-process-btn" class="btn btn-accent">変更をプレビュー</button>
    `;

    document.getElementById('process-parts-container').innerHTML = formHTML;

    document.getElementById('preview-process-btn').addEventListener('click', () => {
      this.previewProcess();
    });
  }

  /**
   * 工程完了のプレビューを表示
   */
  async previewProcess() {
    const productCode = document.getElementById('process-product-select').value;
    const process = document.getElementById('process-select').value;
    const quantity = parseInt(document.getElementById('process-quantity').value);

    if (!productCode || !process || !quantity) {
      this.showAlert('すべての項目を入力してください', 'error');
      return;
    }

    try {
      const parts = await this.db.getByIndex('parts', 'productCode', productCode);
      const completedPart = parts.find(p => p.process === process);
      const upstreamProcesses = ModelUtils.getUpstreamProcesses(process);
      const upstreamParts = parts.filter(p => upstreamProcesses.includes(p.process));

      const changes = await this.inventoryLogic.simulateStockChanges(completedPart, upstreamParts, quantity);

      const previewHTML = `
        <div class="card">
          <h3 class="card-title">変更プレビュー</h3>
          ${changes.some(c => c.newStock < 0) ? `
            <div class="alert alert-error">
              ⚠️ 在庫不足のため、この操作は実行できません
            </div>
          ` : ''}
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>部品</th>
                  <th>工程</th>
                  <th>現在庫</th>
                  <th>変動数</th>
                  <th>変更後</th>
                </tr>
              </thead>
              <tbody>
                ${changes.map(c => `
                  <tr>
                    <td>${c.partCode} - ${c.partName}</td>
                    <td><span class="badge badge-process-${c.process.toLowerCase()}">工程 ${c.process}</span></td>
                    <td class="number-display">${ModelUtils.formatNumber(c.currentStock)}</td>
                    <td class="number-display ${c.changeAmount >= 0 ? 'positive' : 'negative'}">
                      ${c.changeAmount >= 0 ? '+' : ''}${ModelUtils.formatNumber(c.changeAmount)}
                    </td>
                    <td class="number-display ${c.newStock < 0 ? 'negative' : c.newStock > c.currentStock ? 'positive' : ''}">
                      ${ModelUtils.formatNumber(c.newStock)}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          ${changes.every(c => c.newStock >= 0) ? `
            <button id="execute-process-btn" class="btn btn-primary" style="margin-top: var(--spacing-md);">
              ✓ 実行
            </button>
          ` : ''}
        </div>
      `;

      document.getElementById('process-preview-container').innerHTML = previewHTML;

      document.getElementById('execute-process-btn')?.addEventListener('click', () => {
        this.executeProcess();
      });

    } catch (error) {
      this.showAlert('エラー: ' + error.message, 'error');
    }
  }

  /**
   * 工程完了を実行
   */
  async executeProcess() {
    const productCode = document.getElementById('process-product-select').value;
    const process = document.getElementById('process-select').value;
    const quantity = parseInt(document.getElementById('process-quantity').value);

    const result = await this.inventoryLogic.processCompletion(productCode, process, quantity);

    if (result.success) {
      this.showAlert(result.message, 'success');
      document.getElementById('process-preview-container').innerHTML = '';
      document.getElementById('process-product-select').value = '';
      document.getElementById('process-parts-container').innerHTML = '';
    } else {
      this.showAlert(result.message, 'error');
    }
  }

  /**
   * 履歴をロード
   */
  async loadHistory() {
    const history = await this.inventoryLogic.getStockHistory();

    const historyHTML = `
      <div class="card">
        <h3 class="card-title">入出庫履歴</h3>
        ${history.length > 0 ? `
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>日時</th>
                  <th>部品</th>
                  <th>工程</th>
                  <th>区分</th>
                  <th>変動数</th>
                  <th>変更前</th>
                  <th>変更後</th>
                  <th>理由</th>
                  <th>入力者</th>
                </tr>
              </thead>
              <tbody>
                ${history.map(h => `
                  <tr>
                    <td>${ModelUtils.formatDateTime(h.createdAt)}</td>
                    <td>${h.partCode} - ${h.partName}</td>
                    <td><span class="badge badge-process-${h.process.toLowerCase()}">工程 ${h.process}</span></td>
                    <td>${h.changeType}</td>
                    <td class="number-display ${h.changeAmount >= 0 ? 'positive' : 'negative'}">
                      ${h.changeAmount >= 0 ? '+' : ''}${ModelUtils.formatNumber(h.changeAmount)}
                    </td>
                    <td class="number-display">${ModelUtils.formatNumber(h.previousStock)}</td>
                    <td class="number-display">${ModelUtils.formatNumber(h.newStock)}</td>
                    <td>${h.reason}</td>
                    <td>${this._escNote(h.createdBy || '-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="empty-state"><div class="empty-state-icon">📋</div>履歴がありません</div>'}
      </div>
    `;

    document.getElementById('history-screen').innerHTML = historyHTML;
  }

  // モーダル関連メソッド
  showAddProductModal() {
    document.getElementById('product-modal').classList.add('active');
  }

  showAddPartModal() {
    document.getElementById('part-modal').classList.add('active');
  }

  async showEditPartModal(partId) {
    try {
      // 部品をIDで取得
      const part = await this.db.get('parts', parseInt(partId));

      if (!part) {
        this.showAlert('部品が見つかりません', 'error');
        return;
      }

      // 編集フォームに値をセット
      document.getElementById('edit-part-id').value = part.id;
      document.getElementById('edit-part-code').value = part.partCode;
      document.getElementById('edit-part-product-code').value = part.productCode;
      document.getElementById('edit-part-name').value = part.partName;
      document.getElementById('edit-part-cost').value = part.unitCost;
      document.getElementById('edit-part-quantity').value = part.quantity;
      document.getElementById('edit-part-supplier-code').value = part.supplierCode || '';
      document.getElementById('edit-part-supplier').value = part.supplier || '';
      document.getElementById('edit-part-order-method').value = part.orderMethod || '';
      document.getElementById('edit-part-order-link').value = part.orderLink || '';
      document.getElementById('edit-part-order-template').value = part.orderTemplate || '';
      document.getElementById('edit-part-safety-stock').value = part.safetyStock || 0;
      document.getElementById('edit-part-material-shape').value     = part.materialShape     || '';
      document.getElementById('edit-part-material-dimension').value = part.materialDimension || '';
      document.getElementById('edit-part-material-spec').value      = part.materialSpec      || '';
      document.getElementById('edit-part-material-unit').value      = part.materialUnit      || '';
      document.getElementById('edit-part-material-yield').value     = part.materialYield     || 0;
      document.getElementById('edit-part-material-memo').value      = part.materialMemo      || '';

      document.getElementById('edit-part-modal').classList.add('active');
    } catch (error) {
      console.error('部品編集モーダル表示エラー:', error);
      this.showAlert('エラー: ' + error.message, 'error');
    }
  }

  async updatePart() {
    try {
      const partId = parseInt(document.getElementById('edit-part-id').value);
      const partCode = document.getElementById('edit-part-code').value;
      const productCode = document.getElementById('edit-part-product-code').value;
      const partName = document.getElementById('edit-part-name').value;
      const unitCost = parseFloat(document.getElementById('edit-part-cost').value) || 0;
      const quantity = parseInt(document.getElementById('edit-part-quantity').value) || 1;
      const supplierCode = document.getElementById('edit-part-supplier-code').value;
      const supplier = document.getElementById('edit-part-supplier').value;
      const orderMethod = document.getElementById('edit-part-order-method').value;
      const orderLink = document.getElementById('edit-part-order-link').value;
      const orderTemplate = document.getElementById('edit-part-order-template').value;
      const safetyStock = parseInt(document.getElementById('edit-part-safety-stock').value) || 0;
      const materialShape     = document.getElementById('edit-part-material-shape').value;
      const materialDimension = document.getElementById('edit-part-material-dimension').value;
      const materialSpec      = document.getElementById('edit-part-material-spec').value;
      const materialUnit      = document.getElementById('edit-part-material-unit').value;
      const materialYield     = parseFloat(document.getElementById('edit-part-material-yield').value) || 0;
      const materialMemo      = document.getElementById('edit-part-material-memo').value;

      // 現在の部品を取得
      const currentPart = await this.db.get('parts', partId);
      if (!currentPart) {
        this.showAlert('部品が見つかりません', 'error');
        return;
      }

      // 同じ部品番号を持つすべての部品を取得
      const allPartsWithSameCode = await this.db.getByIndex('parts', 'partCode', partCode);

      let updatedCount = 0;

      for (const part of allPartsWithSameCode) {
        // 構成数以外のフィールドを更新
        part.partName = partName;
        part.unitCost = unitCost;
        part.supplierCode = supplierCode;
        part.supplier = supplier;
        part.orderMethod = orderMethod;
        part.orderLink = orderLink;
        part.orderTemplate     = orderTemplate;
        part.materialShape     = materialShape;
        part.materialDimension = materialDimension;
        part.materialSpec      = materialSpec;
        part.materialUnit      = materialUnit;
        part.materialMemo      = materialMemo;
        part.updatedAt = Date.now();

        // 現在編集している部品のみ構成数・安全在庫・取れ数も更新
        if (part.id === partId) {
          part.quantity = quantity;
          part.safetyStock = safetyStock;
          part.materialYield = materialYield;
        }

        await this.db.put('parts', part);
        updatedCount++;
      }

      this.showAlert(`部品を更新しました（${updatedCount}件の部品が更新されました）`, 'success');
      this.closeAllModals();
      await this.loadParts();
    } catch (error) {
      console.error('部品更新エラー:', error);
      this.showAlert('エラー: ' + error.message, 'error');
    }
  }

  showDirectEditModal(partCode, currentStock) {
    document.getElementById('direct-edit-part-code').value = partCode;
    document.getElementById('edit-current-stock').value = currentStock;
    document.getElementById('edit-new-stock').value = currentStock;
    document.getElementById('edit-reason').value = '';
    document.getElementById('edit-modal').classList.add('active');
  }

  closeAllModals() {
    document.querySelectorAll('.modal-overlay').forEach(m => {
      m.classList.remove('active');
      m.style.display = '';
    });
  }

  async saveProduct() {
    const code = document.getElementById('product-code').value;
    const name = document.getElementById('product-name').value;

    const product = new Product(code, name);
    const errors = product.validate();

    if (errors.length > 0) {
      this.showAlert(errors.join('\n'), 'error');
      return;
    }

    try {
      await this.db.add('products', product.toObject());
      this.showAlert('製品を追加しました', 'success');
      this.closeAllModals();
      await this.loadProducts();
    } catch (error) {
      this.showAlert('エラー: ' + error.message, 'error');
    }
  }

  async savePart() {
    const code = document.getElementById('part-code').value;
    const productCode = document.getElementById('part-product-code').value;
    const name = document.getElementById('part-name').value;
    const cost = document.getElementById('part-cost').value;
    const quantity = document.getElementById('part-quantity').value;
    const supplier = document.getElementById('part-supplier').value;
    const supplierCode = document.getElementById('part-supplier-code').value;
    const safetyStock = parseInt(document.getElementById('part-safety-stock')?.value) || 0;
    const orderMethod = document.getElementById('part-order-method')?.value || '';
    const orderLink = document.getElementById('part-order-link')?.value || '';
    const orderTemplate = document.getElementById('part-order-template')?.value || '';

    const materialShape     = document.getElementById('part-material-shape')?.value     || '';
    const materialDimension = document.getElementById('part-material-dimension')?.value || '';
    const materialSpec      = document.getElementById('part-material-spec')?.value      || '';
    const materialUnit      = document.getElementById('part-material-unit')?.value      || '';
    const materialYield     = parseFloat(document.getElementById('part-material-yield')?.value) || 0;
    const materialMemo      = document.getElementById('part-material-memo')?.value      || '';

    const part = new Part(code, productCode, name, cost, quantity, supplier, supplierCode, safetyStock);
    part.orderMethod       = orderMethod;
    part.orderLink         = orderLink;
    part.orderTemplate     = orderTemplate;
    part.materialShape     = materialShape;
    part.materialDimension = materialDimension;
    part.materialSpec      = materialSpec;
    part.materialUnit      = materialUnit;
    part.materialYield     = materialYield;
    part.materialMemo      = materialMemo;

    const errors = part.validate();

    if (errors.length > 0) {
      this.showAlert(errors.join('\n'), 'error');
      return;
    }

    try {
      await this.db.add('parts', part.toObject());
      // 初期在庫として0を登録
      await this.db.put('inventory', new Inventory(code, 0).toObject());
      this.showAlert('部品を追加しました', 'success');
      this.closeAllModals();
      await this.loadParts();
    } catch (error) {
      this.showAlert('エラー: ' + error.message, 'error');
    }
  }

  async deleteProduct(productCode) {
    if (!confirm(`製品 ${productCode} を削除しますか？`)) return;
    await this.db.delete('products', productCode);
    this.showAlert('製品を削除しました', 'success');
    await this.loadProducts();
  }

  /**
   * 部品削除
   * @param {string} productCode - 製品コード
   * @param {string} partCode - 部品コード
   */
  async deletePart(productCode, partCode) {
    if (!confirm(`製品 ${productCode} の部品 ${partCode} を削除しますか？`)) return;

    // 製品コードと部品コードの組み合わせで削除
    const deleted = await this.db.deletePartByProductAndCode(productCode, partCode);

    if (deleted) {
      this.showAlert('部品を削除しました', 'success');
    } else {
      this.showAlert('部品が見つかりませんでした', 'error');
    }

    await this.loadParts();
  }

  async viewProductParts(productCode) {
    await this.showScreen('parts');
    if (productCode) {
      window.searchManager?.navigateToProduct(productCode, 'parts');
    }
  }

  /**
   * 在庫数の直接入力ハンドラー
   * @param {Event} event - イベントオブジェクト
   */
  /**
   * 在庫数の直接入力（欄から外れたときに1回だけ保存する。Enter は欄から外すだけ）
   * 同じ欄で保存中にもう一度呼ばれても、重ねて保存しない（履歴が2行になるのを防ぐ）
   */
  async handleStockInput(event) {
    const input = event.target;
    if (input.dataset.saving === '1') return;
    const partCode = input.dataset.partCode;
    const currentStock = parseFloat(input.dataset.currentStock);
    const newStock = parseFloat(input.value);

    // 値が変わっていない・数値でない場合は何もしない
    if (isNaN(newStock) || newStock === currentStock) {
      if (isNaN(newStock)) input.value = currentStock;
      return;
    }

    input.dataset.saving = '1';
    try {
      await this._saveStockInput(input, partCode, currentStock, newStock);
    } finally {
      delete input.dataset.saving;
    }
  }

  async _saveStockInput(input, partCode, currentStock, newStock) {
    // 変更理由を入力してもらう
    // 在庫変更理由を入力（任意）
    const reason = prompt('在庫変更の理由を入力してください（任意）\n（例：入荷、出荷、不良品廃棄など）');

    // キャンセルされた場合のみ処理を中止
    if (reason === null) {
      input.value = currentStock; // 元に戻す
      return;
    }

    // 理由が空でもOK（任意化）

    // 在庫を更新
    const result = await this.inventoryLogic.directStockEdit(partCode, newStock, reason.trim());

    if (result.success) {
      this.showAlert(result.message, 'success');
      // データ属性を更新
      input.dataset.currentStock = newStock;
      // 画面をリロード
      await this.loadInventory();
    } else {
      this.showAlert(result.message, 'error');
      input.value = currentStock; // 元に戻す
    }
  }

  /**
   * エクセル／CSVインポートダイアログを表示（拡張子で読み方を切り替え、登録処理は共通）
   */
  showImportExcelDialog() {
    // ファイル選択用の input 要素を作成
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.xlsx, .xls, .csv';

    fileInput.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      this.showAlert('インポート中...', 'success');

      try {
        const isCsv = /\.csv$/i.test(file.name);
        const result = isCsv ? await excelManager.importBomCsv(file) : await excelManager.importExcel(file);

        if (result.success) {
          let message = result.changedCount === 0
            ? `インポート完了:\n変更はありませんでした（製品 ${result.productsCount}件・部品 ${result.partsCount}件とも今のデータと同じ）`
            : `インポート完了:\n製品 新規 ${result.productsAdded}件・変更 ${result.productsUpdated}件（変更なし ${result.productsSame}件）\n` +
              `部品 新規 ${result.partsAdded}件・変更 ${result.partsUpdated}件（変更なし ${result.partsSame}件）`;
          if (result.duplicateRows > 0) message += `\n※ 同じ製品・部品の行が ${result.duplicateRows}件重複していたため、後の行を使いました`;

          message = this._importMessage(message.replace(/\n/g, '<br>'), result.errors);
          this._recordImportErrors(isCsv ? 'CSV（製品・部品）' : 'Excel（製品・部品）', file.name, { ...result, message: result.summary });

          this.showAlert(message, result.errors && result.errors.length > 0 ? 'warning' : 'success');

          // 画面を更新
          await this.loadProducts();
        } else {
          this.showAlert('インポートに失敗しました: ' + (result.message || ''), 'error');
        }
      } catch (error) {
        console.error('インポートエラー詳細:', error);
        this.showAlert('インポートエラー: ' + error.message, 'error');
      }
    };

    fileInput.click();
  }

  /**
   * エクセルにエクスポート
   */
  async exportToExcel() {
    try {
      const result = await excelManager.exportToExcel();

      if (result.success) {
        this.showAlert(`${result.fileName} をダウンロードしました`, 'success');
      } else {
        this.showAlert(result.message, 'error');
      }
    } catch (error) {
      this.showAlert('エクスポートエラー: ' + error.message, 'error');
    }
  }

  /**
   * 在庫をエクセルにエクスポート
   */
  async exportInventoryToExcel() {
    try {
      const result = await excelManager.exportInventoryToExcel();

      if (result.success) {
        this.showAlert(`${result.fileName} をダウンロードしました`, 'success');
      } else {
        this.showAlert(result.message, 'error');
      }
    } catch (error) {
      this.showAlert('エクスポートエラー: ' + error.message, 'error');
    }
  }

  showAlert(message, type = 'success') {
    const alertDiv = document.createElement('div');
    alertDiv.className = `alert alert-${type}`;
    alertDiv.style.position = 'fixed';
    alertDiv.style.top = '20px';
    alertDiv.style.right = '20px';
    alertDiv.style.zIndex = '9999';
    alertDiv.style.maxWidth = '400px';
    alertDiv.innerHTML = message;
    document.body.appendChild(alertDiv);

    setTimeout(() => {
      alertDiv.remove();
    }, 5000);
  }

  // -------------------------
  // 発注管理
  // -------------------------

  // 発注管理をロード（サブタブ切り替え）
  async loadOrder() {
    if (!this._orderSubTab) this._orderSubTab = 'requests';
    const screen = document.getElementById('order-screen');

    const mkBtn = (id, label, active) => `
      <button id="${id}" style="padding: 10px 24px; border: none; background: none; cursor: pointer; font-size: 0.95rem;
        font-weight: ${active ? '700' : '400'}; color: ${active ? 'var(--primary)' : 'var(--text-muted)'};
        border-bottom: ${active ? '2px solid var(--primary)' : '2px solid transparent'}; margin-bottom: -2px;">
        ${label}
      </button>`;

    screen.innerHTML = `
      <div class="section-header" style="margin-bottom: 0;">
        <h2 class="section-title">📦 発注管理</h2>
      </div>
      <div style="display: flex; gap: 0; border-bottom: 2px solid var(--border); margin-bottom: var(--spacing-md);">
        ${mkBtn('subtab-order-requests', '📝 発注依頼', this._orderSubTab === 'requests')}
        ${mkBtn('subtab-order-recommend', '📋 発注推奨', this._orderSubTab === 'recommend')}
        ${mkBtn('subtab-order-pending', '📋 発注残', this._orderSubTab === 'pending')}
        ${mkBtn('subtab-order-history', '📦 発注履歴', this._orderSubTab === 'history')}
        ${mkBtn('subtab-order-items', '🗂 購入品', this._orderSubTab === 'items')}
      </div>
      <div id="order-subtab-content"></div>
    `;

    document.getElementById('subtab-order-requests')?.addEventListener('click', () => {
      this._orderSubTab = 'requests';
      this.loadOrder();
    });
    document.getElementById('subtab-order-recommend')?.addEventListener('click', () => {
      this._orderSubTab = 'recommend';
      this.loadOrder();
    });
    document.getElementById('subtab-order-pending')?.addEventListener('click', () => {
      this._orderSubTab = 'pending';
      this.loadOrder();
    });
    document.getElementById('subtab-order-history')?.addEventListener('click', () => {
      this._orderSubTab = 'history';
      this.loadOrder();
    });
    document.getElementById('subtab-order-items')?.addEventListener('click', () => {
      this._orderSubTab = 'items';
      this.loadOrder();
    });

    // 以前の発注記録（orderRecords）を新しい発注記録へ（1回だけ）
    await this.ensurePurchaseMigration();

    if (this._orderSubTab === 'requests') {
      await this.loadPurchaseRequests();
    } else if (this._orderSubTab === 'recommend') {
      await this.loadOrderRecommendations();
    } else if (this._orderSubTab === 'pending') {
      await this.loadPurchasePending();
    } else if (this._orderSubTab === 'items') {
      await this.loadPurchaseItems();
    } else {
      await this.loadPurchaseHistory();
    }
  }

  // 発注推奨サブ画面
  async loadOrderRecommendations() {
    const container = document.getElementById('order-subtab-content');
    container.innerHTML = '<div class="loading"></div>';

    const [parts, allInventory, allShipments, allOrders, suppliers, allCounts] = await Promise.all([
      this.db.getAll('parts'),
      this.db.getAll('inventory'),
      this.db.getAll('shipmentSchedules'),
      this.db.getAll('purchaseOrders'),
      this.db.getAll('suppliers'),
      this.db.getAll('partCounts')
    ]);

    // まだ数えていない部品は、在庫0として計算する（参考値）
    const countedSet = new Set(allCounts.map(c => c.partCode));
    const inventoryMap = new Map(allInventory.map(i => [i.partCode, countedSet.has(i.partCode) ? i.currentStock : 0]));
    const supplierMap  = new Map(suppliers.map(s => [s.supplierCode, s]));

    // 発注残 = まだ届いていない注文の明細（対象部品ごとに 数量 × 部品換算）
    const pendingOrderMap = PurchaseManager.pendingByPart(allOrders);

    const shipmentByProduct = new Map();
    // 必要数に入れるのは未出荷の出荷予定（取消・完了は除く。出荷日を過ぎた遅れも含める）
    for (const s of allShipments.filter(x => isActiveShipment(x))) {
      shipmentByProduct.set(s.productCode,
        (shipmentByProduct.get(s.productCode) || 0) + s.shipmentQuantity);
    }

    const partCodeSeen = new Map();
    for (const part of parts) {
      const shipmentQty = shipmentByProduct.get(part.productCode) || 0;
      const required    = part.quantity * shipmentQty;
      const currentStock = inventoryMap.get(part.partCode) || 0;
      const pendingOrder = pendingOrderMap.get(part.partCode) || 0;
      const safetyStock  = part.safetyStock || 0;

      if (!partCodeSeen.has(part.partCode)) {
        partCodeSeen.set(part.partCode, {
          partCode: part.partCode,
          partName: part.partName,
          supplierCode: part.supplierCode || '',
          supplier: supplierMap.get(part.supplierCode) || null,
          supplierName: part.supplier || '',
          orderMethod: part.orderMethod || '',
          orderLink: part.orderLink || '',
          orderTemplate: part.orderTemplate || '',
          materialShape:     part.materialShape     || '',
          materialDimension: part.materialDimension || '',
          materialSpec:      part.materialSpec      || '',
          materialUnit:      part.materialUnit      || '',
          materialYield:     part.materialYield     || 0,
          materialMemo:      part.materialMemo      || '',
          safetyStock, currentStock, pendingOrder,
          unconfirmed: !countedSet.has(part.partCode),
          required: 0,
          partId: part.id
        });
      }
      partCodeSeen.get(part.partCode).required += required;
    }

    const recommendations = [];
    for (const item of partCodeSeen.values()) {
      const shortage = item.required - item.currentStock - item.pendingOrder;
      const rawQty = Math.max(0, shortage) + item.safetyStock;
      const materialYield = item.materialYield || 0;
      const recommendedQty = materialYield > 0
        ? Math.ceil(rawQty / materialYield)
        : rawQty;
      const belowSafety = item.safetyStock > 0 &&
        (item.currentStock - item.required - item.pendingOrder) < item.safetyStock;

      if (shortage > 0 || belowSafety) {
        recommendations.push({ ...item, shortage, recommendedQty, materialYield });
      }
    }
    recommendations.sort((a, b) => b.shortage - a.shortage);

    // onclickからインデックス参照するためグローバルに保存
    window._orderRecommendations = recommendations;

    if (recommendations.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">✅</div>
          <div>現在の出荷予定に対して、発注が必要な部品はありません</div>
        </div>`;
      return;
    }

    const methodIcon = m => ({ 'メール外注': '📧', '通販': '🛒', '電話・FAX': '📠' }[m] || '📦');

    container.innerHTML = `
      <div class="alert alert-info" style="margin-bottom: var(--spacing-md);">
        💡 出荷予定に基づく発注推奨です。発注数を確認・修正してから「発注する」を押してください。
        まだ数えていない部品（未確認）は、在庫0として計算した参考値です。
      </div>
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>部品番号</th><th>部品名</th><th>発注方法</th><th>仕入先</th>
              <th>現在庫</th><th>発注残</th><th>必要数</th>
              <th>不足数</th><th>発注数（編集可）</th><th>操作</th>
            </tr>
          </thead>
          <tbody>
            ${recommendations.map((r, idx) => {
              const matLabel = getMaterialLabel(r);
              const unit = r.materialUnit || '個';
              return `
              <tr>
                <td>${r.partCode || '-'}</td>
                <td>
                  ${r.partName}
                  ${matLabel ? `<div style="font-size:0.8rem;color:var(--text-muted);margin-top:2px;">🪨 ${matLabel}</div>` : ''}
                </td>
                <td>${r.orderMethod ? `${methodIcon(r.orderMethod)} ${r.orderMethod}` : '-'}</td>
                <td>${r.supplier ? r.supplier.supplierName : (r.supplierCode || '-')}</td>
                <td>${r.unconfirmed ? '<span class="count-badge count-none" title="まだ数えていないので、在庫0として計算した参考値です">未確認</span><div class="inv-sub">在庫0で計算（参考値）</div>' : r.currentStock.toLocaleString('ja-JP')}</td>
                <td>${r.pendingOrder.toLocaleString('ja-JP')}</td>
                <td>${r.required.toLocaleString('ja-JP')}</td>
                <td class="${r.shortage > 0 ? 'text-danger' : ''}" style="font-weight:600;">
                  ${r.shortage > 0 ? '-' + r.shortage.toLocaleString('ja-JP') : '足りている'}
                </td>
                <td>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <input type="number" class="form-input recommend-qty-input"
                      id="recommend-qty-${idx}"
                      style="width:90px;padding:0.25rem 0.5rem;"
                      value="${r.recommendedQty}" min="1" />
                    <span style="font-size:0.85rem;color:var(--text-muted);">${unit}</span>
                  </div>
                  ${r.materialYield > 0 ? `<div style="font-size:0.75rem;color:var(--text-muted);margin-top:2px;">1${unit}=${r.materialYield}個取り</div>` : ''}
                </td>
                <td>
                  <button class="btn btn-sm btn-accent"
                    onclick="uiManager.executeOrderAction(${idx})">
                    発注する
                  </button>
                </td>
              </tr>
            `}).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  async executeOrderAction(idx) {
    const item = window._orderRecommendations?.[idx];
    if (!item) {
      this.showAlert('発注データが見つかりません。画面を再読み込みしてください。', 'error');
      return;
    }

    const qtyInput = document.getElementById(`recommend-qty-${idx}`);
    const orderQty = parseInt(qtyInput?.value) || item.recommendedQty;

    if (!orderQty || orderQty <= 0) {
      this.showAlert('発注数を入力してください', 'error');
      return;
    }

    let supplier = item.supplier;
    if (!supplier && item.supplierCode) {
      supplier = await this.db.get('suppliers', item.supplierCode);
    }

    const orderMethod = item.orderMethod || (supplier?.defaultOrderMethod) || '';
    const today = new Date().toISOString().slice(0, 10);

    let actionSuccess = true;

    if (orderMethod === 'メール外注') {
      actionSuccess = await this._openMailOrder(item, supplier, orderQty, today);
    } else if (orderMethod === '通販') {
      actionSuccess = this._openWebOrder(item);
    } else if (orderMethod === '電話・FAX') {
      const companyName = await this._getCompanyName();
      if (companyName === null) return;
      this._openPrintOrder(item, supplier, orderQty, today, companyName);
    }

    if (!actionSuccess) return;

    // 発注の記録を開く（前回その部品で頼んだ内容があれば、それを引き継ぐ）
    await this.openPurchaseOrderFromRecommendation({ ...item, supplier }, orderQty);
  }

  async _openMailOrder(item, supplier, orderQty, today) {
    const to = supplier?.email || '';
    if (!to) {
      this.showAlert('仕入先のメールアドレスが登録されていません。仕入先マスタを確認してください。', 'error');
      return false;
    }
    const subjectTemplate = supplier?.defaultEmailSubject || '【発注依頼】{部品名}';
    const subject = this._expandTemplate(subjectTemplate, item, orderQty, today);
    const bodyTemplate = item.orderTemplate ||
      `{仕入先名} 御中\n\nお世話になっております。\n以下の材料を発注いたします。\n\n部品番号: {部品番号}\n部品名: {部品名}\n材料: {材料名}\n数量: {発注数} {発注単位}\n希望納期: \n\n{材料メモ}\n\nよろしくお願いいたします。`;
    const body = this._expandTemplate(bodyTemplate, item, orderQty, today);
    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return true;
  }

  _openWebOrder(item) {
    if (!item.orderLink) {
      this.showAlert('通販URLが登録されていません。部品編集から発注リンクを設定してください。', 'error');
      return false;
    }
    window.open(item.orderLink, '_blank', 'noopener,noreferrer');
    return true;
  }

  /**
   * 発注書に載せる自社名（公開リポジトリに社名を書かないよう、SharePoint の設定データに保存）
   * 未登録なら1回だけ入力してもらう。キャンセル時は null
   */
  async _getCompanyName() {
    const rec = await this.db.get('appSettings', 'companyName');
    if (rec?.value) return rec.value;
    const name = (prompt('発注書に印字する自社名を入力してください（初回のみ。全員で共有されます）', '') || '').trim();
    if (!name) return null;
    await this.db.put('appSettings', { key: 'companyName', value: name });
    return name;
  }

  _openPrintOrder(item, supplier, orderQty, today, companyName = '') {
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const printWindow = window.open('', '_blank');
    const supplierName = supplier?.supplierName || item.supplierCode || '未登録';
    const fax   = supplier?.fax   || '';
    const phone = supplier?.phone || '';
    printWindow.document.write(`<!DOCTYPE html>
<html lang="ja"><head><meta charset="UTF-8"><title>発注書</title>
<style>
  body{font-family:'Meiryo',sans-serif;padding:40px;color:#000;}
  h1{font-size:24px;text-align:center;border-bottom:2px solid #000;padding-bottom:10px;}
  .meta{display:flex;justify-content:space-between;margin:20px 0;}
  .meta-block p{margin:4px 0;font-size:14px;}
  table{width:100%;border-collapse:collapse;margin-top:20px;}
  th,td{border:1px solid #000;padding:8px 12px;font-size:14px;}
  th{background:#eee;}
  @media print{button{display:none;}}
</style></head><body>
<h1>発 注 書</h1>
<div class="meta">
  <div class="meta-block">
    <p><strong>${supplierName} 御中</strong></p>
    ${fax   ? `<p>FAX: ${fax}</p>` : ''}
    ${phone ? `<p>TEL: ${phone}</p>` : ''}
  </div>
  <div class="meta-block" style="text-align:right;">
    <p>発注日: ${today}</p>
    <p>${esc(companyName)}</p>
  </div>
</div>
<table>
  <thead><tr><th>部品番号</th><th>部品名</th><th>数量</th><th>備考</th></tr></thead>
  <tbody>
    <tr>
      <td>${item.partCode || '-'}</td>
      <td>
        ${item.partName}
        ${getMaterialLabel(item) ? `<br><span style="font-size:12px;color:#555;">材料: ${getMaterialLabel(item)}</span>` : ''}
      </td>
      <td style="text-align:right;">${orderQty.toLocaleString('ja-JP')} ${item.materialUnit || '個'}</td>
      <td>${item.materialMemo || ''}</td>
    </tr>
  </tbody>
</table>
<p style="margin-top:20px;">希望納期: &nbsp;&nbsp;&nbsp;&nbsp;年&nbsp;&nbsp;月&nbsp;&nbsp;日</p>
<br><button onclick="window.print()" style="padding:8px 20px;font-size:14px;cursor:pointer;">🖨️ 印刷</button>
</body></html>`);
    printWindow.document.close();
  }

  _expandTemplate(template, item, orderQty, today) {
    return template
      .replace(/{部品名}/g,   item.partName || '')
      .replace(/{部品番号}/g,  item.partCode || '')
      .replace(/{発注数}/g,    (orderQty || '').toLocaleString('ja-JP'))
      .replace(/{仕入先名}/g,  item.supplier?.supplierName || item.supplierCode || '')
      .replace(/{発注日}/g,    today)
      .replace(/{材料名}/g,    getMaterialLabel(item) || '')
      .replace(/{発注単位}/g,  item.materialUnit || '個')
      .replace(/{材料メモ}/g,  item.materialMemo || '');
  }

  // 仕入先マスタ画面
  async loadSuppliers() {
    const suppliers = await this.db.getAll('suppliers');
    document.getElementById('suppliers-screen').innerHTML = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--spacing-md);">
          <h3 class="card-title">仕入先マスタ</h3>
          <div style="display:flex;gap:8px;">
            <button id="import-suppliers-from-parts-btn" class="btn btn-secondary" title="部品マスタ（構成表）にある仕入先のうち、まだ登録されていないものを追加します">構成表の仕入先を取り込む</button>
            <button id="add-supplier-btn" class="btn btn-primary">+ 仕入先追加</button>
          </div>
        </div>
        ${suppliers.length > 0 ? `
          <div class="table-container">
            <table class="data-table">
              <thead>
                <tr>
                  <th>仕入先コード</th><th>仕入先名</th><th>メール</th>
                  <th>電話</th><th>標準発注方法</th><th>操作</th>
                </tr>
              </thead>
              <tbody>
                ${suppliers.map(s => `
                  <tr>
                    <td>${s.supplierCode}</td>
                    <td>${s.supplierName}</td>
                    <td>${s.email ? `<a href="mailto:${s.email}" style="color:var(--primary);">${s.email}</a>` : '-'}</td>
                    <td>${s.phone || '-'}</td>
                    <td>${s.defaultOrderMethod || '-'}</td>
                    <td class="table-actions">
                      <button class="btn btn-sm btn-secondary" onclick="uiManager.showEditSupplierModal('${s.supplierCode}')">編集</button>
                      <button class="btn btn-sm btn-danger"    onclick="uiManager.deleteSupplier('${s.supplierCode}')">削除</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="empty-state"><div class="empty-state-icon">🏢</div>仕入先が登録されていません</div>'}
      </div>
    `;
    document.getElementById('add-supplier-btn')?.addEventListener('click', () => this.showAddSupplierModal());
    document.getElementById('import-suppliers-from-parts-btn')?.addEventListener('click', async () => {
      if (!confirm('部品マスタ（構成表）にある仕入先のうち、まだ仕入先マスタに無いものを登録します。よろしいですか？')) return;
      try {
        const n = await new PurchaseManager(this.db).importSuppliersFromParts();
        this.showAlert(n > 0 ? `仕入先を ${n}件 登録しました` : '新しく登録する仕入先はありませんでした');
        await this.loadSuppliers();
      } catch (e) {
        this.showAlert('取り込みに失敗しました: ' + e.message, 'error');
      }
    });
  }

  showAddSupplierModal() {
    document.getElementById('supplier-modal-title').textContent = '仕入先を追加';
    document.getElementById('supplier-code').value = '';
    document.getElementById('supplier-code').disabled = false;
    document.getElementById('supplier-name').value = '';
    document.getElementById('supplier-email').value = '';
    document.getElementById('supplier-phone').value = '';
    document.getElementById('supplier-fax').value = '';
    document.getElementById('supplier-order-method').value = '';
    document.getElementById('supplier-email-subject').value = '';
    document.getElementById('supplier-notes').value = '';
    this._editingSupplierCode = null;
    document.getElementById('supplier-modal').classList.add('active');
  }

  async showEditSupplierModal(supplierCode) {
    const supplier = await this.db.get('suppliers', supplierCode);
    if (!supplier) return;
    document.getElementById('supplier-modal-title').textContent = '仕入先を編集';
    document.getElementById('supplier-code').value = supplier.supplierCode;
    document.getElementById('supplier-code').disabled = true;
    document.getElementById('supplier-name').value = supplier.supplierName;
    document.getElementById('supplier-email').value = supplier.email || '';
    document.getElementById('supplier-phone').value = supplier.phone || '';
    document.getElementById('supplier-fax').value = supplier.fax || '';
    document.getElementById('supplier-order-method').value = supplier.defaultOrderMethod || '';
    document.getElementById('supplier-email-subject').value = supplier.defaultEmailSubject || '';
    document.getElementById('supplier-notes').value = supplier.notes || '';
    this._editingSupplierCode = supplierCode;
    document.getElementById('supplier-modal').classList.add('active');
  }

  async saveSupplier() {
    const supplier = new Supplier({
      supplierCode:        document.getElementById('supplier-code').value.trim(),
      supplierName:        document.getElementById('supplier-name').value.trim(),
      email:               document.getElementById('supplier-email').value.trim(),
      phone:               document.getElementById('supplier-phone').value.trim(),
      fax:                 document.getElementById('supplier-fax').value.trim(),
      defaultOrderMethod:  document.getElementById('supplier-order-method').value,
      defaultEmailSubject: document.getElementById('supplier-email-subject').value.trim(),
      notes:               document.getElementById('supplier-notes').value.trim()
    });
    const errors = supplier.validate();
    if (errors.length > 0) {
      this.showAlert(errors.join('<br>'), 'error');
      return;
    }
    try {
      await this.db.put('suppliers', supplier.toObject());
      this.showAlert('仕入先を保存しました', 'success');
      this.closeAllModals();
      await this.loadSuppliers();
    } catch (error) {
      this.showAlert('エラー: ' + error.message, 'error');
    }
  }

  async deleteSupplier(supplierCode) {
    if (!confirm(`仕入先 ${supplierCode} を削除しますか？`)) return;
    await this.db.delete('suppliers', supplierCode);
    this.showAlert('仕入先を削除しました', 'success');
    await this.loadSuppliers();
  }

  // 部品・在庫の一覧の「📦 発注」: 発注の記録を開く（前回その部品で頼んだ内容があれば引き継ぐ）
  async showOrderModal(partId) {
    const part = await this.db.get('parts', parseInt(partId));
    if (!part) {
      this.showAlert('部品が見つかりません', 'error');
      return;
    }
    const supplier = part.supplierCode ? await this.db.get('suppliers', part.supplierCode) : null;
    await this.openPurchaseOrderFromRecommendation(
      { ...part, supplier: supplier || (part.supplier ? { supplierName: part.supplier } : null) }, '');
  }

  // 製品出荷記録をロード（サブタブ切り替え）
  async loadShipment() {
    if (!this._shipmentSubTab) this._shipmentSubTab = 'schedule';
    const screen = document.getElementById('shipment-screen');

    // サブタブのヘッダーだけ描画し、中身は各サブローダーに委譲
    screen.innerHTML = `
      <div class="section-header" style="margin-bottom: 0;">
        <h2 class="section-title">🚚 製品出荷記録</h2>
      </div>
      <div style="display: flex; gap: 0; border-bottom: 2px solid var(--border); margin-bottom: var(--spacing-md);">
        <button id="subtab-schedule" class="subtab-btn ${this._shipmentSubTab === 'schedule' ? 'subtab-active' : ''}"
          style="padding: 10px 24px; border: none; background: none; cursor: pointer; font-size: 0.95rem; font-weight: ${this._shipmentSubTab === 'schedule' ? '700' : '400'}; color: ${this._shipmentSubTab === 'schedule' ? 'var(--primary)' : 'var(--text-muted)'}; border-bottom: ${this._shipmentSubTab === 'schedule' ? '2px solid var(--primary)' : '2px solid transparent'}; margin-bottom: -2px;">
          📋 製品出荷予定
        </button>
        <button id="subtab-history" class="subtab-btn ${this._shipmentSubTab === 'history' ? 'subtab-active' : ''}"
          style="padding: 10px 24px; border: none; background: none; cursor: pointer; font-size: 0.95rem; font-weight: ${this._shipmentSubTab === 'history' ? '700' : '400'}; color: ${this._shipmentSubTab === 'history' ? 'var(--primary)' : 'var(--text-muted)'}; border-bottom: ${this._shipmentSubTab === 'history' ? '2px solid var(--primary)' : '2px solid transparent'}; margin-bottom: -2px;">
          📦 製品出荷履歴
        </button>
        <button id="subtab-edilog" class="subtab-btn ${this._shipmentSubTab === 'edilog' ? 'subtab-active' : ''}"
          style="padding: 10px 24px; border: none; background: none; cursor: pointer; font-size: 0.95rem; font-weight: ${this._shipmentSubTab === 'edilog' ? '700' : '400'}; color: ${this._shipmentSubTab === 'edilog' ? 'var(--primary)' : 'var(--text-muted)'}; border-bottom: ${this._shipmentSubTab === 'edilog' ? '2px solid var(--primary)' : '2px solid transparent'}; margin-bottom: -2px;">
          📝 EDI反映履歴
        </button>
        <button id="subtab-changelog" class="subtab-btn ${this._shipmentSubTab === 'changelog' ? 'subtab-active' : ''}"
          style="padding: 10px 24px; border: none; background: none; cursor: pointer; font-size: 0.95rem; font-weight: ${this._shipmentSubTab === 'changelog' ? '700' : '400'}; color: ${this._shipmentSubTab === 'changelog' ? 'var(--primary)' : 'var(--text-muted)'}; border-bottom: ${this._shipmentSubTab === 'changelog' ? '2px solid var(--primary)' : '2px solid transparent'}; margin-bottom: -2px;">
          ✏️ 変更履歴
        </button>
      </div>
      <div id="shipment-subtab-content"></div>
    `;

    document.getElementById('subtab-schedule')?.addEventListener('click', () => {
      this._shipmentSubTab = 'schedule';
      this.loadShipment();
    });
    document.getElementById('subtab-history')?.addEventListener('click', () => {
      this._shipmentSubTab = 'history';
      this.loadShipment();
    });
    document.getElementById('subtab-edilog')?.addEventListener('click', () => {
      this._shipmentSubTab = 'edilog';
      this.loadShipment();
    });
    document.getElementById('subtab-changelog')?.addEventListener('click', () => {
      this._shipmentSubTab = 'changelog';
      this.loadShipment();
    });

    if (this._shipmentSubTab === 'schedule') {
      await this.loadShipmentSchedule();
    } else if (this._shipmentSubTab === 'edilog') {
      await this.loadEdiLog();
    } else if (this._shipmentSubTab === 'changelog') {
      await this.loadShipmentChangeLog();
    } else {
      await this.loadShipmentHistory();
    }
  }

  /**
   * 出荷予定・出荷履歴の共通絞り込み
   *  keyword     : 発注番号・製品番号・製品名・備考の部分一致（検索ボックスから）
   *  orderNo     : 発注番号の部分一致
   *  productCode : 製品番号の完全一致
   *  productName : 製品名の部分一致
   *  shipmentDate: 出荷日の完全一致
   */
  _filterShipments(list, filters) {
    // 全角/半角・大文字/小文字・カタカナ/ひらがな・記号の違いを無視
    const has = (v, q) => FuzzyMatch.has(v, q);
    return list.filter(s =>
      (!filters.keyword || has(s.orderNo, filters.keyword) || has(s.productCode, filters.keyword) || has(s.productName, filters.keyword) || has(s.note, filters.keyword)) &&
      (!filters.orderNo || has(s.orderNo, filters.orderNo)) &&
      (!filters.productCode || s.productCode === filters.productCode) &&
      (!filters.productName || has(s.productName, filters.productName)) &&
      (!filters.shipmentDate || s.shipmentDate === filters.shipmentDate)
    );
  }

  /**
   * 絞り込み中の表示（解除ボタン付き）
   *  件数に加えて、引っかかった製品の数量の合計を出す。製品が複数なら製品ごとの内訳も出す
   * @param {object} filters
   * @param {Array} list - 絞り込んだ後の行（予定は残数、履歴は出荷数を合計する）
   * @param {string} qtyLabel - 数量の呼び方（「残数」「出荷数」）
   */
  _shipmentFilterBar(filters, list, qtyLabel = '数量') {
    const count = list.length;
    const labels = [];
    if (filters.keyword) labels.push(`キーワード「${filters.keyword}」`);
    if (filters.status) labels.push(`状態 ${filters.status}`);
    if (filters.orderNo) labels.push(`発注番号「${filters.orderNo}」`);
    if (filters.productCode) labels.push(`製品番号 ${filters.productCode}`);
    if (filters.productName) labels.push(`製品名「${filters.productName}」`);
    if (filters.shipmentDate) labels.push(`出荷日 ${filters.shipmentDate}`);
    if (labels.length === 0) return '';

    // 製品ごとの合計（数量の多い順）
    const byProduct = new Map();
    for (const r of list) {
      const key = r.productCode || r.productName || '';
      const cur = byProduct.get(key) || { code: r.productCode || '', name: r.productName || '', qty: 0, rows: 0 };
      cur.qty += Number(r.shipmentQuantity) || 0;
      cur.rows++;
      byProduct.set(key, cur);
    }
    const total = [...byProduct.values()].reduce((a, p) => a + p.qty, 0);
    const products = [...byProduct.values()].sort((a, b) => b.qty - a.qty || a.code.localeCompare(b.code));
    const fmt = (n) => n.toLocaleString('ja-JP');
    const esc = (t) => this._escNote(t);

    const breakdown = products.length > 1 ? `
        <details class="ship-filter-breakdown">
          <summary>製品ごとの内訳（${products.length}製品）</summary>
          <table class="ship-filter-breakdown-table">
            ${products.map(p => `
              <tr>
                <td>${esc(p.code)}</td>
                <td>${esc(p.name)}</td>
                <td class="num">${fmt(p.rows)}件</td>
                <td class="num"><strong>${fmt(p.qty)}</strong></td>
              </tr>`).join('')}
          </table>
        </details>` : '';

    return `
      <div class="ship-filter-bar">
        <div style="display: flex; align-items: center; flex-wrap: wrap; gap: var(--spacing-sm);">
          <span>🔍 絞り込み中: ${esc(labels.join(' ／ '))} … ${fmt(count)}件</span>
          ${count > 0 ? `<span class="ship-filter-total">${products.length}製品・${qtyLabel} 合計 <strong>${fmt(total)}</strong></span>` : ''}
          <button class="btn btn-sm btn-secondary" onclick="uiManager.clearShipmentFilter()">✕ 解除</button>
        </div>
        ${breakdown}
      </div>`;
  }

  /** 現在のサブタブ（予定/履歴）に絞り込みを適用（検索ボックスから呼ばれる） */
  async applyShipmentFilter(filters) {
    if (this._shipmentSubTab === 'history') {
      await this.loadShipmentHistory(filters);
    } else {
      // 状態（有効／要確認／完了…）の選択は、検索しても保つ
      const status = this._scheduleFilters?.status;
      await this.loadShipmentSchedule({ ...(status ? { status } : {}), ...filters });
    }
  }

  /** 絞り込みを解除 */
  async clearShipmentFilter() {
    const input = document.getElementById('global-search');
    if (input) input.value = '';
    await this.applyShipmentFilter({});
  }

  /**
   * 出荷予定・出荷履歴を「出荷日ごとの折りたたみ」で描画する（tbody を日付ごとに分ける）
   * @param {Array} list - 並べ替え・絞り込み済みのデータ
   * @param {'schedule'|'history'} kind - 予定 or 履歴（開閉状態を別々に覚える）
   * @param {Function} rowHtml - 1行分の <td>…</td> を返す関数
   * @param {object} filters - 現在の絞り込み条件
   * @param {string} emptyHtml - データが無いときの行
   */
  _renderShipmentDateGroups(list, kind, rowHtml, filters, emptyHtml) {
    if (list.length === 0) return `<tbody>${emptyHtml}</tbody>`;
    if (!this._shipExpanded) this._shipExpanded = {};

    // 日付ごとにまとめる（並び順は list のまま）
    const groups = [];
    const byDate = new Map();
    for (const item of list) {
      const d = item.shipmentDate || '(日付なし)';
      if (!byDate.has(d)) { byDate.set(d, []); groups.push(d); }
      byDate.get(d).push(item);
    }

    // 今日（yyyy-mm-dd）
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    // 最初に開いておく日付（初回のみ）: 予定=今日以降で一番近い日、履歴=一番新しい日
    if (!this._shipExpanded[kind]) {
      const first = kind === 'schedule' ? (groups.find(d => d >= today) || groups[groups.length - 1]) : groups[0];
      this._shipExpanded[kind] = new Set(first ? [first] : []);
    }
    const expanded = this._shipExpanded[kind];
    // 絞り込み中は結果が見えるよう全部開く
    const filtering = ['keyword', 'orderNo', 'productCode', 'productName', 'shipmentDate', 'status'].some(k => filters[k]);

    const week = ['日', '月', '火', '水', '木', '金', '土'];
    const weekday = (d) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
      return m ? week[new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : '';
    };

    // 出荷予定: 今日より前の日付は「過去の出荷予定」の枠にまとめる（既定は閉じる。絞り込み中は開く）
    const isPast = (d) => kind === 'schedule' && d !== '(日付なし)' && d < today;
    const pastDates = groups.filter(isPast);
    const pastOpen = filtering || !!this._shipPastOpen;

    const dayHtml = groups.map(d => {
      const items = byDate.get(d);
      const open = filtering || expanded.has(d);
      const past = isPast(d);
      const total = items.reduce((sum, x) => sum + (Number(x.shipmentQuantity) || 0), 0);
      let badge = '';
      if (d === today) badge = '<span class="ship-date-badge ship-date-today">今日</span>';
      else if (kind === 'schedule' && d < today) badge = '<span class="ship-date-badge ship-date-past">過去</span>';
      const wd = weekday(d);
      return `
        <tbody class="ship-date-group${past ? ' ship-past-day' : ''}" data-date="${d}"${past && !pastOpen ? ' style="display: none;"' : ''}>
          <tr class="ship-date-header" data-kind="${kind}" data-date="${d}" onclick="uiManager.toggleShipmentDate(this)">
            <td colspan="${kind === 'schedule' ? 8 : 6}">
              <span class="ship-date-indicator">${open ? '▼' : '▶'}</span>
              <b>${d}</b>${wd ? `（${wd}）` : ''} ${badge}
              <span class="ship-date-summary">${items.length}件 ・ 出荷数 合計 ${total.toLocaleString('ja-JP')}</span>
              ${kind === 'schedule' ? `<button class="btn btn-small btn-secondary ship-date-print" title="この日の出荷予定を印刷"
                onclick="event.stopPropagation(); uiManager.printShipmentSchedule(['${d}'])">🖨 印刷</button>` : ''}
            </td>
          </tr>
          ${items.map(x => `<tr class="ship-date-row"${open ? '' : ' style="display: none;"'}>${rowHtml(x)}</tr>`).join('')}
        </tbody>`;
    }).join('');

    if (pastDates.length === 0) return dayHtml;

    // 「過去の出荷予定」の枠（押すと中の日付ごとの見出しを表示）
    const pastItems = pastDates.flatMap(d => byDate.get(d));
    const pastTotal = pastItems.reduce((sum, x) => sum + (Number(x.shipmentQuantity) || 0), 0);
    const pastHeader = `
        <tbody class="ship-past-wrap">
          <tr class="ship-date-header ship-past-header" onclick="uiManager.togglePastShipments()">
            <td colspan="8">
              <span class="ship-date-indicator ship-past-indicator">${pastOpen ? '▼' : '▶'}</span>
              <b>過去の出荷予定</b> <span class="ship-date-badge ship-date-past">過去</span>
              <span class="ship-date-summary">${pastDates[0]} 〜 ${pastDates[pastDates.length - 1]} ・ ${pastDates.length}日分 ・ ${pastItems.length}件 ・ 出荷数 合計 ${pastTotal.toLocaleString('ja-JP')}</span>
              <span class="ship-past-hint">${pastOpen ? '' : '押すと日付ごとに表示'}</span>
            </td>
          </tr>
        </tbody>`;
    return pastHeader + dayHtml;
  }

  /** 「過去の出荷予定」の枠を開閉（開いた状態はアプリを開いている間保つ） */
  togglePastShipments() {
    this._shipPastOpen = !this._shipPastOpen;
    const open = this._shipPastOpen;
    const root = document.getElementById('shipment-subtab-content') || document;
    root.querySelectorAll('.ship-past-day').forEach(tb => { tb.style.display = open ? '' : 'none'; });
    if (open) this.fitShipmentCells();
    const ind = root.querySelector('.ship-past-indicator');
    if (ind) ind.textContent = open ? '▼' : '▶';
    const hint = root.querySelector('.ship-past-hint');
    if (hint) hint.textContent = open ? '' : '押すと日付ごとに表示';
  }

  /** 出荷日の見出しクリックで開閉 */
  toggleShipmentDate(headerRow) {
    const { kind, date } = headerRow.dataset;
    const rows = headerRow.parentElement.querySelectorAll('.ship-date-row');
    const open = rows.length > 0 && rows[0].style.display === 'none';
    rows.forEach(r => { r.style.display = open ? '' : 'none'; });
    if (open) this.fitShipmentCells(headerRow.parentElement);
    headerRow.querySelector('.ship-date-indicator').textContent = open ? '▼' : '▶';
    if (!this._shipExpanded) this._shipExpanded = {};
    if (!this._shipExpanded[kind]) this._shipExpanded[kind] = new Set();
    if (open) this._shipExpanded[kind].add(date); else this._shipExpanded[kind].delete(date);
  }

  /** すべて開く / すべて閉じる */
  toggleAllShipmentDates(open) {
    document.querySelectorAll('#shipment-subtab-content .ship-date-header').forEach(h => {
      const rows = h.parentElement.querySelectorAll('.ship-date-row');
      const isOpen = rows.length > 0 && rows[0].style.display !== 'none';
      if (isOpen !== open) this.toggleShipmentDate(h);
    });
  }

  /** 「すべて開く／閉じる」ボタン */
  _shipmentDateButtons() {
    return `
      <button class="btn btn-sm btn-secondary" onclick="uiManager.toggleAllShipmentDates(true)">▼ すべて開く</button>
      <button class="btn btn-sm btn-secondary" onclick="uiManager.toggleAllShipmentDates(false)">▶ すべて閉じる</button>`;
  }

  // ─────────────────────────────────────────────
  // 出荷予定の備考（セルをクリックしてその場で入力）
  // ─────────────────────────────────────────────

  /** 備考などの自由入力をHTMLに出すときの文字の置き換え */
  _escNote(t) {
    return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /** 備考の改行は、一覧では「 / 」でつないで1行で見せる */
  _noteOneLine(t) {
    return String(t ?? '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).join(' / ');
  }

  /**
   * 出荷予定の一覧: 1行に収まらない文字は、セルの幅に合わせて文字を小さくする
   * （Excel の「縮小して全体を表示」と同じ考え方）
   * @param {Element} [root] - この中の行だけ処理（省略時は一覧全体）
   */
  fitShipmentCells(root) {
    const base = root || document.querySelector('#shipment-subtab-content .ship-schedule-table');
    if (!base) return;
    const MIN_PX = 9;   // これより小さくはしない（読めなくなるため。超える分は「…」）
    base.querySelectorAll('tr.ship-date-row > td').forEach(td => {
      if (td.classList.contains('ship-note-editing') || td.classList.contains('ship-ops-cell')) return;
      td.style.fontSize = '';
      if (td.offsetParent === null) return;          // 閉じている日付の行は開いたときに処理
      if (td.scrollWidth <= td.clientWidth) return;
      const basePx = parseFloat(getComputedStyle(td).fontSize);
      const cs = getComputedStyle(td);
      const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      let px = Math.max(MIN_PX, Math.floor(basePx * (td.clientWidth - pad) / (td.scrollWidth - pad) * 0.97 * 10) / 10)   // 0.97: 小数点以下のはみ出し対策;
      td.style.fontSize = px + 'px';
      // 丸めの誤差で少しはみ出す場合は 0.5px ずつ小さくする
      while (td.scrollWidth > td.clientWidth && px > MIN_PX) {
        px = Math.max(MIN_PX, px - 0.5);
        td.style.fontSize = px + 'px';
      }
    });
  }

  /**
   * 備考セルをクリック → その場で入力欄にする（Excelのセル入力と同じ感覚）
   *  Enter / Tab / 欄の外をクリック … 保存
   *  Alt+Enter / Shift+Enter       … 改行
   *  Esc                           … 入力を取り消して元に戻す
   */
  // ─────────────────────────────────────────────
  // 出荷予定の残数・希望納期、出荷履歴の出荷数を、セルで直接編集する
  //  クリックで入力欄 → Enter・欄の外で保存／Esc で取り消し
  // ─────────────────────────────────────────────

  async editShipmentCell(td) {
    if (td.querySelector('input')) return;   // 入力中
    const id = td.dataset.id;
    const field = td.dataset.field;
    const isHistory = field.startsWith('h');
    const isDate = field === 'date' || field === 'hdate';
    const isText = field === 'orderNo' || field === 'horderNo';
    const rec = await this.db.get(isHistory ? 'shipmentHistory' : 'shipmentSchedules', id);
    if (!rec) return;

    if (field === 'qty' && rec.status && rec.status !== '有効') {
      this.showAlert(`${rec.status}の出荷予定の残数は変えられません（必要なら「編集」で状態を確認してください）`, 'error');
      return;
    }

    const before = isDate ? (rec.shipmentDate || '') : isText ? (rec.orderNo || '') : (Number(rec.shipmentQuantity) || 0);
    const input = document.createElement('input');
    input.className = 'ship-cell-input';
    if (isDate) {
      input.type = 'date';
      input.value = before;
    } else if (isText) {
      input.type = 'text';
      input.value = before;
      input.placeholder = '0000000-000';
    } else {
      input.type = 'number';
      input.min = '0';
      input.step = '1';
      input.inputMode = 'numeric';
      input.value = before;
    }
    const html = td.innerHTML;

    // 入力欄にしても列の幅・行の高さが変わらないよう、今の大きさで固定する
    const unfreeze = this._freezeTableSize(td);
    const cs = getComputedStyle(td);
    const innerH = td.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    input.style.height = `${Math.max(18, innerH)}px`;
    input.style.fontSize = cs.fontSize;   // 縮小表示中の文字の大きさもそのまま

    td.classList.add('ship-cell-editing');
    td.textContent = '';
    td.appendChild(input);
    input.focus();
    if (input.type !== 'date') input.select();

    let done = false;
    const restore = () => {
      td.classList.remove('ship-cell-editing');
      td.innerHTML = html;
      unfreeze();
      this.fitShipmentCells(td.parentElement);
    };
    const finish = async (save) => {
      if (done) return;
      done = true;
      const raw = input.value.trim();
      if (!save) { restore(); return; }

      let value;
      if (isDate) {
        value = raw;
        if (!value) { this.showAlert(`${field === 'date' ? '希望納期' : '出荷日'}を入力してください`, 'error'); restore(); return; }
      } else if (isText) {
        value = OrderManager.normalizeOrderNo(raw);
        if (!value) { this.showAlert('発注番号を入力してください', 'error'); restore(); return; }
      } else {
        value = Number(raw);
        if (raw === '' || !Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
          this.showAlert('0以上の整数を入力してください', 'error');
          restore();
          return;
        }
      }
      if (value === before) { restore(); return; }

      input.disabled = true;
      try {
        const msg = field === 'hqty' ? await this._saveHistoryQty(id, value)
          : field === 'hdate' ? await this._saveHistoryDate(id, value)
          : field === 'horderNo' ? await this._saveHistoryOrderNo(id, value)
          : field === 'orderNo' ? await this._saveScheduleOrderNo(id, value)
          : await this._saveScheduleCell(id, field, value);
        this.showAlert(msg, 'success');
      } catch (error) {
        console.error('出荷記録の保存に失敗:', error);
        this.showAlert('保存に失敗しました: ' + error.message, 'danger');
      }
      // 並び順・合計・注残在庫が変わるので表を作り直す
      if (isHistory) await this.loadShipmentHistory(this._historyFilters || {});
      else await this.loadShipmentSchedule(this._scheduleFilters || {});
    };

    input.addEventListener('click', e => e.stopPropagation());
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  /**
   * 出荷記録の変更履歴（手動で変えた記録）を書く操作（db.batch 用）
   * @param {'出荷予定'|'出荷履歴'} target
   * @param {object} rec - 変えた出荷予定・出荷履歴（発注番号・製品の表示用）
   * @param {string} action - 変えた項目（「残数」など）か、「追加」「削除」
   * @param {*} before / after - 変える前・後（無ければ空）
   * @param {string} [detail] - 連動して変わったこと（出荷済数・在庫など）
   */
  _changeLogOp(target, rec, action, before, after, detail = '') {
    const at = Date.now();
    this._chgSeq = ((this._chgSeq || 0) + 1) % 10000;
    return {
      op: 'put', store: 'shipmentChangeLog', data: {
        id: `CHG_${at}_${String(this._chgSeq).padStart(4, '0')}`,
        at,
        user: StockHistory.currentUserName(),
        target,
        orderNo: rec?.orderNo || '',
        productCode: rec?.productCode || '',
        productName: rec?.productName || '',
        action,
        before: before ?? '',
        after: after ?? '',
        detail
      }
    };
  }

  /**
   * 出荷予定の発注番号を保存
   * 発注番号が出荷予定のキーなので、新しい番号のキーに付け替える（同じ番号の出荷予定が既にあれば保存しない）。
   * 新しい番号の出荷履歴が先に取り込まれていれば（未反映のもの）、その出荷数を差し引く
   */
  async _saveScheduleOrderNo(id, newNo) {
    const old = await this.db.get('shipmentSchedules', id);
    if (!old) throw new Error('出荷予定が見つかりません');
    if (newNo !== id && await this.db.get('shipmentSchedules', newNo)) {
      throw new Error(`発注番号 ${newNo} の出荷予定はすでにあります`);
    }
    const s = { ...old, id: newNo, orderNo: newNo, updatedAt: Date.now() };
    const { ops: extra, applied } = await orderManager.applyPendingHistoryTo(s);
    const ops = [];
    if (newNo !== id) ops.push({ op: 'delete', store: 'shipmentSchedules', key: id });
    ops.push({ op: 'put', store: 'shipmentSchedules', data: s }, ...extra);
    ops.push(this._changeLogOp('出荷予定', s, '発注番号', old.orderNo || '（なし）', newNo,
      applied ? `出荷履歴にある出荷 ${applied}件を差し引き、残 ${s.shipmentQuantity}` : ''));
    await this.db.batch(ops);
    return `発注番号を ${newNo} にしました` + (applied ? `（出荷履歴にある出荷 ${applied}件を差し引き、残 ${s.shipmentQuantity}）` : '');
  }

  /** 出荷履歴の出荷日を保存 */
  async _saveHistoryDate(id, value) {
    const h = await this.db.get('shipmentHistory', id);
    if (!h) throw new Error('出荷履歴が見つかりません');
    await this.db.batch([
      { op: 'put', store: 'shipmentHistory', data: { ...h, shipmentDate: value, updatedAt: Date.now() } },
      this._changeLogOp('出荷履歴', h, '出荷日', h.shipmentDate || '', value)
    ]);
    return `出荷日を ${value} にしました`;
  }

  /**
   * 出荷履歴の発注番号を保存
   * 出荷数を、前の番号の出荷予定から新しい番号の出荷予定へ移す（出荷済数を付け替える）
   *  - EDI に対応していない取引先: 残が0なら完了、残があれば有効
   *  - EDI の取引先: 新しい番号の出荷予定は、出荷履歴に載ったので完了（今までの決まりどおり）。前の番号の状態は変えない
   *  - 新しい番号の出荷予定が無ければ未反映にしておき、あとで出荷予定が来たら反映する
   */
  async _saveHistoryOrderNo(id, newNo) {
    const h = await this.db.get('shipmentHistory', id);
    if (!h) throw new Error('出荷履歴が見つかりません');
    const qty = Number(h.shipmentQuantity) || 0;
    const oldNo = OrderManager.normalizeOrderNo(h.orderNo || '');
    const at = Date.now();
    const ops = [];
    const notes = [];
    // 連動して変わった出荷予定は notes にまとめ、変更履歴の「連動」に書く

    // 前の番号の出荷予定から出荷数を戻す
    if (h.applied !== false && oldNo && qty > 0) {
      const s0 = await this.db.get('shipmentSchedules', oldNo);
      if (s0) {
        const s = { ...s0, updatedAt: at };
        s.shippedQty = Math.max(0, (Number(s0.shippedQty) || 0) - qty);
        const remain = Math.max(0, (Number(s.orderQty) || 0) - s.shippedQty);
        if (!OrderManager.isEdiCustomer(s) && s.status !== '取消') s.status = remain === 0 ? '完了' : '有効';
        OrderManager.recalc(s);
        ops.push({ op: 'put', store: 'shipmentSchedules', data: s });
        notes.push(`${oldNo} の出荷済数を ${s0.shippedQty || 0}→${s.shippedQty}` + (s.status !== s0.status ? `（${s0.status}→${s.status}）` : ''));
      }
    }

    // 新しい番号の出荷予定に出荷数を足す
    let applied = false;
    const s1 = qty > 0 ? await this.db.get('shipmentSchedules', newNo) : null;
    if (s1) {
      const s = { ...s1, updatedAt: at };
      s.shippedQty = (Number(s1.shippedQty) || 0) + qty;
      const remain = Math.max(0, (Number(s.orderQty) || 0) - s.shippedQty);
      if (s.status === '有効' && (OrderManager.isEdiCustomer(s) || remain === 0)) s.status = '完了';
      else if (!OrderManager.isEdiCustomer(s) && s.status === '完了' && remain > 0) s.status = '有効';
      OrderManager.recalc(s);
      ops.push({ op: 'put', store: 'shipmentSchedules', data: s });
      notes.push(`${newNo} の出荷済数を ${s1.shippedQty || 0}→${s.shippedQty}` + (s.status !== s1.status ? `（${s1.status}→${s.status}）` : ''));
      applied = true;
    } else if (qty > 0) {
      notes.push(`${newNo} の出荷予定は無いので、出荷予定が来たら反映します`);
    }

    ops.unshift({ op: 'put', store: 'shipmentHistory', data: { ...h, orderNo: newNo, applied, updatedAt: at } });
    ops.push(this._changeLogOp('出荷履歴', { ...h, orderNo: newNo }, '発注番号', oldNo || '（なし）', newNo, notes.join('・')));
    await this.db.batch(ops);
    return `発注番号を ${newNo} にしました` + (notes.length ? `（${notes.join('・')}）` : '');
  }

  /**
   * 表の列幅とセルの行の高さを、今の大きさで固定する（セルを入力欄にしても表が動かないように）
   * @returns {Function} 行の高さの固定を解く関数
   */
  _freezeTableSize(td) {
    const table = td.closest('table');
    const row = td.parentElement;
    const headCells = [...(table?.tHead?.rows[0]?.cells || [])];
    const saved = { rowHeight: row.style.height };
    if (table && headCells.length && table.style.tableLayout !== 'fixed') {
      const widths = headCells.map(c => c.getBoundingClientRect().width);
      headCells.forEach((c, i) => { c.style.width = `${widths[i]}px`; });
      table.style.tableLayout = 'fixed';
    }
    row.style.height = `${row.getBoundingClientRect().height}px`;
    // 列幅は固定したままにする（元に戻すとブラウザの計算し直しで数px動くため。保存すると表は作り直される）
    return () => {
      row.style.height = saved.rowHeight;
    };
  }

  /** 出荷予定の残数・希望納期を保存（「編集」と同じく、発注数量 = 出荷済数 + 残数） */
  async _saveScheduleCell(id, field, value) {
    const latest = await this.db.get('shipmentSchedules', id);
    if (!latest) throw new Error('出荷予定が見つかりません');
    const s = { ...latest, updatedAt: Date.now() };
    if (field === 'date') {
      s.shipmentDate = value;
      await this.db.batch([
        { op: 'put', store: 'shipmentSchedules', data: s },
        this._changeLogOp('出荷予定', s, '希望納期', latest.shipmentDate || '', value)
      ]);
      return `希望納期を ${value} にしました`;
    }
    s.shippedQty = Number(latest.shippedQty) || 0;
    s.orderQty = s.shippedQty + value;
    OrderManager.recalc(s);
    await this.db.batch([
      { op: 'put', store: 'shipmentSchedules', data: s },
      this._changeLogOp('出荷予定', s, '残数', Number(latest.shipmentQuantity) || 0, value,
        `発注数量 ${latest.orderQty ?? '-'}→${s.orderQty}`)
    ]);
    return `残数を ${value} にしました`;
  }

  /**
   * 出荷履歴の出荷数を保存
   * 取込のときと同じく、差の分だけ「つながっている出荷予定の出荷済数」と「部品の現在庫」も直す
   */
  async _saveHistoryQty(id, value) {
    const h = await this.db.get('shipmentHistory', id);
    if (!h) throw new Error('出荷履歴が見つかりません');
    const prev = Number(h.shipmentQuantity) || 0;
    const delta = value - prev;
    const ops = [{ op: 'put', store: 'shipmentHistory', data: { ...h, shipmentQuantity: value, updatedAt: Date.now() } }];
    const notes = [];
    const label = `製品出荷履歴の修正: ${h.productCode} ${h.orderNo || ''} 出荷数 ${prev}→${value}`.replace(/\s+/g, ' ');

    // 出荷予定（反映済みのとき）
    if (h.applied !== false && h.orderNo) {
      const sid = OrderManager.normalizeOrderNo(h.orderNo);
      const s0 = sid && await this.db.get('shipmentSchedules', sid);
      if (s0) {
        const s = { ...s0, updatedAt: Date.now() };
        s.shippedQty = Math.max(0, (Number(s0.shippedQty) || 0) + delta);
        const remain = Math.max(0, (Number(s.orderQty) || 0) - s.shippedQty);
        // EDI に対応していない取引先: 残が0なら完了、残があれば有効（EDI の取引先は状態を変えない）
        if (!OrderManager.isEdiCustomer(s) && s.status !== '取消') {
          s.status = remain === 0 ? '完了' : '有効';
        }
        OrderManager.recalc(s);
        ops.push({ op: 'put', store: 'shipmentSchedules', data: s });
        notes.push(`出荷予定の出荷済数も ${s0.shippedQty || 0}→${s.shippedQty}` + (s.status !== s0.status ? `（${s0.status}→${s.status}）` : ''));
      }
    }

    // 部品の現在庫（取込のときに減らしていたものだけ）
    if (h.stockDeducted) {
      const adj = await excelManager.buildShipmentStockAdjustOps(h, delta, label);
      ops.push(...adj.ops);
      if (adj.noBom) notes.push('部品構成が未登録のため現在庫は直していません');
      else notes.push(`部品の現在庫も ${delta > 0 ? '減らしました' : '戻しました'}`);
    }

    ops.push(this._changeLogOp('出荷履歴', h, '出荷数', prev, value, notes.join('・')));
    await this.db.batch(ops);
    return `出荷数を ${prev}→${value} にしました` + (notes.length ? `（${notes.join('・')}）` : '');
  }

  async editShipmentNote(td) {
    if (td.querySelector('textarea')) return;   // 入力中
    const id = td.dataset.id;
    const s = await this.db.get('shipmentSchedules', id);
    if (!s) return;
    const before = s.note || '';

    const ta = document.createElement('textarea');
    ta.className = 'ship-note-input';
    ta.value = before;
    ta.rows = Math.max(1, before.split('\n').length);
    td.classList.add('ship-note-editing');
    td.style.fontSize = '';
    td.textContent = '';
    td.appendChild(ta);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);

    // 行数に合わせて高さを広げる
    const fit = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    fit();
    ta.addEventListener('input', fit);

    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const value = ta.value.replace(/\s+$/, '');
      td.classList.remove('ship-note-editing');
      td.textContent = this._noteOneLine(save ? value : before);
      this.fitShipmentCells(td.parentElement);
      if (!save || value === before) return;
      try {
        // 保存直前に最新の行を読み直し、備考だけを書き換える
        const latest = await this.db.get('shipmentSchedules', id);
        if (!latest) throw new Error('出荷予定が見つかりません');
        const prevNote = latest.note || '';
        latest.note = value;
        latest.updatedAt = Date.now();
        await this.db.batch([
          { op: 'put', store: 'shipmentSchedules', data: latest },
          this._changeLogOp('出荷予定', latest, '備考', prevNote, value)
        ]);
        if (this._schedulePrintList) {
          const row = this._schedulePrintList.find(x => x.id === id);
          if (row) row.note = value;
        }
      } catch (error) {
        console.error('備考の保存に失敗:', error);
        td.textContent = this._noteOneLine(before);
        this.fitShipmentCells(td.parentElement);
        this.showAlert('備考の保存に失敗しました', 'danger');
      }
    };

    ta.addEventListener('click', e => e.stopPropagation());
    ta.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;   // 日本語変換中の Enter は確定に使う
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      } else if (e.key === 'Enter' && (e.altKey || e.shiftKey)) {
        // 改行（Alt+Enter は既定で改行が入らないので自分で入れる）
        if (e.altKey) {
          e.preventDefault();
          const { selectionStart: a, selectionEnd: b } = ta;
          ta.value = ta.value.slice(0, a) + '\n' + ta.value.slice(b);
          ta.setSelectionRange(a + 1, a + 1);
          fit();
        }
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        finish(true);
      }
    });
    ta.addEventListener('blur', () => finish(true));
  }

  // ─────────────────────────────────────────────
  // 納品先（取引先）ごとのタブ
  //  - 取引先名は公開リポジトリに書かず、SharePoint の設定データ（appSettings: shipmentCustomers）に保存
  //  - id 'edi' は EDI 取込に対応した取引先。customerId の無い出荷予定（EDI・Excel台帳・以前の手入力）はここに入る
  //  - それ以外（FAX で受けて手入力する取引先）は 'c_…' の id で増やせる
  // ─────────────────────────────────────────────

  async _getShipmentCustomers() {
    const rec = await this.db.get('appSettings', 'shipmentCustomers');
    const list = Array.isArray(rec?.value) ? rec.value.map(c => ({ ...c })) : [];
    if (!list.some(c => c.id === 'edi')) list.unshift({ id: 'edi', name: '' });
    // EDI の取引先を先頭に
    return [list.find(c => c.id === 'edi'), ...list.filter(c => c.id !== 'edi')];
  }

  _customerLabel(c) {
    if (!c) return '（不明）';
    return c.name || (c.id === 'edi' ? 'EDI取引先' : '（名前未設定）');
  }

  /** 出荷予定の納品先 id（未設定は EDI の取引先） */
  _customerIdOf(s) {
    return s.customerId || 'edi';
  }

  /** 納品先の設定ダイアログ（名前の登録・追加・削除・並べ替え） */
  async showShipmentCustomerDialog() {
    const esc = (t) => this._escNote(t);
    const customers = await this._getShipmentCustomers();
    const schedules = await this.db.getAll('shipmentSchedules');
    const countOf = (id) => schedules.filter(s => this._customerIdOf(s) === id).length;

    document.getElementById('shipment-customer-dialog')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'shipment-customer-dialog';
    overlay.className = 'modal-overlay active';
    const rowHtml = (c) => `
      <div class="cust-row" data-id="${esc(c.id)}" style="display: flex; gap: 6px; align-items: center; margin-bottom: 6px;">
        <input type="text" class="form-input cust-name" value="${esc(c.name || '')}"
          placeholder="${c.id === 'edi' ? 'EDIで取り込む取引先の名前' : '取引先の名前'}" style="flex: 1;" />
        ${c.id === 'edi'
          ? '<span class="ship-date-badge" title="EDI取込・Excel受注台帳の出荷予定はこの取引先に入ります">EDI</span>'
          : `<button class="btn btn-sm btn-secondary cust-up" title="上へ">▲</button>
             <button class="btn btn-sm btn-danger cust-del" title="削除">✕</button>`}
      </div>`;
    overlay.innerHTML = `
      <div class="modal" style="max-width: 480px;">
        <div class="modal-header">
          <h2 class="modal-title">⚙ 納品先の設定</h2>
          <button class="modal-close" data-close>&times;</button>
        </div>
        <div class="form-hint" style="margin-bottom: var(--spacing-sm);">
          製品出荷予定のタブに出す取引先です。名前は社内の SharePoint に保存され、全員で共有されます。
        </div>
        <div id="cust-list">${customers.map(rowHtml).join('')}</div>
        <button class="btn btn-sm btn-secondary" id="cust-add" style="margin-bottom: var(--spacing-md);">➕ 取引先を追加（FAX・手入力）</button>
        <button class="btn btn-primary" id="cust-save" style="width: 100%;">保存</button>
      </div>`;
    document.body.appendChild(overlay);

    const listEl = overlay.querySelector('#cust-list');
    const close = () => overlay.remove();
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    overlay.querySelector('#cust-add').addEventListener('click', () => {
      listEl.insertAdjacentHTML('beforeend', rowHtml({ id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, name: '' }));
      listEl.lastElementChild.querySelector('.cust-name').focus();
    });
    listEl.addEventListener('click', (e) => {
      const row = e.target.closest('.cust-row');
      if (!row) return;
      if (e.target.closest('.cust-up')) {
        const prev = row.previousElementSibling;
        // EDI の取引先（先頭）より上には動かさない
        if (prev && prev.dataset.id !== 'edi') listEl.insertBefore(row, prev);
      } else if (e.target.closest('.cust-del')) {
        const n = countOf(row.dataset.id);
        if (n > 0) {
          this.showAlert(`この取引先には出荷予定が ${n}件あるため削除できません（先に出荷予定を削除するか、別の納品先に変更してください）`, 'error');
          return;
        }
        row.remove();
      }
    });

    overlay.querySelector('#cust-save').addEventListener('click', async () => {
      const rows = [...listEl.querySelectorAll('.cust-row')];
      const value = rows.map(r => ({ id: r.dataset.id, name: r.querySelector('.cust-name').value.trim() }));
      if (value.some(c => c.id !== 'edi' && !c.name)) {
        this.showAlert('追加した取引先の名前を入力してください', 'error');
        return;
      }
      const names = value.map(c => c.name).filter(Boolean);
      if (new Set(names).size !== names.length) {
        this.showAlert('同じ名前の取引先があります', 'error');
        return;
      }
      try {
        await this.db.put('appSettings', { key: 'shipmentCustomers', value });
        this.showAlert('納品先の設定を保存しました');
        close();
        await this.loadShipment();
      } catch (error) {
        console.error('納品先の設定の保存に失敗:', error);
        this.showAlert('納品先の設定の保存に失敗しました', 'danger');
      }
    });
  }

  /**
   * 納品先タブの HTML（出荷予定・出荷履歴で共通。選んだタブは両方で同じ）
   * @param {Function} countOf - 納品先id（'all' も）→ タブに出す件数
   */
  _shipmentCustomerTabsHtml(customers, cur, countOf) {
    const namesUnset = customers.every(c => !c.name);
    return `
      <div class="ship-customer-tabs">
        ${[...customers, { id: 'all' }].map(c => `
          <button class="ship-customer-tab ${cur === c.id ? 'active' : ''}" onclick="uiManager.switchShipmentCustomer('${c.id}')">
            ${c.id === 'all' ? 'すべて' : this._escNote(this._customerLabel(c))}
            ${c.id === 'edi' ? '<span class="ship-customer-edi">EDI</span>' : ''}
            <span class="ship-customer-count">${countOf(c.id)}</span>
          </button>`).join('')}
        <button class="btn btn-sm btn-secondary ship-customer-setting" onclick="uiManager.showShipmentCustomerDialog()"
          title="タブに出す取引先の名前を登録・追加">⚙ 納品先の設定</button>
      </div>
      ${namesUnset ? `<div class="form-hint" style="margin-bottom: var(--spacing-sm);">「⚙ 納品先の設定」で取引先の名前を登録し、FAXで受ける取引先を追加すると、タブで分けて表示できます。</div>` : ''}`;
  }

  /** 今の納品先タブ（無い取引先なら EDI の取引先に戻す） */
  _currentShipmentCustomer(customers) {
    if (!this._shipmentCustomer || (this._shipmentCustomer !== 'all' && !customers.some(c => c.id === this._shipmentCustomer))) {
      this._shipmentCustomer = 'edi';
    }
    return this._shipmentCustomer;
  }

  /**
   * 出荷履歴の納品先 id を決める関数を作る
   * 同じ発注番号の出荷予定の納品先に合わせる（出荷予定の納品先を変えれば、履歴も付いてくる）。
   * 出荷予定に無い発注番号は EDI の取引先
   */
  async _historyCustomerResolver(schedules) {
    const byOrder = new Map((schedules || await this.db.getAll('shipmentSchedules')).map(s => [s.id, this._customerIdOf(s)]));
    return (h) => byOrder.get(OrderManager.normalizeOrderNo(h.orderNo || '')) || h.customerId || 'edi';
  }

  /** 納品先タブを切り替える（出荷予定・出荷履歴のどちらでも） */
  async switchShipmentCustomer(id) {
    this._shipmentCustomer = id;
    if (this._shipmentSubTab === 'history') {
      await this.loadShipmentHistory(this._historyFilters || {});
      return;
    }
    const status = this._scheduleFilters?.status;
    await this.loadShipmentSchedule(status ? { status } : {});
  }

  // 製品出荷予定サブ画面
  async loadShipmentSchedule(filters = {}) {
    const container = document.getElementById('shipment-subtab-content');
    // 出荷履歴にある発注番号が出荷予定に残っていたら、ここで完了にする（同じ発注番号を両方に残さない）
    try {
      const { closed, reopened } = await orderManager.closeShippedSchedules();
      const msgs = [];
      if (closed > 0) msgs.push(`出荷履歴にある発注番号 ${closed}件を、出荷予定から外しました（完了）`);
      if (reopened > 0) msgs.push(`EDIに対応していない取引先の出荷予定 ${reopened}件を、残があるため出荷予定に戻しました`);
      if (msgs.length) this.showAlert(msgs.join('<br>'));
    } catch (error) {
      console.error('出荷履歴との照合に失敗:', error);
    }
    const allSchedules = await this.db.getAll('shipmentSchedules');

    // 納品先タブ（既定は EDI の取引先）
    const customers = await this._getShipmentCustomers();
    this._shipmentCustomers = customers;
    const cur = this._currentShipmentCustomer(customers);
    const inTab = (s) => cur === 'all' || this._customerIdOf(s) === cur;
    const customerName = (s) => this._customerLabel(customers.find(c => c.id === this._customerIdOf(s)));
    const activeCount = (id) => allSchedules.filter(s => isActiveShipment(s) && (id === 'all' || this._customerIdOf(s) === id)).length;
    const customerTabs = this._shipmentCustomerTabsHtml(customers, cur, activeCount);

    let shipments = allSchedules.filter(inTab);

    shipments.sort((a, b) => {
      const dateCompare = new Date(a.shipmentDate) - new Date(b.shipmentDate);
      if (dateCompare !== 0) return dateCompare;
      return a.productCode.localeCompare(b.productCode);
    });

    // 状態: 既定は「有効（残あり）」のみ。取消・完了は状態を選ぶと見られる
    this._scheduleFilters = filters;
    const statusFilter = filters.status || '有効';
    const needsCheckCount = shipments.filter(s => s.needsCheck).length;
    shipments = shipments.filter(s => statusFilter === 'すべて' ? true
      : statusFilter === '有効' ? isActiveShipment(s)
      : statusFilter === '要確認' ? !!s.needsCheck
      : (s.status || '有効') === statusFilter);
    shipments = this._filterShipments(shipments, filters);
    // 印刷用に「今見えている行」を覚えておく（絞り込み・状態をそのまま反映）
    this._schedulePrintList = shipments;

    const allShipments = allSchedules.filter(s => isActiveShipment(s) && inTab(s));
    const uniqueProductCodes = [...new Set(allShipments.map(s => s.productCode))].sort();
    const uniqueProductNames = [...new Set(allShipments.map(s => s.productName))].sort();
    const uniqueShipmentDates = [...new Set(allShipments.map(s => s.shipmentDate))].sort();

    container.innerHTML = `
      ${customerTabs}
      <div class="ship-toolbar">
        <div class="ship-toolbar-left">${this._shipmentDateButtons()}</div>
        <select id="filter-status" class="filter-dropdown" title="状態で絞り込み" style="width: auto;">
          ${['有効', '要確認', '完了', '取消', 'すべて'].map(v => `<option value="${v}" ${statusFilter === v ? 'selected' : ''}>${v === '有効' ? '有効（残あり）' : v}</option>`).join('')}
        </select>
        ${needsCheckCount > 0 && statusFilter !== '要確認' ? `<button class="btn btn-sm btn-danger" title="要確認の行だけを表示" onclick="uiManager.loadShipmentSchedule({ status: '要確認' })">⚠ 要確認 ${needsCheckCount}件</button>` : ''}
        ${cur === 'edi' ? `
        <input type="file" id="edi-import-input" accept=".csv" multiple style="display: none;" />
        <input type="file" id="ledger-import-input" accept=".xlsm,.xlsx" style="display: none;" />
        <button id="import-edi-btn" class="btn btn-sm btn-accent" title="EDIのCSV（複数選択可）">📥 EDI取込</button>
        <button id="import-ledger-btn" class="btn btn-sm btn-secondary" title="Excel受注台帳で、この取引先の出荷予定を置き換え">📗 Excel受注台帳から取込</button>` : ''}
        <button class="btn btn-sm btn-secondary" title="日付を選んで出荷予定を印刷" onclick="uiManager.showShipmentPrintDialog()">🖨 印刷</button>
        <button class="btn btn-sm btn-primary" onclick="uiManager.showAddShipmentModal()">➕ 出荷予定を追加</button>
      </div>
      ${this._shipmentFilterBar(filters, shipments, '残数')}
      <div class="table-container">
        <table class="data-table ship-schedule-table">
          <colgroup>
            <col style="width: 13%"><col style="width: 9%"><col><col style="width: 11%">
            <col style="width: 8%"><col style="width: 11%"><col style="width: 18%"><col style="width: 128px">
          </colgroup>
          <thead>
            <tr>
              <th>発注番号</th>
              <th>製品番号</th>
              <th>製品名</th>
              <th>残数</th>
              <th>希望納期</th>
              <th>${cur === 'all' ? '納品先・納入先' : '納入先'}</th>
              <th>備考</th>
              <th>操作</th>
            </tr>
            <tr>
              <th>
                <input type="text" id="filter-orderNo" class="filter-dropdown" placeholder="部分一致で絞込"
                  value="${(filters.orderNo || '').replace(/"/g, '&quot;')}" style="width: 100%;" />
              </th>
              <th>
                <select id="filter-productCode" class="filter-dropdown">
                  <option value="">すべて</option>
                  ${uniqueProductCodes.map(code => `
                    <option value="${code}" ${filters.productCode === code ? 'selected' : ''}>${code}</option>
                  `).join('')}
                </select>
              </th>
              <th>
                <input type="search" id="filter-productName" class="filter-dropdown" list="dl-productName"
                  placeholder="すべて（入力で絞込）" autocomplete="off"
                  value="${(filters.productName || '').replace(/"/g, '&quot;')}" style="width: 100%;" />
                <datalist id="dl-productName">
                  ${uniqueProductNames.map(name => `<option value="${name.replace(/"/g, '&quot;')}"></option>`).join('')}
                </datalist>
              </th>
              <th></th>
              <th>
                <select id="filter-shipmentDate" class="filter-dropdown">
                  <option value="">すべて</option>
                  ${uniqueShipmentDates.map(date => `
                    <option value="${date}" ${filters.shipmentDate === date ? 'selected' : ''}>${date}</option>
                  `).join('')}
                </select>
              </th>
              <th></th>
              <th></th>
              <th></th>
            </tr>
          </thead>
          ${this._renderShipmentDateGroups(shipments, 'schedule', s => `
                <td class="ship-edit-cell" data-id="${this._escNote(s.id)}" data-field="orderNo"
                    onclick="uiManager.editShipmentCell(this)" title="クリックして発注番号を入力">
                  ${s.orderNo || '-'}
                  ${s.needsCheck ? `<span class="needs-check" title="${String(s.needsCheck).replace(/"/g, '&quot;')}（クリックで確認済みにする）" onclick="event.stopPropagation(); uiManager.resolveNeedsCheck('${s.id}')">⚠ 要確認</span>` : ''}
                  ${s.status && s.status !== '有効' ? `<span class="ship-date-badge ship-date-past">${s.status}</span>` : ''}
                </td>
                <td>${s.productCode}</td>
                <td><a href="#" class="jump-inventory" data-product-code="${s.productCode}"
                       title="在庫管理タブでこの製品の部品を表示">${s.productName}</a></td>
                <td class="ship-edit-cell" data-id="${this._escNote(s.id)}" data-field="qty"
                    onclick="uiManager.editShipmentCell(this)"
                    title="クリックして残数を入力${s.orderQty !== undefined ? `（発注 ${s.orderQty} / 出荷済 ${s.shippedQty || 0}）` : ''}">
                  <b>${(Number(s.shipmentQuantity) || 0).toLocaleString('ja-JP')}</b>
                  ${s.orderQty !== undefined && (s.shippedQty || 0) > 0 ? `<span style="color: var(--text-muted); font-size: 0.85em;">（発注 ${s.orderQty}・済 ${s.shippedQty}）</span>` : ''}
                </td>
                <td class="ship-edit-cell" data-id="${this._escNote(s.id)}" data-field="date"
                    onclick="uiManager.editShipmentCell(this)" title="クリックして希望納期を入力">${s.shipmentDate || '-'}</td>
                <td>${cur === 'all' ? `<span class="ship-customer-badge">${this._escNote(customerName(s))}</span> ` : ''}${s.deliveryTo || (cur === 'all' ? '' : '-')}</td>
                <td class="ship-note-cell" data-id="${this._escNote(s.id)}" title="クリックして備考を入力"
                    onclick="uiManager.editShipmentNote(this)">${this._escNote(this._noteOneLine(s.note))}</td>
                <td class="ship-ops-cell">
                  <button class="btn btn-small btn-secondary" onclick="uiManager.showEditShipmentModal('${s.id}')">編集</button>
                  <button class="btn btn-small btn-danger" onclick="uiManager.deleteShipment('${s.id}')">削除</button>
                </td>`, filters,
            '<tr><td colspan="8" style="text-align: center; color: #888;">出荷予定はありません</td></tr>')}
        </table>
      </div>
    `;

    this.fitShipmentCells();
    if (!this._shipFitResize) {
      // 画面の幅が変わったら縮小し直す
      let timer;
      this._shipFitResize = () => { clearTimeout(timer); timer = setTimeout(() => this.fitShipmentCells(), 150); };
      window.addEventListener('resize', this._shipFitResize);
    }

    document.getElementById('filter-status')?.addEventListener('change', (e) => {
      this.loadShipmentSchedule({ ...filters, status: e.target.value === '有効' ? undefined : e.target.value });
    });
    document.getElementById('import-edi-btn')?.addEventListener('click', () => {
      document.getElementById('edi-import-input').click();
    });
    document.getElementById('edi-import-input')?.addEventListener('change', (e) => this.handleEDIImport(e));
    document.getElementById('import-ledger-btn')?.addEventListener('click', () => {
      document.getElementById('ledger-import-input').click();
    });
    document.getElementById('ledger-import-input')?.addEventListener('change', (e) => this.handleLedgerImport(e));

    document.getElementById('filter-orderNo')?.addEventListener('change', (e) => {
      this.loadShipmentSchedule({ ...filters, orderNo: e.target.value.trim() || undefined });
    });
    document.getElementById('filter-productCode')?.addEventListener('change', (e) => {
      this.loadShipmentSchedule({ ...filters, productCode: e.target.value || undefined });
    });
    // 製品名: 候補から選ぶ／入力してEnter／✕でクリア のどれでも絞り込み
    const onProductName_loadShipmentSchedule = (e) => {
      const v = e.target.value.trim() || undefined;
      if (v === filters.productName) return;
      this.loadShipmentSchedule({ ...filters, productName: v });
    };
    document.getElementById('filter-productName')?.addEventListener('change', onProductName_loadShipmentSchedule);
    document.getElementById('filter-productName')?.addEventListener('search', onProductName_loadShipmentSchedule);
    document.getElementById('filter-shipmentDate')?.addEventListener('change', (e) => {
      this.loadShipmentSchedule({ ...filters, shipmentDate: e.target.value || undefined });
    });
  }

  // ─────────────────────────────────────────────
  // 製品出荷予定の印刷
  // ─────────────────────────────────────────────

  /** yyyy-mm-dd → 曜日（日〜土） */
  _weekdayJa(d) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
    return m ? ['日', '月', '火', '水', '木', '金', '土'][new Date(+m[1], +m[2] - 1, +m[3]).getDay()] : '';
  }

  /** 今日（yyyy-mm-dd） */
  _todayStr() {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  }

  /**
   * 印刷する日付を選ぶダイアログ（期間指定 ＋ 日付ごとのチェック）
   * 対象は「今画面に見えている行」（状態・絞り込みをそのまま反映）
   */
  showShipmentPrintDialog() {
    const list = this._schedulePrintList || [];
    const dates = [...new Set(list.map(s => s.shipmentDate || '(日付なし)'))].sort();
    if (dates.length === 0) {
      this.showAlert('印刷できる出荷予定がありません', 'error');
      return;
    }
    const today = this._todayStr();
    const realDates = dates.filter(d => d !== '(日付なし)');
    // 初期選択: 今日（なければ今日以降で一番近い日）
    const initial = realDates.includes(today) ? today : (realDates.find(d => d >= today) || realDates[realDates.length - 1] || dates[0]);

    const countOf = (d) => list.filter(s => (s.shipmentDate || '(日付なし)') === d).length;
    const filtering = ['keyword', 'orderNo', 'productCode', 'productName', 'shipmentDate', 'status']
      .some(k => this._scheduleFilters?.[k]);

    document.getElementById('shipment-print-dialog')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'shipment-print-dialog';
    overlay.className = 'modal-overlay active';
    overlay.innerHTML = `
      <div class="modal" style="max-width: 460px;">
        <div class="modal-header">
          <h2 class="modal-title">🖨 出荷予定を印刷</h2>
          <button class="modal-close" data-close>&times;</button>
        </div>
        ${filtering ? `<div class="form-hint" style="margin-bottom: var(--spacing-sm);">※ 今の絞り込み条件で見えている行だけを印刷します</div>` : ''}
        <div class="form-group">
          <label class="form-label">期間で選ぶ</label>
          <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
            <input type="date" id="print-from" class="form-input" style="width: auto;" value="${initial !== '(日付なし)' ? initial : ''}" />
            〜
            <input type="date" id="print-to" class="form-input" style="width: auto;" value="${initial !== '(日付なし)' ? initial : ''}" />
            <button class="btn btn-sm btn-secondary" id="print-apply-range">この期間を選択</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" style="display: flex; justify-content: space-between; align-items: center;">
            <span>印刷する日付</span>
            <span>
              <button class="btn btn-sm btn-secondary" id="print-check-all">すべて選択</button>
              <button class="btn btn-sm btn-secondary" id="print-check-none">すべて解除</button>
            </span>
          </label>
          <div id="print-date-list" style="max-height: 300px; overflow-y: auto; border: 1px solid var(--border); border-radius: 6px; padding: 6px 10px;">
            ${dates.map(d => `
              <label style="display: flex; gap: 8px; align-items: center; padding: 3px 0; cursor: pointer;">
                <input type="checkbox" value="${d}" ${d === initial ? 'checked' : ''} />
                <span><b>${d}</b>${this._weekdayJa(d) ? `（${this._weekdayJa(d)}）` : ''}
                  ${d === today ? '<span class="ship-date-badge ship-date-today">今日</span>' : ''}
                  <span style="color: var(--text-muted); font-size: 0.85rem;">${countOf(d)}件</span></span>
              </label>`).join('')}
          </div>
          <div class="form-hint">日付ごとに改ページして印刷します（A4縦）</div>
        </div>
        <button class="btn btn-primary" id="print-run" style="width: 100%;">🖨 印刷プレビューを開く</button>
      </div>`;
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    overlay.querySelector('[data-close]').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    const boxes = () => [...overlay.querySelectorAll('#print-date-list input[type=checkbox]')];

    overlay.querySelector('#print-apply-range').addEventListener('click', () => {
      let from = overlay.querySelector('#print-from').value;
      let to = overlay.querySelector('#print-to').value;
      if (!from && !to) return;
      if (!from) from = to;
      if (!to) to = from;
      if (from > to) [from, to] = [to, from];
      boxes().forEach(b => { b.checked = b.value !== '(日付なし)' && b.value >= from && b.value <= to; });
    });
    overlay.querySelector('#print-check-all').addEventListener('click', () => boxes().forEach(b => { b.checked = true; }));
    overlay.querySelector('#print-check-none').addEventListener('click', () => boxes().forEach(b => { b.checked = false; }));
    overlay.querySelector('#print-run').addEventListener('click', () => {
      const selected = boxes().filter(b => b.checked).map(b => b.value);
      if (selected.length === 0) {
        this.showAlert('印刷する日付を選んでください', 'error');
        return;
      }
      if (this.printShipmentSchedule(selected)) close();
    });
  }

  /**
   * 指定した日付の出荷予定（今見えている行すべて）を、印刷用ウィンドウに出す
   * @param {string[]} dates - yyyy-mm-dd の配列（'(日付なし)' も可）
   * @returns {boolean} ウィンドウを開けたか
   */
  printShipmentSchedule(dates) {
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const list = this._schedulePrintList || [];
    const sorted = [...new Set(dates)].sort();
    const groups = sorted
      .map(d => ({ d, items: list.filter(s => (s.shipmentDate || '(日付なし)') === d) }))
      .filter(g => g.items.length > 0);
    if (groups.length === 0) {
      this.showAlert('選んだ日付に印刷できる出荷予定がありません', 'error');
      return false;
    }

    // 絞り込み条件（印刷物にも書いておく）
    const f = this._scheduleFilters || {};
    const cond = [];
    const cur = this._shipmentCustomer || 'edi';
    cond.push(`納品先: ${cur === 'all' ? 'すべて' : this._customerLabel((this._shipmentCustomers || []).find(c => c.id === cur))}`);
    cond.push(`状態: ${f.status || '有効（残あり）'}`);
    if (f.keyword) cond.push(`キーワード「${f.keyword}」`);
    if (f.orderNo) cond.push(`発注番号「${f.orderNo}」`);
    if (f.productCode) cond.push(`製品番号 ${f.productCode}`);
    if (f.productName) cond.push(`製品名「${f.productName}」`);

    const now = new Date();
    const printedAt = `${this._todayStr()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const num = (v) => (Number(v) || 0).toLocaleString('ja-JP');

    const sections = groups.map(({ d, items }) => {
      const total = items.reduce((sum, s) => sum + (Number(s.shipmentQuantity) || 0), 0);
      const wd = this._weekdayJa(d);
      return `
<section class="day">
  <div class="day-head">
    <h1>製品出荷予定　${esc(d)}${wd ? `（${wd}）` : ''}</h1>
    <div class="day-meta">${items.length}件 ・ 出荷数 合計 ${num(total)}</div>
  </div>
  <div class="cond">${esc(cond.join(' ／ '))}　　印刷日時: ${printedAt}</div>
  <table>
    <colgroup><col style="width:14%"><col style="width:11%"><col><col style="width:8%"><col style="width:11%"><col style="width:14%"><col style="width:20%"></colgroup>
    <thead><tr><th>発注番号</th><th>製品番号</th><th>製品名</th><th>残数</th><th>希望納期</th><th>納入先</th><th>備考</th></tr></thead>
    <tbody>
      ${items.map(s => `
      <tr>
        <td>${esc(s.orderNo || '-')}${s.needsCheck ? ' <span class="tag">⚠要確認</span>' : ''}${s.status && s.status !== '有効' ? ` <span class="tag">${esc(s.status)}</span>` : ''}</td>
        <td>${esc(s.productCode)}</td>
        <td>${esc(s.productName)}</td>
        <td class="num"><b>${num(s.shipmentQuantity)}</b>${s.orderQty !== undefined && (s.shippedQty || 0) > 0 ? `<div class="sub">発注 ${num(s.orderQty)}・済 ${num(s.shippedQty)}</div>` : ''}</td>
        <td>${esc(s.shipmentDate || '-')}</td>
        <td>${esc(s.deliveryTo || '-')}</td>
        <td class="note">${esc(s.note || '')}</td>
      </tr>`).join('')}
    </tbody>
  </table>
</section>`;
    }).join('');

    const title = groups.length === 1 ? `製品出荷予定 ${groups[0].d}` : `製品出荷予定 ${groups[0].d}〜${groups[groups.length - 1].d}`;
    const w = window.open('', '_blank');
    if (!w) {
      this.showAlert('印刷用ウィンドウを開けませんでした（ポップアップがブロックされていないか確認してください）', 'error');
      return false;
    }
    w.document.write(`<!DOCTYPE html>
<html lang="ja"><head><meta charset="UTF-8"><title>${esc(title)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm 10mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Meiryo', 'Yu Gothic', sans-serif; color: #000; margin: 0; padding: 16px; font-size: 12px; }
  .toolbar { position: sticky; top: 0; background: #f3f4f6; border: 1px solid #ccc; padding: 8px 12px; margin-bottom: 16px; display: flex; gap: 12px; align-items: center; }
  .toolbar button { padding: 6px 18px; font-size: 14px; cursor: pointer; }
  .day + .day { page-break-before: always; break-before: page; margin-top: 32px; }
  .day-head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #000; padding-bottom: 4px; }
  h1 { font-size: 18px; margin: 0; }
  .day-meta { font-size: 13px; font-weight: bold; }
  .cond { font-size: 10px; color: #444; margin: 4px 0 8px; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  thead { display: table-header-group; }   /* 改ページしても見出し行をくり返す */
  tr { page-break-inside: avoid; break-inside: avoid; }
  th, td { border: 1px solid #000; padding: 4px 6px; vertical-align: top; word-break: break-all; }
  th { background: #e5e7eb; font-weight: bold; text-align: center; }
  td.num { text-align: right; }
  td.note { white-space: pre-wrap; word-break: break-word; }
  .sub { font-size: 9px; color: #444; }
  .tag { font-size: 9px; border: 1px solid #000; border-radius: 3px; padding: 0 3px; white-space: nowrap; }
  @media print {
    body { padding: 0; }
    .toolbar { display: none; }
    .day + .day { margin-top: 0; }
    th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style></head><body>
<div class="toolbar">
  <button onclick="window.print()">🖨️ 印刷</button>
  <span>${groups.length}日分（日付ごとに改ページ）</span>
</div>
${sections}
</body></html>`);
    w.document.close();
    return true;
  }

  // 製品出荷履歴サブ画面
  async loadShipmentHistory(filters = {}) {
    const container = document.getElementById('shipment-subtab-content');
    this._historyFilters = filters;
    const allRecords = await this.db.getAll('shipmentHistory');

    // 納品先タブ（出荷予定と同じタブ。どの納品先かは同じ発注番号の出荷予定に合わせる）
    const customers = await this._getShipmentCustomers();
    this._shipmentCustomers = customers;
    const cur = this._currentShipmentCustomer(customers);
    const customerOfHistory = await this._historyCustomerResolver();
    const inTab = (h) => cur === 'all' || customerOfHistory(h) === cur;
    const customerName = (h) => this._customerLabel(customers.find(c => c.id === customerOfHistory(h)));
    const countOf = (id) => allRecords.filter(h => id === 'all' || customerOfHistory(h) === id).length;
    const customerTabs = this._shipmentCustomerTabsHtml(customers, cur, countOf);

    let records = allRecords.filter(inTab);

    records.sort((a, b) => {
      const dateCompare = new Date(b.shipmentDate) - new Date(a.shipmentDate);
      if (dateCompare !== 0) return dateCompare;
      return a.productCode.localeCompare(b.productCode);
    });

    records = this._filterShipments(records, filters);

    const tabRecords = allRecords.filter(inTab);
    const uniqueProductCodes = [...new Set(tabRecords.map(r => r.productCode))].sort();
    const uniqueProductNames = [...new Set(tabRecords.map(r => r.productName))].sort();
    const uniqueShipmentDates = [...new Set(tabRecords.map(r => r.shipmentDate))].sort().reverse();

    container.innerHTML = `
      ${customerTabs}
      ${cur !== 'edi' && cur !== 'all' ? `<div class="form-hint" style="margin-bottom: var(--spacing-sm);">この取引先は、出荷履歴の出荷数だけ出荷予定の残数を減らします（残が0になるまで出荷予定に残ります）。</div>` : ''}
      <div class="ship-toolbar">
        <input type="file" id="history-csv-import-input" accept=".csv" style="display: none;" />
        <div class="ship-toolbar-left">${this._shipmentDateButtons()}</div>
        <button id="import-history-btn" class="btn btn-sm btn-secondary">📥 CSV履歴インポート</button>
      </div>
      ${this._shipmentFilterBar(filters, records, '出荷数')}
      <div class="table-container">
        <table class="data-table">
          <thead>
            <tr>
              <th>発注番号</th>
              <th>製品番号</th>
              <th>製品名</th>
              <th>出荷数</th>
              <th>出荷日</th>
              <th>インポート日時</th>
            </tr>
            <tr>
              <th>
                <input type="text" id="filter-hist-orderNo" class="filter-dropdown" placeholder="部分一致で絞込"
                  value="${(filters.orderNo || '').replace(/"/g, '&quot;')}" style="width: 100%;" />
              </th>
              <th>
                <select id="filter-hist-productCode" class="filter-dropdown">
                  <option value="">すべて</option>
                  ${uniqueProductCodes.map(code => `
                    <option value="${code}" ${filters.productCode === code ? 'selected' : ''}>${code}</option>
                  `).join('')}
                </select>
              </th>
              <th>
                <input type="search" id="filter-hist-productName" class="filter-dropdown" list="dl-hist-productName"
                  placeholder="すべて（入力で絞込）" autocomplete="off"
                  value="${(filters.productName || '').replace(/"/g, '&quot;')}" style="width: 100%;" />
                <datalist id="dl-hist-productName">
                  ${uniqueProductNames.map(name => `<option value="${name.replace(/"/g, '&quot;')}"></option>`).join('')}
                </datalist>
              </th>
              <th></th>
              <th>
                <select id="filter-hist-shipmentDate" class="filter-dropdown">
                  <option value="">すべて</option>
                  ${uniqueShipmentDates.map(date => `
                    <option value="${date}" ${filters.shipmentDate === date ? 'selected' : ''}>${date}</option>
                  `).join('')}
                </select>
              </th>
              <th></th>
            </tr>
          </thead>
          ${this._renderShipmentDateGroups(records, 'history', r => `
                <td class="ship-edit-cell" data-id="${this._escNote(r.id)}" data-field="horderNo"
                    onclick="uiManager.editShipmentCell(this)" title="クリックして発注番号を入力">${cur === 'all' ? `<span class="ship-customer-badge">${this._escNote(customerName(r))}</span> ` : ''}${r.orderNo || '-'}</td>
                <td>${r.productCode}</td>
                <td>${r.productName}</td>
                <td class="ship-edit-cell" data-id="${this._escNote(r.id)}" data-field="hqty"
                    onclick="uiManager.editShipmentCell(this)" title="クリックして出荷数を入力">${r.shipmentQuantity.toLocaleString('ja-JP')}</td>
                <td class="ship-edit-cell" data-id="${this._escNote(r.id)}" data-field="hdate"
                    onclick="uiManager.editShipmentCell(this)" title="クリックして出荷日を入力">${r.shipmentDate}</td>
                <td style="color: var(--text-muted); font-size: 0.85rem;">${ModelUtils.formatDateTime(r.importedAt)}</td>`, filters,
            '<tr><td colspan="6" style="text-align: center; color: #888;">出荷履歴はありません。CSVをインポートしてください。</td></tr>')}
        </table>
      </div>
    `;

    document.getElementById('import-history-btn')?.addEventListener('click', () => {
      document.getElementById('history-csv-import-input').click();
    });
    document.getElementById('history-csv-import-input')?.addEventListener('change', async (e) => {
      await this.handleShipmentHistoryCSVImport(e);
    });


    document.getElementById('filter-hist-orderNo')?.addEventListener('change', (e) => {
      this.loadShipmentHistory({ ...filters, orderNo: e.target.value.trim() || undefined });
    });
    document.getElementById('filter-hist-productCode')?.addEventListener('change', (e) => {
      this.loadShipmentHistory({ ...filters, productCode: e.target.value || undefined });
    });
    // 製品名: 候補から選ぶ／入力してEnter／✕でクリア のどれでも絞り込み
    const onProductName_loadShipmentHistory = (e) => {
      const v = e.target.value.trim() || undefined;
      if (v === filters.productName) return;
      this.loadShipmentHistory({ ...filters, productName: v });
    };
    document.getElementById('filter-hist-productName')?.addEventListener('change', onProductName_loadShipmentHistory);
    document.getElementById('filter-hist-productName')?.addEventListener('search', onProductName_loadShipmentHistory);
    document.getElementById('filter-hist-shipmentDate')?.addEventListener('change', (e) => {
      this.loadShipmentHistory({ ...filters, shipmentDate: e.target.value || undefined });
    });
  }

  // 出荷予定追加モーダルを表示（納品先は今開いているタブ）
  async showAddShipmentModal() {
    this.currentShipmentId = null;
    document.getElementById('shipment-modal-title').textContent = '出荷予定を追加';
    document.getElementById('shipment-order-no').value = '';
    document.getElementById('shipment-product-code').value = '';
    document.getElementById('shipment-product-name').value = '';
    document.getElementById('shipment-quantity').value = '';
    document.getElementById('shipment-date').value = '';
    const cur = this._shipmentCustomer && this._shipmentCustomer !== 'all' ? this._shipmentCustomer : 'edi';
    await this._fillShipmentCustomerSelect(cur);
    document.getElementById('shipment-modal').classList.add('active');

    // 製品マスタ連携のイベントリスナーを設定
    await this.setupShipmentProductAutocomplete();
    // FAXの手入力では製品名から入れることが多いので、そこにカーソルを置く
    if (cur !== 'edi') document.getElementById('shipment-product-name')?.focus();
  }

  /** 出荷予定モーダルの「納品先」の選択肢を作る */
  async _fillShipmentCustomerSelect(selectedId) {
    const customers = await this._getShipmentCustomers();
    const sel = document.getElementById('shipment-customer');
    if (!sel) return;
    sel.innerHTML = customers.map(c =>
      `<option value="${this._escNote(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${this._escNote(this._customerLabel(c))}${c.id === 'edi' ? '（EDI）' : ''}</option>`
    ).join('');
  }

  /**
   * 製品マスタ連携のオートコンプリート設定（cloneNodeでリスナー重複を防ぐ）
   *  - 製品番号を入れると製品名を自動で入れる
   *  - 製品名は「あいまい検索」で候補を出す（一部だけ・ひらがな・記号なし・多少の打ち間違いでも可）
   *    選んだ納品先に過去出した製品ほど上に並べる
   *  - ↑↓ で選び、Enter で決定、Esc で閉じる
   */
  async setupShipmentProductAutocomplete() {
    const suggestionsDiv = document.getElementById('shipment-product-suggestions');
    suggestionsDiv.style.display = 'none';

    // 既存リスナーを完全に除去するため入力欄をcloneで置き換える
    const oldCodeInput = document.getElementById('shipment-product-code');
    const newCodeInput = oldCodeInput.cloneNode(true);
    oldCodeInput.parentNode.replaceChild(newCodeInput, oldCodeInput);

    const oldNameInput = document.getElementById('shipment-product-name');
    const newNameInput = oldNameInput.cloneNode(true);
    oldNameInput.parentNode.replaceChild(newNameInput, oldNameInput);

    const productCodeInput = document.getElementById('shipment-product-code');
    const productNameInput = document.getElementById('shipment-product-name');
    const customerSelect = document.getElementById('shipment-customer');

    // 製品マスタと、納品先ごとの出荷回数（よく出す製品を上に）
    const [products, schedules, history] = await Promise.all([
      this.db.getAll('products'),
      this.db.getAll('shipmentSchedules'),
      this.db.getAll('shipmentHistory')
    ]);
    const usedBy = new Map();   // 納品先id → Map(製品番号 → 回数)
    const countUse = (cid, code) => {
      if (!code) return;
      if (!usedBy.has(cid)) usedBy.set(cid, new Map());
      const m = usedBy.get(cid);
      m.set(code, (m.get(code) || 0) + 1);
    };
    schedules.forEach(s => countUse(this._customerIdOf(s), s.productCode));
    // 出荷履歴には納品先が無いので、全体の回数として少しだけ加点する
    history.forEach(h => countUse('*', h.productCode));

    const esc = (t) => this._escNote(t);
    const fillFromCode = () => {
      const code = productCodeInput.value.trim();
      if (!code) return;
      const product = products.find(p => p.productCode === code);
      if (product) productNameInput.value = product.productName;
    };
    // 製品番号入力時: 製品名を自動設定
    productCodeInput.addEventListener('blur', fillFromCode);
    productCodeInput.addEventListener('change', fillFromCode);

    let matches = [];
    let selected = -1;

    const close = () => { suggestionsDiv.style.display = 'none'; selected = -1; };
    const choose = (i) => {
      const p = matches[i];
      if (!p) return;
      productCodeInput.value = p.productCode;
      productNameInput.value = p.productName;
      close();
      document.getElementById('shipment-quantity')?.focus();
    };
    const highlight = () => {
      suggestionsDiv.querySelectorAll('.autocomplete-item').forEach((el, i) => {
        el.classList.toggle('selected', i === selected);
        if (i === selected) el.scrollIntoView({ block: 'nearest' });
      });
    };

    const show = () => {
      const query = productNameInput.value.trim();
      if (!query) { close(); return; }
      const cid = customerSelect?.value || 'edi';
      const mine = usedBy.get(cid) || new Map();
      const all = usedBy.get('*') || new Map();
      matches = FuzzyMatch.search(query, products, p => [p.productName, p.productCode], {
        limit: 10,
        bonus: p => Math.min(60, (mine.get(p.productCode) || 0) * 15) + Math.min(20, (all.get(p.productCode) || 0) * 2)
      }).map(r => r.item);

      if (matches.length === 0) {
        suggestionsDiv.innerHTML = '<div class="autocomplete-item" style="color: var(--text-muted); cursor: default;">製品マスタに見つかりません</div>';
        suggestionsDiv.style.display = 'block';
        matches = [];
        selected = -1;
        return;
      }
      selected = 0;
      suggestionsDiv.innerHTML = matches.map((p, i) => `
        <div class="autocomplete-item" data-i="${i}">
          <div>${esc(p.productName)}</div>
          <div class="autocomplete-item-code">${esc(p.productCode)}${(mine.get(p.productCode) || 0) > 0 ? '　・この納品先で使用あり' : ''}</div>
        </div>
      `).join('');
      suggestionsDiv.style.display = 'block';
      highlight();
    };

    // 製品名入力時: あいまい検索で候補を表示
    productNameInput.addEventListener('input', show);
    productNameInput.addEventListener('focus', () => { if (productNameInput.value.trim()) show(); });
    productNameInput.addEventListener('keydown', (e) => {
      if (suggestionsDiv.style.display === 'none' || matches.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selected = (selected + 1) % matches.length;
        highlight();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        selected = (selected - 1 + matches.length) % matches.length;
        highlight();
      } else if (e.key === 'Enter' && !e.isComposing) {
        // 日本語変換の確定 Enter では選ばない
        e.preventDefault();
        choose(selected < 0 ? 0 : selected);
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    });
    // mousedown で選ぶ（blur より先に動くので、閉じる前に確実に選べる）
    suggestionsDiv.onmousedown = (e) => {
      const item = e.target.closest('.autocomplete-item[data-i]');
      if (!item) return;
      e.preventDefault();
      choose(Number(item.dataset.i));
    };

    // フォーカスが外れたらドロップダウンを閉じる
    productNameInput.addEventListener('blur', () => setTimeout(close, 150));
  }

  // 出荷予定編集モーダルを表示
  async showEditShipmentModal(shipmentId) {
    this.currentShipmentId = shipmentId;
    const shipment = await this.db.get('shipmentSchedules', shipmentId);

    if (shipment) {
      document.getElementById('shipment-modal-title').textContent = '出荷予定を編集';
      document.getElementById('shipment-order-no').value = shipment.orderNo || '';
      document.getElementById('shipment-product-code').value = shipment.productCode;
      document.getElementById('shipment-product-name').value = shipment.productName;
      document.getElementById('shipment-quantity').value = shipment.shipmentQuantity;
      document.getElementById('shipment-date').value = shipment.shipmentDate;
      await this._fillShipmentCustomerSelect(this._customerIdOf(shipment));
      document.getElementById('shipment-modal').classList.add('active');

      // 製品マスタ連携のイベントリスナーを設定
      await this.setupShipmentProductAutocomplete();
    }
  }

  // 出荷予定を保存
  async saveShipment() {
    const productCode = document.getElementById('shipment-product-code').value;
    const productName = document.getElementById('shipment-product-name').value;
    const quantity = document.getElementById('shipment-quantity').value;
    const shipmentDate = document.getElementById('shipment-date').value;
    const orderNo = OrderManager.normalizeOrderNo(document.getElementById('shipment-order-no').value);
    const customerId = document.getElementById('shipment-customer')?.value || 'edi';

    const shipment = new ShipmentSchedule(
      productCode,
      productName,
      quantity,
      shipmentDate,
      this.currentShipmentId,
      orderNo
    );

    const errors = shipment.validate();
    if (errors.length > 0) {
      this.showAlert(errors.join('<br>'), 'danger');
      return;
    }

    // 保存するデータ（既存の行は、発注数量・出荷済数・更新回数などを引き継ぐ）
    let data = shipment.toObject();
    const existing = this.currentShipmentId ? await this.db.get('shipmentSchedules', this.currentShipmentId) : null;
    if (existing) {
      data = {
        ...existing,
        orderNo: data.orderNo,
        productCode: data.productCode,
        productName: data.productName,
        shipmentDate: data.shipmentDate,
        customerId,
        status: existing.status || '有効',
        updatedAt: Date.now()
      };
      // 画面の数は「残数」。発注数量 = 出荷済数 + 残数 として持つ
      data.orderQty = (Number(existing.shippedQty) || 0) + Number(quantity);
      data.shippedQty = Number(existing.shippedQty) || 0;
      OrderManager.recalc(data);
    } else {
      // 手入力の追加: 発注番号があればそれをキーにする（EDIとつながる）
      if (orderNo) {
        if (await this.db.get('shipmentSchedules', orderNo)) {
          this.showAlert(`発注番号 ${orderNo} はすでに登録されています`, 'danger');
          return;
        }
        // EDI の取引先は、出荷履歴にある発注番号を出荷予定に置かない（EDI に対応していない取引先は、出荷数を差し引いて追加する）
        if (customerId === 'edi') {
          const shipped = OrderManager.shippedOrderNos(await this.db.getAll('shipmentHistory'));
          if (shipped.has(orderNo)) {
            this.showAlert(`発注番号 ${orderNo} は製品出荷履歴にあるため、出荷予定には追加できません`, 'danger');
            return;
          }
        }
        data.id = orderNo;
      }
      data.customerId = customerId;
      data.orderQty = Number(quantity);
      data.shippedQty = 0;
      data.status = '有効';
      data.needsCheck = '';
      data.source = '手入力';
      OrderManager.recalc(data);
    }

    // 新規で発注番号があれば、先に取り込まれていた出荷履歴の分を差し引く
    let extraOps = [];
    let appliedHistory = 0;
    if (!existing && data.id) {
      ({ ops: extraOps, applied: appliedHistory } = await orderManager.applyPendingHistoryTo(data));
    }

    // 変更履歴（追加、または変えた項目ごと）
    const logOps = [];
    if (!existing) {
      logOps.push(this._changeLogOp('出荷予定', data, '追加', '',
        `${data.productName} 残${data.shipmentQuantity} 希望納期 ${data.shipmentDate}`,
        appliedHistory > 0 ? `出荷履歴にある出荷 ${appliedHistory}件を差し引き` : ''));
    } else {
      const customers = await this._getShipmentCustomers();
      const cname = (id) => this._customerLabel(customers.find(c => c.id === (id || 'edi')));
      const fields = [
        ['発注番号', existing.orderNo || '', data.orderNo || ''],
        ['製品番号', existing.productCode, data.productCode],
        ['製品名', existing.productName, data.productName],
        ['残数', Number(existing.shipmentQuantity) || 0, Number(data.shipmentQuantity) || 0],
        ['希望納期', existing.shipmentDate || '', data.shipmentDate || ''],
        ['納品先', cname(existing.customerId), cname(data.customerId)]
      ];
      for (const [label, b, a] of fields) {
        if (String(b) !== String(a)) logOps.push(this._changeLogOp('出荷予定', data, label, b, a));
      }
    }

    try {
      await this.db.batch([{ op: 'put', store: 'shipmentSchedules', data }, ...extraOps, ...logOps]);
      this.showAlert(this.currentShipmentId ? '出荷予定を更新しました'
        : appliedHistory > 0 ? `出荷予定を追加しました（出荷履歴にある出荷 ${appliedHistory}件を差し引き、残 ${data.shipmentQuantity}）`
        : '出荷予定を追加しました');
      this.closeAllModals();
      // 保存した納品先のタブを開く（「すべて」タブはそのまま）
      if (this._shipmentCustomer !== 'all') this._shipmentCustomer = customerId;
      await this.loadShipment();
    } catch (error) {
      console.error('出荷予定の保存に失敗:', error);
      this.showAlert('出荷予定の保存に失敗しました', 'danger');
    }
  }

  // 出荷予定を削除
  async deleteShipment(shipmentId) {
    if (!confirm('この出荷予定を削除しますか？')) {
      return;
    }

    try {
      const old = await this.db.get('shipmentSchedules', shipmentId);
      await this.db.batch([
        { op: 'delete', store: 'shipmentSchedules', key: shipmentId },
        ...(old ? [this._changeLogOp('出荷予定', old, '削除',
          `${old.productName} 残${old.shipmentQuantity} 希望納期 ${old.shipmentDate || '-'}${old.status && old.status !== '有効' ? `（${old.status}）` : ''}`, '')] : [])
      ]);
      this.showAlert('出荷予定を削除しました');
      await this.loadShipment();
    } catch (error) {
      console.error('出荷予定の削除に失敗:', error);
      this.showAlert('出荷予定の削除に失敗しました', 'danger');
    }
  }

  /**
   * CSVファイルインポート処理
   * @param {Event} event - ファイル選択イベント
   */
  // -------------------------
  // 取り込みエラーの記録と表示
  // -------------------------

  /**
   * 取り込み結果のエラーを記録し、画面右下にお知らせを出す
   * @param {string} title - 取り込みの種類（例: 出荷予定CSV）
   * @param {string} fileName - ファイル名
   * @param {object} result - 取り込み結果（errors, message）
   */
  _recordImportErrors(title, fileName, result) {
    const errors = (result && result.errors) || [];
    this._lastImport = {
      title,
      fileName,
      at: new Date(),
      summary: (result && result.message ? String(result.message) : '').replace(/<[^>]*>/g, ' ').replace(/\n/g, ' '),
      errors
    };
    this._renderImportNotice();
  }

  /** 画面右下の「エラー詳細を見る」お知らせ */
  _renderImportNotice() {
    document.getElementById('import-error-notice')?.remove();
    const info = this._lastImport;
    if (!info || info.errors.length === 0) return;

    const box = document.createElement('div');
    box.id = 'import-error-notice';
    box.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:9998;background:var(--bg-card);' +
      'border:2px solid var(--warning);border-radius:10px;padding:12px 16px;box-shadow:var(--shadow-lg);' +
      'display:flex;align-items:center;gap:12px;color:var(--text-primary);max-width:520px;';
    box.innerHTML = `
      <span>⚠ 直前の取り込み（${info.title}）で <b>${info.errors.length.toLocaleString('ja-JP')}件</b> のエラー・スキップがありました</span>
      <button class="btn btn-sm btn-accent" id="import-error-open" style="white-space: nowrap;">エラー詳細を見る</button>
      <button class="btn btn-sm btn-secondary" id="import-error-dismiss" title="閉じる">✕</button>`;
    document.body.appendChild(box);
    box.querySelector('#import-error-open').addEventListener('click', () => this.showImportErrors());
    box.querySelector('#import-error-dismiss').addEventListener('click', () => box.remove());
  }

  /** 取り込みエラーの全件を表示するウィンドウ */
  showImportErrors() {
    const info = this._lastImport;
    if (!info) return;

    let modal = document.getElementById('import-error-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'import-error-modal';
      modal.className = 'modal-overlay';
      modal.addEventListener('click', (e) => { if (e.target === modal) this.closeAllModals(); });
      document.body.appendChild(modal);
    }

    // 「行 12: 内容」を 行番号 と 内容 に分ける
    const rows = info.errors.map(e => {
      const m = String(e).match(/^行\s*(\d+)\s*[:：]\s*(.*)$/);
      return m ? { line: m[1], text: m[2] } : { line: '-', text: String(e) };
    });
    const esc = (t) => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const at = info.at.toLocaleString('ja-JP');

    modal.innerHTML = `
      <div class="modal" style="max-width: 900px;">
        <div class="modal-header">
          <h2 class="modal-title">⚠ 取り込みエラー詳細（${esc(info.title)}）</h2>
          <button class="modal-close" id="import-error-close">&times;</button>
        </div>
        <div style="color: var(--text-secondary); margin-bottom: var(--spacing-sm); line-height: 1.7;">
          ファイル: <b>${esc(info.fileName || '-')}</b>　/　取り込み日時: ${esc(at)}<br>
          ${esc(info.summary)}
        </div>
        <div style="display: flex; gap: var(--spacing-sm); margin-bottom: var(--spacing-sm); align-items: center;">
          <input type="search" id="import-error-filter" class="form-input" placeholder="内容で絞り込み（例: 見つかりません）" style="flex: 1;" />
          <span id="import-error-count" style="color: var(--text-muted); white-space: nowrap;"></span>
          <button class="btn btn-sm btn-secondary" id="import-error-copy" style="white-space: nowrap;">📋 コピー</button>
        </div>
        <div class="table-container" style="max-height: 55vh; overflow-y: auto;">
          <table class="data-table">
            <thead><tr><th style="width: 100px; white-space: nowrap;">CSVの行</th><th>内容</th></tr></thead>
            <tbody id="import-error-tbody"></tbody>
          </table>
        </div>
      </div>`;

    const tbody = modal.querySelector('#import-error-tbody');
    const count = modal.querySelector('#import-error-count');
    let shown = rows;
    const render = (q) => {
      shown = q ? rows.filter(r => FuzzyMatch.has(r.text, q) || r.line === q) : rows;
      tbody.innerHTML = shown.map(r => `<tr><td>${esc(r.line)}</td><td>${esc(r.text)}</td></tr>`).join('') ||
        '<tr><td colspan="2" style="text-align:center;color:var(--text-muted);">該当なし</td></tr>';
      count.textContent = `${shown.length.toLocaleString('ja-JP')} / ${rows.length.toLocaleString('ja-JP')}件`;
    };
    render('');

    modal.querySelector('#import-error-filter').addEventListener('input', (e) => render(e.target.value.trim()));
    modal.querySelector('#import-error-close').addEventListener('click', () => this.closeAllModals());
    modal.querySelector('#import-error-copy').addEventListener('click', async () => {
      const text = ['CSVの行\t内容', ...shown.map(r => `${r.line}\t${r.text}`)].join('\n');
      try {
        await navigator.clipboard.writeText(text);
        this.showAlert(`${shown.length}件をコピーしました（Excelに貼り付けできます）`, 'success');
      } catch (e) {
        this.showAlert('コピーできませんでした。表を選択してコピーしてください。', 'warning');
      }
    });

    modal.classList.add('active');
  }

  /** 取り込み完了メッセージ（エラーは最初の3件だけ表示し、全件は詳細ボタンへ） */
  _importMessage(baseMessage, errors) {
    let message = baseMessage;
    if (errors && errors.length > 0) {
      message += '<br><br>エラー（最初の3件）:<br>' + errors.slice(0, 3).join('<br>');
      message += `<br><br>全 ${errors.length}件は画面右下の「エラー詳細を見る」で確認できます`;
    }
    return message;
  }

  // -------------------------
  // 受注管理（EDI）
  // -------------------------

  /** 要確認の理由を表示し、確認済みにする */
  async resolveNeedsCheck(id) {
    const s = await this.db.get('shipmentSchedules', id);
    if (!s || !s.needsCheck) return;
    if (!confirm(`発注番号 ${s.orderNo}\n\n要確認の理由:\n${s.needsCheck}\n\n確認が済んだら「OK」で要確認を外します。`)) return;
    const reason = s.needsCheck;
    s.needsCheck = '';
    s.updatedAt = Date.now();
    const at = Date.now();
    await this.db.batch([
      { op: 'put', store: 'shipmentSchedules', data: s },
      { op: 'put', store: 'ediLog', data: {
          id: `EDI_${at}_C0001`, importedAt: at, fileName: '画面で確認', orderNo: s.orderNo, kubun: '確認',
          result: '要確認を解除', content: reason, productCode: s.productCode, productName: s.productName, mjsDone: true } },
      this._changeLogOp('出荷予定', s, '要確認を解除', reason, '')
    ]);
    this.showAlert(`${s.orderNo} を確認済みにしました`, 'success');
    await this.applyShipmentFilter(this._scheduleFilters || {});
  }

  /**
   * 変更履歴サブ画面（出荷予定・出荷履歴を画面で手動変更した記録。EDI反映履歴とは別）
   * @param {object} filters - { target, user, keyword }
   */
  async loadShipmentChangeLog(filters = {}) {
    const container = document.getElementById('shipment-subtab-content');
    const esc = (t) => this._escNote(t);
    const all = (await this.db.getAll('shipmentChangeLog')).sort((a, b) => b.at - a.at);
    const users = [...new Set(all.map(l => l.user).filter(Boolean))].sort();

    let logs = all;
    if (filters.target) logs = logs.filter(l => l.target === filters.target);
    if (filters.user) logs = logs.filter(l => l.user === filters.user);
    if (filters.keyword) {
      logs = logs.filter(l => FuzzyMatch.hasAny(
        [l.orderNo, l.productCode, l.productName, l.action, String(l.before), String(l.after), l.detail, l.user], filters.keyword));
    }
    const LIMIT = 500;
    const shown = logs.slice(0, LIMIT);
    const fmt = (v) => {
      const t = String(v ?? '');
      return t === '' ? '<span style="color: var(--text-muted);">（空）</span>' : esc(t).replace(/\n/g, '<br>');
    };

    container.innerHTML = `
      <div class="ship-toolbar" style="flex-wrap: wrap; gap: var(--spacing-sm);">
        <select id="chg-target" class="filter-dropdown" style="width: auto;">
          <option value="">出荷予定・出荷履歴</option>
          <option value="出荷予定" ${filters.target === '出荷予定' ? 'selected' : ''}>出荷予定</option>
          <option value="出荷履歴" ${filters.target === '出荷履歴' ? 'selected' : ''}>出荷履歴</option>
        </select>
        <select id="chg-user" class="filter-dropdown" style="width: auto;">
          <option value="">入力者: すべて</option>
          ${users.map(u => `<option value="${esc(u)}" ${filters.user === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}
        </select>
        <input type="search" id="chg-keyword" class="filter-dropdown" placeholder="発注番号・製品・項目・内容で絞込"
          value="${esc(filters.keyword || '')}" style="width: 260px;" />
        <span style="color: var(--text-secondary);">${logs.length.toLocaleString('ja-JP')}件${logs.length > LIMIT ? `（新しい ${LIMIT}件を表示）` : ''}</span>
      </div>
      <div class="form-hint" style="margin-bottom: var(--spacing-sm);">
        出荷予定・出荷履歴を画面で変更・追加・削除した記録です（EDI・CSVの取込による変更は「EDI反映履歴」にあります）。
      </div>
      <div class="table-container">
        <table class="data-table chg-table">
          <thead>
            <tr>
              <th style="width: 140px;">日時</th>
              <th>入力者</th>
              <th>対象</th>
              <th>発注番号</th>
              <th>製品</th>
              <th>項目</th>
              <th>変更前</th>
              <th>変更後</th>
              <th>連動して変わったこと</th>
            </tr>
          </thead>
          <tbody>
            ${shown.length === 0 ? '<tr><td colspan="9" style="text-align: center; color: #888;">変更履歴はありません</td></tr>' : shown.map(l => `
              <tr>
                <td style="white-space: nowrap; font-size: 0.85rem;">${ModelUtils.formatDateTime(l.at)}</td>
                <td>${esc(l.user || '-')}</td>
                <td>${esc(l.target)}</td>
                <td>${esc(l.orderNo || '-')}</td>
                <td>${esc(l.productCode)}<div style="color: var(--text-muted); font-size: 0.8rem;">${esc(l.productName)}</div></td>
                <td><span class="chg-action ${l.action === '削除' ? 'chg-del' : l.action === '追加' ? 'chg-add' : ''}">${esc(l.action)}</span></td>
                <td>${l.action === '追加' ? '' : fmt(l.before)}</td>
                <td>${l.action === '削除' ? '' : fmt(l.after)}</td>
                <td style="font-size: 0.85rem; color: var(--text-secondary);">${esc(l.detail || '')}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;

    document.getElementById('chg-target')?.addEventListener('change', (e) => this.loadShipmentChangeLog({ ...filters, target: e.target.value || undefined }));
    document.getElementById('chg-user')?.addEventListener('change', (e) => this.loadShipmentChangeLog({ ...filters, user: e.target.value || undefined }));
    const kw = document.getElementById('chg-keyword');
    let t;
    kw?.addEventListener('input', () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        await this.loadShipmentChangeLog({ ...filters, keyword: kw.value.trim() || undefined });
        const k = document.getElementById('chg-keyword');
        if (k) { k.focus(); k.setSelectionRange(k.value.length, k.value.length); }
      }, 300);
    });
  }

  /** EDI取込ボタン */
  async handleEDIImport(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;
    try {
      this.showAlert(`EDIを取り込み中…（${files.length}ファイル）`, 'info');
      const result = await orderManager.importEDI(files);
      this.showAlert(this._importMessage(result.message, result.errors), result.errors.length ? 'warning' : 'success');
      this._recordImportErrors('EDI取込', files.map(f => f.name).join(', '), result);
      this._shipmentSubTab = 'edilog';
      await this.loadShipment();
    } catch (error) {
      console.error('EDI取込エラー:', error);
      this.showAlert(`EDI取込に失敗しました（何も変更していません）:<br>${String(error.message).replace(/\n/g, '<br>')}`, 'danger');
    }
  }

  /** Excel受注台帳からの取込ボタン */
  async handleLedgerImport(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!confirm(`「${file.name}」の受注台帳で、EDI取引先の出荷予定をすべて置き換えます。\n今のEDI取引先の出荷予定は消えます（FAX・手入力の取引先の出荷予定は残ります）。よろしいですか？`)) return;
    try {
      this.showAlert('Excel受注台帳を読み込み中…', 'info');
      const result = await orderManager.importLedgerExcel(file);
      this.showAlert(this._importMessage(result.message, result.errors), result.errors.length ? 'warning' : 'success');
      this._recordImportErrors('Excel受注台帳', file.name, result);
      this._shipExpanded = {};
      await this.loadShipmentSchedule();
    } catch (error) {
      console.error('受注台帳取込エラー:', error);
      this.showAlert(`受注台帳の取込に失敗しました（何も変更していません）:<br>${error.message}`, 'danger');
    }
  }

  /** EDI反映履歴サブ画面 */
  async loadEdiLog(filters = {}) {
    const container = document.getElementById('shipment-subtab-content');
    const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    let logs = await this.db.getAll('ediLog');
    logs.sort((a, b) => (b.importedAt - a.importedAt) || (a.id < b.id ? -1 : 1));
    const kubunList = [...new Set(logs.map(l => l.kubun))];

    if (filters.kubun) logs = logs.filter(l => l.kubun === filters.kubun);
    if (filters.notMjs) logs = logs.filter(l => !l.mjsDone);
    if (filters.keyword) {
      const q = filters.keyword;
      logs = logs.filter(l => FuzzyMatch.hasAny([l.orderNo, l.productCode, l.productName, l.content, l.fileName], q));
    }
    const total = logs.length;
    const shown = logs.slice(0, 1000);
    const last = (await this.db.get('appSettings', 'lastEdiImport'))?.value;

    container.innerHTML = `
      <div style="display: flex; gap: var(--spacing-sm); align-items: center; flex-wrap: wrap; margin-bottom: var(--spacing-md);">
        <select id="edilog-kubun" class="filter-dropdown" style="width: auto;">
          <option value="">区分: すべて</option>
          ${kubunList.map(k => `<option value="${esc(k)}" ${filters.kubun === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}
        </select>
        <label style="display: flex; gap: 4px; align-items: center; color: var(--text-secondary);">
          <input type="checkbox" id="edilog-notmjs" ${filters.notMjs ? 'checked' : ''} /> 販売管理 未反映のみ
        </label>
        <input type="search" id="edilog-keyword" class="filter-dropdown" placeholder="発注番号・製品・内容で絞込" value="${esc(filters.keyword || '')}" style="width: 260px;" />
        <span style="color: var(--text-muted); margin-left: auto;">
          ${last ? `前回のEDI取込: ${new Date(last.at).toLocaleString('ja-JP')}（${esc(last.files.join(', '))}）` : 'EDI取込はまだありません'}
        </span>
      </div>
      <div style="color: var(--text-muted); margin-bottom: var(--spacing-sm);">
        ${total.toLocaleString('ja-JP')}件${total > shown.length ? `（新しい順に ${shown.length}件を表示）` : ''}。
        並行運用中は、販売管理システムに入力したら「販売管理反映」にチェックを入れてください。前倒しはオレンジで表示します。
      </div>
      <div class="table-container">
        <table class="data-table">
          <thead><tr>
            <th>取込日時</th><th>ファイル</th><th>発注番号</th><th>区分</th><th>結果</th><th>変更内容</th><th>製品名</th><th style="white-space: nowrap;">販売管理反映</th>
          </tr></thead>
          <tbody>
            ${shown.map(l => `
              <tr class="${String(l.content).includes('前倒し') ? 'edilog-advance' : ''} ${String(l.result).includes('要確認') ? 'edilog-check' : ''}">
                <td style="white-space: nowrap;">${new Date(l.importedAt).toLocaleString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                <td style="font-size: 0.85rem;">${esc(l.fileName)}</td>
                <td style="white-space: nowrap;">${esc(l.orderNo)}</td>
                <td>${esc(l.kubun)}</td>
                <td>${esc(l.result)}</td>
                <td>${esc(l.content)}</td>
                <td>${esc(l.productName)}</td>
                <td style="text-align: center;"><input type="checkbox" class="edilog-mjs" data-id="${esc(l.id)}" ${l.mjsDone ? 'checked' : ''} /></td>
              </tr>`).join('') || '<tr><td colspan="8" style="text-align: center; color: var(--text-muted);">履歴はありません</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById('edilog-kubun')?.addEventListener('change', (e) => this.loadEdiLog({ ...filters, kubun: e.target.value || undefined }));
    document.getElementById('edilog-notmjs')?.addEventListener('change', (e) => this.loadEdiLog({ ...filters, notMjs: e.target.checked || undefined }));
    const kw = document.getElementById('edilog-keyword');
    const onKw = (e) => { const v = e.target.value.trim() || undefined; if (v !== filters.keyword) this.loadEdiLog({ ...filters, keyword: v }); };
    kw?.addEventListener('change', onKw);
    kw?.addEventListener('search', onKw);
    container.querySelectorAll('.edilog-mjs').forEach(cb => cb.addEventListener('change', async (e) => {
      const rec = await this.db.get('ediLog', e.target.dataset.id);
      if (!rec) return;
      rec.mjsDone = e.target.checked;
      await this.db.put('ediLog', rec);
    }));
  }

  async handleCSVImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    // ファイルタイプチェック
    if (!file.name.endsWith('.csv')) {
      this.showAlert('CSVファイルを選択してください', 'danger');
      return;
    }

    try {
      this.showAlert('CSVファイルをインポート中...', 'info');

      const result = await this.excelManager.importInventoryFromCSV(file);

      if (result.success) {
        let message = result.message;

        message = this._importMessage(message, result.errors);
        this._recordImportErrors('在庫CSV', file.name, result);

        this.showAlert(message, result.errorCount > 0 ? 'warning' : 'success');

        // 在庫画面を再読み込み
        await this.loadInventory();
      } else {
        this.showAlert(result.message, 'danger');
      }
    } catch (error) {
      console.error('CSVインポートエラー:', error);
      this.showAlert(`CSVインポートに失敗しました: ${error.message}`, 'danger');
    } finally {
      // ファイル入力をリセット（同じファイルを再選択可能にする）
      event.target.value = '';
    }
  }

  /**
   * 製品出荷予定CSVファイルインポート処理
   * @param {Event} event - ファイル選択イベント
   */
  async handleShipmentCSVImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    // ファイルタイプチェック
    if (!file.name.endsWith('.csv')) {
      this.showAlert('CSVファイルを選択してください', 'danger');
      return;
    }

    try {
      this.showAlert('CSVファイルをインポート中...', 'info');

      const result = await this.excelManager.importShipmentFromCSV(file);

      if (result.success) {
        let message = result.message;

        message = this._importMessage(message, result.errors);
        this._recordImportErrors('出荷予定CSV', file.name, result);

        this.showAlert(message, result.errorCount > 0 ? 'warning' : 'success');

        // 出荷予定画面を再読み込み
        await this.loadShipment();
      } else {
        this.showAlert(result.message, 'danger');
      }
    } catch (error) {
      console.error('CSV出荷予定インポートエラー:', error);
      this.showAlert(`CSVインポートに失敗しました: ${error.message}`, 'danger');
    } finally {
      event.target.value = '';
    }
  }

  /**
   * 製品出荷履歴CSVインポート処理
   * @param {Event} event - ファイル選択イベント
   */
  async handleShipmentHistoryCSVImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (!file.name.endsWith('.csv')) {
      this.showAlert('CSVファイルを選択してください', 'danger');
      return;
    }

    try {
      this.showAlert('CSVファイルをインポート中...', 'info');

      const result = await this.excelManager.importShipmentHistoryFromCSV(file);

      if (result.success) {
        const message = this._importMessage(result.message, result.errors);
        this._recordImportErrors('出荷履歴CSV', file.name, result);
        this.showAlert(message, result.errorCount > 0 ? 'warning' : 'success');
        await this.loadShipmentHistory();
      } else {
        this.showAlert(result.message, 'danger');
      }
    } catch (error) {
      console.error('CSV出荷履歴インポートエラー:', error);
      this.showAlert(`CSVインポートに失敗しました: ${error.message}`, 'danger');
    } finally {
      event.target.value = '';
    }
  }
}

// グローバルインスタンス
const uiManager = new UIManager();
// 検索マネージャーなど他のファイルから window.uiManager で参照できるようにする
window.uiManager = uiManager;

// 製品名リンク → 在庫管理タブの該当製品へ（出荷予定など）
document.addEventListener('click', (e) => {
  const link = e.target.closest('.jump-inventory');
  if (!link) return;
  e.preventDefault();
  uiManager.jumpToInventoryProduct(link.dataset.productCode);
});

/**
 * 発注記録の画面（発注残・発注履歴・購入品・注文の入力）
 *
 * ui-manager.js が大きくなりすぎないよう、発注記録の画面はこのファイルに分けた。
 * UIManager に機能を足す形（Object.assign）なので、呼び出しは uiManager.○○ のまま。
 * 計算と保存は purchase-manager.js（PurchaseManager）が受け持つ。
 */

(function () {
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = PurchaseManager.num;
  const yen = (v) => v == null ? '-' : `¥${Math.round(v * 100) / 100 >= 1000 ? Math.round(v).toLocaleString('ja-JP') : (Math.round(v * 100) / 100).toLocaleString('ja-JP')}`;
  const money = (v, cur) => {
    if (v === '' || v == null || !(num(v) > 0)) return '-';
    const n = num(v);
    if (!cur || cur === 'JPY') return yen(n);
    return `${cur === 'USD' ? '$' : cur === 'CNY' ? '元' : cur + ' '}${n.toLocaleString('en-US', { maximumFractionDigits: 4 })}`;
  };
  const days = (a, b) => {
    if (!a || !b) return null;
    const d = Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
    return Number.isFinite(d) ? d : null;
  };
  const statusBadge = (s) => {
    const c = s === PURCHASE_STATUS.ARRIVED ? 'var(--success)' : s === PURCHASE_STATUS.CANCELED ? 'var(--text-muted)' : 'var(--accent)';
    return `<span class="po-badge" style="border-color:${c};color:${c};">${esc(s || PURCHASE_STATUS.ORDERED)}</span>`;
  };
  // 注文の状態（発注済でも一部届いていれば「一部到着」、打ち切りがあれば印を付ける）
  const orderBadge = (o) => {
    const p = PurchaseManager.progressOf(o);
    return statusBadge(p.partial ? '一部到着' : o.status) +
      (p.closed ? ' <span class="po-badge po-badge-closed" title="届かない残りを打ち切った明細があります">打ち切り</span>' : '') +
      (o.source === 'MJS' ? ` <span class="po-badge po-badge-closed" title="${o.mjsKind === 'order' ? 'MJSの発注明細から取り込んだ過去の発注（在庫・発注残には入れません）' : 'MJSの仕入明細から取り込んだ記録'}">MJS${o.mjsKind === 'order' ? '発注' : '仕入'}</span>` : '');
  };
  const poNoHtml = (o) => o.poNo ? `<div class="po-pono" title="部品発注番号">${esc(o.poNo)}</div>` : '';
  // 明細ごとの「届いた／注文」と打ち切り
  const lineProgress = (o, l) => {
    const got = PurchaseManager.receivedOf(o, l);
    const parts = [];
    if (got > 0 && got !== num(l.qty)) parts.push(`到着 ${got.toLocaleString('ja-JP')}/${num(l.qty).toLocaleString('ja-JP')}`);
    if (l.closed) parts.push(`打ち切り ${num(l.closed.qty).toLocaleString('ja-JP')}`);
    return parts.length ? ` <span class="po-muted">（${parts.join('・')}）</span>` : '';
  };
  // URL をワンクリックで開くリンク（http/https のときだけ）
  const isUrl = (u) => /^https?:\/\//i.test(String(u || '').trim());
  const urlLink = (u, label = '🔗 開く') => isUrl(u)
    ? `<a href="${esc(String(u).trim())}" target="_blank" rel="noopener noreferrer" class="po-file po-url" onclick="event.stopPropagation()" title="${esc(u)}">${label}</a>`
    : '';
  const lineUrls = (o) => (o.lines || []).filter(l => isUrl(l.url))
    .map(l => urlLink(l.url, `🔗 ${esc((o.lines || []).length > 1 ? (l.itemName || 'リンク') : '商品ページ')}`)).join(' ');
  const linesSummary = (o) => {
    const ls = o.lines || [];
    if (!ls.length) return '-';
    const first = `${esc(ls[0].itemName || ls[0].description || '-')} × ${num(ls[0].qty).toLocaleString('ja-JP')}${esc(ls[0].unit || '')}${lineProgress(o, ls[0])}`;
    return ls.length > 1 ? `${first} <span class="po-muted">ほか${ls.length - 1}件</span>` : first;
  };
  const attachLinks = (atts) => (atts || []).length
    ? (atts || []).map(a => `<a href="${esc(a.webUrl)}" target="_blank" rel="noopener" class="po-file" title="${esc(a.name)}">📎 ${esc(a.name)}</a>`).join(' ')
    : '';

  Object.assign(UIManager.prototype, {

    _pm() {
      if (!this._purchaseManager) this._purchaseManager = new PurchaseManager(this.db);
      return this._purchaseManager;
    },

    _userName() { return this.db.userName || ''; },

    /** 以前の発注記録を新しい形へ（1回だけ） */
    async ensurePurchaseMigration() {
      try {
        const n = await this._pm().migrateOldRecords(this._userName());
        if (n > 0) this.showAlert(`以前の発注記録 ${n}件を、新しい発注記録に引き継ぎました`);
      } catch (e) {
        console.error('発注記録の引き継ぎに失敗:', e);
      }
    },

    // ─────────────────────────────────────────────
    // 発注残（まだ届いていない注文）
    // ─────────────────────────────────────────────
    async loadPurchasePending() {
      const container = document.getElementById('order-subtab-content');
      const orders = (await this._pm().getOrders())
        .filter(o => (o.status || PURCHASE_STATUS.ORDERED) === PURCHASE_STATUS.ORDERED && !o.historyOnly)
        .sort((a, b) => String(a.orderDate).localeCompare(String(b.orderDate)));
      const today = PurchaseManager.today();
      container.innerHTML = `
        <div class="po-toolbar">
          <button class="btn btn-primary" onclick="uiManager.openPurchaseOrderModal()">＋ 新しい発注を記録</button>
          <span class="po-muted">届いたら「到着」で届いた数を入れると、対象部品の在庫に足されます（分納は何回でも）。届かない残りは「打ち切り」で完納にできます</span>
        </div>
        <div class="table-container">
          <table class="data-table po-table">
            <thead><tr>
              <th>発注日</th><th>状態</th><th>購入先</th><th>品目</th><th>発注者</th><th>納期予定</th><th>添付</th><th>操作</th>
            </tr></thead>
            <tbody>
              ${orders.map(o => `
                <tr>
                  <td>${esc(o.orderDate || '-')}${poNoHtml(o)}</td>
                  <td>${orderBadge(o)}</td>
                  <td>${esc(o.vendorName || '-')}${o.method ? `<div class="po-muted">${esc(o.method)}</div>` : ''}</td>
                  <td>${linesSummary(o)}${lineUrls(o) ? `<div>${lineUrls(o)}</div>` : ''}</td>
                  <td>${esc(o.orderedBy || '-')}</td>
                  <td${o.expectedDate && o.expectedDate < today ? ' class="text-danger"' : ''}>${esc(o.expectedDate || '-')}</td>
                  <td>${attachLinks(o.attachments) || '-'}</td>
                  <td class="po-ops">
                    <button class="btn btn-sm btn-primary" onclick="uiManager.openArriveModal('${esc(o.id)}')">✓ 到着</button>
                    <button class="btn btn-sm btn-secondary" onclick="uiManager.openCloseRemainingModal('${esc(o.id)}')" title="届かない残りを打ち切って完納にします">✂ 打ち切り</button>
                    <button class="btn btn-sm btn-secondary" onclick="uiManager.printPurchaseOrder('${esc(o.id)}')">🖨 発注書</button>
                    <button class="btn btn-sm btn-secondary" onclick="uiManager.openPurchaseOrderModal(null, '${esc(o.id)}')">編集</button>
                    ${PurchaseManager.progressOf(o).partial ? '' : `<button class="btn btn-sm btn-danger" onclick="uiManager.cancelPurchaseOrder('${esc(o.id)}')">取消</button>`}
                  </td>
                </tr>`).join('')}
              ${orders.length === 0 ? '<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">発注残はありません</td></tr>' : ''}
            </tbody>
          </table>
        </div>`;
    },

    // ─────────────────────────────────────────────
    // 発注履歴（すべての注文）
    // ─────────────────────────────────────────────
    async loadPurchaseHistory(keyword = this._poHistoryKeyword || '') {
      this._poHistoryKeyword = keyword;
      const container = document.getElementById('order-subtab-content');
      // 全角/半角・大文字/小文字・カタカナ/ひらがな・記号の違いを無視
      const all = await this._pm().getOrders();
      // MJSの仕入明細のうち、発注に結び付いたものは発注の中に表示する（一覧には出さない）
      const hiddenMatched = all.filter(o => o.mjsMatched).length;
      const orders = all.filter(o => !o.mjsMatched)
        .filter(o => !keyword || FuzzyMatch.has([o.poNo, o.vendorName, o.vendorOrderNo, o.memo, o.orderedBy,
          ...(o.lines || []).flatMap(l => [l.itemName, l.description, l.partCode])].join(' '), keyword))
        .sort((a, b) => String(b.orderDate || b.arrivedDate || '').localeCompare(String(a.orderDate || a.arrivedDate || '')) || (b.createdAt || 0) - (a.createdAt || 0));
      container.innerHTML = `
        <div class="po-toolbar">
          <input type="search" id="po-history-search" class="form-input" style="max-width:320px;"
            placeholder="購入先・品目・部品番号・発注番号で検索" value="${esc(keyword)}" />
          <button class="btn btn-primary" onclick="uiManager.openPurchaseOrderModal()">＋ 新しい発注を記録</button>
          <input type="file" id="po-mjs-input" accept=".csv" multiple style="display:none;" />
          <button class="btn btn-secondary" onclick="document.getElementById('po-mjs-input').click()" title="MJSの発注明細・仕入明細（CSV）を取り込みます。2つ同時に選べます。在庫・発注残は増減しません">📥 MJSの取込（発注明細・仕入明細）</button>
        </div>
        ${hiddenMatched ? `<div class="po-muted" style="margin-bottom:6px;">MJSの仕入明細 ${hiddenMatched}件は、結び付いた発注の中に「到着」として表示しています。日数に「推定」とあるものは、MJSの仕入の日付から推定した値です。</div>` : ''}
        <div class="table-container">
          <table class="data-table po-table">
            <thead><tr>
              <th>発注日</th><th>状態</th><th>購入先</th><th>品目</th><th>金額（税抜・円）</th><th>日数</th><th>添付</th><th>操作</th>
            </tr></thead>
            <tbody>
              ${orders.map(o => {
                const rate = PurchaseManager.rateOf(o);
                const total = PurchaseManager.goodsTotal(o);
                const jpy = total > 0 && rate > 0 ? total * rate : null;
                const d = days(o.orderDate, o.firstArrivedDate || o.arrivedDate);
                return `
                <tr>
                  <td>${esc(o.orderDate || '-')}${poNoHtml(o)}</td>
                  <td>${orderBadge(o)}</td>
                  <td>${esc(o.vendorName || '-')}${o.vendorOrderNo ? `<div class="po-muted">No. ${esc(o.vendorOrderNo)}</div>` : ''}</td>
                  <td>${linesSummary(o)}${lineUrls(o) ? `<div>${lineUrls(o)}</div>` : ''}</td>
                  <td>${jpy != null ? yen(jpy) : '-'}${o.currency && o.currency !== 'JPY' && total > 0 ? `<div class="po-muted">${money(total, o.currency)}</div>` : ''}</td>
                  <td>${d != null ? `${d}日${o.leadEstimated ? '<div class="po-muted">推定</div>' : ''}` : '-'}</td>
                  <td>${attachLinks(o.attachments) || '-'}</td>
                  <td class="po-ops">
                    <button class="btn btn-sm btn-accent" onclick="uiManager.reorderFrom('${esc(o.id)}')">この内容で発注</button>
                    <button class="btn btn-sm btn-secondary" onclick="uiManager.openPurchaseOrderModal(null, '${esc(o.id)}')">開く</button>
                    ${o.poNo ? `<button class="btn btn-sm btn-secondary" onclick="uiManager.printPurchaseOrder('${esc(o.id)}')">🖨 発注書</button>` : ''}
                  </td>
                </tr>`; }).join('')}
              ${orders.length === 0 ? `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">${keyword ? '見つかりません' : '発注履歴はありません'}</td></tr>` : ''}
            </tbody>
          </table>
        </div>`;
      document.getElementById('po-mjs-input')?.addEventListener('change', async (e) => {
        const fs = [...(e.target.files || [])];
        e.target.value = '';
        if (fs.length) await this.importMjsFiles(fs);
      });
      const box = document.getElementById('po-history-search');
      let t;
      box?.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(async () => {
          await this.loadPurchaseHistory(box.value);
          const b = document.getElementById('po-history-search');
          b?.focus();
          b?.setSelectionRange(b.value.length, b.value.length);
        }, 250);
      });
    },

    // ─────────────────────────────────────────────
    // 購入品（買う物ごとに、過去の発注をまとめて見る）
    // ─────────────────────────────────────────────
    /** MJSの発注明細・仕入明細（CSV）を取り込み、発注と仕入を結び付ける（ファイルの種類は見出しで見分ける） */
    async importMjsFiles(files) {
      try {
        const loaded = [];
        for (const f of files) {
          const text = ExcelManager.decodeCsvText(await f.arrayBuffer());
          loaded.push({ name: f.name, text, kind: PurchaseManager.mjsCsvKind(text) });
        }
        const bad = loaded.filter(x => !x.kind);
        if (bad.length) throw new Error(`MJSの発注明細・仕入明細ではないファイルがあります: ${bad.map(x => x.name).join('、')}`);
        const msgs = [];
        // 発注を先に取り込んでから仕入を取り込む
        for (const x of loaded.filter(x => x.kind === 'order')) {
          const r = await this._pm().importMjsOrders(x.text, this._userName());
          msgs.push(`発注明細: 新しい伝票 ${r.orders}件・更新 ${r.updated}件（明細 ${r.lines}行、うち部品マスタの部品 ${r.linkedParts}行）` +
            (r.skippedLines ? `、取り込まなかった行（送料・数量0など）${r.skippedLines}行` : ''));
        }
        for (const x of loaded.filter(x => x.kind === 'purchase')) {
          const r = await this._pm().importMjsPurchases(x.text, this._userName());
          msgs.push(`仕入明細: 伝票 ${r.orders}件（明細 ${r.lines}行）` +
            (r.duplicates ? `、取込済みのため除外 ${r.duplicates}行` : '') +
            (r.skippedLines ? `、取り込まなかった行（差額・送料・数量0など）${r.skippedLines}行` : ''));
        }
        const m = await this._pm().matchMjs();
        msgs.push(`発注と仕入の結び付け: 仕入明細 ${m.purchaseLines}行のうち ${m.matchedLines}行を発注に結び付け、到着日の分かる発注 ${m.ordersWithArrival}件`);
        this.showAlert(msgs.map(esc).join('<br>') + '<br>※ 過去の記録なので、在庫・発注残は増減していません');
        await this.loadPurchaseHistory();
      } catch (e) {
        console.error('MJSの取込に失敗:', e);
        this.showAlert('取込に失敗しました: ' + esc(e.message), 'error');
      }
    },


    async loadPurchaseItems(keyword = this._poItemKeyword || '') {
      this._poItemKeyword = keyword;
      const container = document.getElementById('order-subtab-content');
      const [items, orders] = await Promise.all([this._pm().getItems(), this._pm().getOrders()]);
      const rows = PurchaseManager.summarize(items, orders)
        .filter(r => !keyword || FuzzyMatch.has(`${r.item.name} ${r.item.kind} ${r.last?.order.vendorName || ''} ${r.last?.line.partCode || ''}`, keyword))
        .sort((a, b) => String(b.last?.order.orderDate || '').localeCompare(String(a.last?.order.orderDate || '')));
      container.innerHTML = `
        <div class="po-toolbar">
          <input type="search" id="po-item-search" class="form-input" style="max-width:320px;"
            placeholder="購入品名・購入先・部品番号で検索" value="${esc(keyword)}" />
          <span class="po-muted">行を押すと、その購入品の発注履歴が開きます。購入品は発注を記録するときに作られます</span>
        </div>
        <div class="table-container">
          <table class="data-table po-table">
            <thead><tr>
              <th>種類</th><th>購入品</th><th>回数</th><th>前回</th><th>前回の単価（税抜・円）</th><th>最安の単価（税抜・円）</th>
            </tr></thead>
            <tbody>
              ${rows.map(r => {
                const lastJpy = r.last ? PurchaseManager.unitPriceJPY(r.last.order, r.last.line) : null;
                return `
                <tr class="po-click" onclick="uiManager.openPurchaseItemModal('${esc(r.item.id)}')">
                  <td><span class="po-kind">${esc(r.item.kind)}</span></td>
                  <td>${esc(r.item.name)}${r.last && isUrl(r.last.line.url) ? `<div>${urlLink(r.last.line.url, '🔗 前回の商品ページ')}</div>` : ''}</td>
                  <td>${r.count}</td>
                  <td>${r.last ? `${esc(r.last.order.orderDate)}<div class="po-muted">${esc(r.last.order.vendorName || '')}</div>` : '-'}</td>
                  <td>${lastJpy != null ? `${yen(lastJpy)} / ${esc(r.last.line.unit || '個')}` : '-'}</td>
                  <td>${r.cheapest ? `${yen(r.cheapest.jpy)} / ${esc(r.cheapest.line.unit || '個')}<div class="po-muted">${esc(r.cheapest.order.vendorName || '')}（${esc(r.cheapest.order.orderDate)}）</div>` : '-'}</td>
                </tr>`; }).join('')}
              ${rows.length === 0 ? `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);">${keyword ? '見つかりません' : 'まだ購入品はありません。「発注残」タブから発注を記録すると作られます'}</td></tr>` : ''}
            </tbody>
          </table>
        </div>`;
      const box = document.getElementById('po-item-search');
      let t;
      box?.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(async () => {
          await this.loadPurchaseItems(box.value);
          const b = document.getElementById('po-item-search');
          b?.focus();
          b?.setSelectionRange(b.value.length, b.value.length);
        }, 250);
      });
    },

    /** 購入品1つの発注履歴 */
    async openPurchaseItemModal(itemId) {
      const item = await this.db.get('purchaseItems', itemId);
      if (!item) return;
      const rows = await this._pm().historyOf(itemId);
      const valid = rows.filter(r => r.order.status !== PURCHASE_STATUS.CANCELED && r.unitPriceJPY != null);
      const minJpy = valid.length ? Math.min(...valid.map(r => r.unitPriceJPY)) : null;
      const overlay = this._poOverlay('po-item-modal', `
        <div class="modal po-modal-wide">
          <div class="modal-header">
            <h2 class="modal-title">🗂 ${esc(item.name)}</h2>
            <button class="modal-close" data-close>&times;</button>
          </div>
          <div class="po-muted" style="margin-bottom:var(--spacing-sm);">
            種類: ${esc(item.kind)}　／　単価はすべて税抜。外貨は注文の為替レートで円に直しています。★ はいちばん安い単価
          </div>
          <div class="table-container">
            <table class="data-table po-table">
              <thead><tr>
                <th>発注日</th><th>状態</th><th>購入先</th><th>注文時の表記</th><th>数量</th><th>単価</th><th>円の単価</th><th>部品</th><th>日数</th><th>添付</th><th></th>
              </tr></thead>
              <tbody>
                ${rows.map(r => {
                  const o = r.order, l = r.line;
                  const d = days(o.orderDate, o.firstArrivedDate || o.arrivedDate);
                  const best = minJpy != null && r.unitPriceJPY === minJpy && o.status !== PURCHASE_STATUS.CANCELED;
                  return `
                  <tr>
                    <td>${esc(o.orderDate || '-')}</td>
                    <td>${statusBadge(o.status)}</td>
                    <td>${esc(o.vendorName || '-')}</td>
                    <td>${esc(l.description || '-')}${isUrl(l.url) ? `<div>${urlLink(l.url, '🔗 商品ページを開く')}</div>` : ''}${l.drawingRev ? `<div class="po-muted">図面 ${esc(l.drawingRev)} 版</div>` : ''}</td>
                    <td>${num(l.qty).toLocaleString('ja-JP')} ${esc(l.unit || '')}</td>
                    <td>${money(l.unitPrice, o.currency)}</td>
                    <td>${r.unitPriceJPY != null ? `${best ? '★ ' : ''}${yen(r.unitPriceJPY)}` : '-'}</td>
                    <td>${esc(l.partCode || '-')}${num(l.yield) > 1 ? `<div class="po-muted">1${esc(l.unit || '')}で${num(l.yield)}個</div>` : ''}</td>
                    <td>${d != null ? `${d}日${o.leadEstimated ? '<div class="po-muted">推定</div>' : ''}` : '-'}</td>
                    <td>${attachLinks(o.attachments) || '-'}</td>
                    <td><button class="btn btn-sm btn-accent" data-reorder="${esc(o.id)}" data-line="${esc(l.lineId)}">この内容で発注</button></td>
                  </tr>`; }).join('')}
                ${rows.length === 0 ? '<tr><td colspan="11" style="text-align:center;color:var(--text-muted);">発注の記録がありません</td></tr>' : ''}
              </tbody>
            </table>
          </div>
        </div>`);
      overlay.querySelectorAll('[data-reorder]').forEach(b => b.addEventListener('click', () => {
        overlay.remove();
        this.reorderFrom(b.dataset.reorder, [b.dataset.line]);
      }));
    },

    /** 「この内容で発注」 */
    async reorderFrom(orderId, lineIds = null) {
      const o = await this.db.get('purchaseOrders', orderId);
      if (!o) return;
      this.openPurchaseOrderModal(PurchaseManager.draftFrom(o, lineIds));
    },

    async cancelPurchaseOrder(orderId) {
      if (!confirm('この注文を「取消」にしますか？（記録は残ります）')) return;
      try {
        await this._pm().setStatus(orderId, PURCHASE_STATUS.CANCELED, this._userName());
      } catch (err) {
        this.showAlert(esc(err.message), 'error');
        return;
      }
      this.showAlert('取消にしました');
      await this.loadOrder();
    },

    // ─────────────────────────────────────────────
    // 到着
    // ─────────────────────────────────────────────
    async openArriveModal(orderId) {
      const o = await this.db.get('purchaseOrders', orderId);
      if (!o) return;
      if ((o.status || PURCHASE_STATUS.ORDERED) !== PURCHASE_STATUS.ORDERED) { this.showAlert(`この注文は「${esc(o.status)}」です`, 'error'); return; }
      const fmt = (v) => num(v).toLocaleString('ja-JP');
      const overlay = this._poOverlay('po-arrive-modal', `
        <div class="modal" style="max-width:780px;">
          <div class="modal-header">
            <h2 class="modal-title">✓ 到着を記録</h2>
            <button class="modal-close" data-close>&times;</button>
          </div>
          <div class="po-muted" style="margin-bottom:var(--spacing-sm);">${o.poNo ? `${esc(o.poNo)}　` : ''}${esc(o.vendorName || '')}（${esc(o.orderDate || '')} 発注）</div>
          <div class="form-group">
            <label class="form-label">到着日</label>
            <input type="date" id="po-arrive-date" class="form-input" style="width:auto;" value="${PurchaseManager.today()}" />
          </div>
          <table class="data-table po-table">
            <thead><tr><th>品目</th><th class="num">注文</th><th class="num">これまで</th><th class="num">残り</th><th>今回届いた数</th><th>在庫に足す部品</th></tr></thead>
            <tbody>
              ${(o.lines || []).map(l => {
                const got = PurchaseManager.receivedOf(o, l);
                const rem = PurchaseManager.remainingOf(o, l);
                const done = rem <= 0;
                return `
                <tr${done ? ' class="po-line-done"' : ''}>
                  <td>${esc(l.itemName || l.description || '-')}${(l.receipts || []).length ? `<div class="po-muted">${l.receipts.map(r => `${esc(r.date)} ${fmt(r.qty)}`).join('、')}</div>` : ''}</td>
                  <td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td>
                  <td class="num">${got ? fmt(got) : '-'}</td>
                  <td class="num">${l.closed ? '打ち切り' : fmt(rem)}</td>
                  <td>${done ? '<span class="po-muted">済み</span>'
                    : `<input type="number" class="form-input po-arrive-qty" data-line="${esc(l.lineId)}" data-rem="${rem}" value="${rem}" min="0" step="any" style="width:90px;" /> ${esc(l.unit || '')}`}</td>
                  <td>${l.partCode ? `${esc(l.partCode)} に <b>数 × ${num(l.yield) || 1}</b> 個`
                    : '<span class="po-muted">部品の指定なし（在庫は変えません）</span>'}</td>
                </tr>`; }).join('')}
            </tbody>
          </table>
          <div class="po-muted" id="po-arrive-note" style="margin-top:6px;">一部だけ届いたときは、届いた数を入れてください。残りは発注残に残ります。今回届かなかった品目は 0 にします。</div>
          <div style="margin-top:var(--spacing-md);display:flex;gap:8px;justify-content:flex-end;">
            <button class="btn btn-secondary" data-close>やめる</button>
            <button class="btn btn-primary" id="po-arrive-save">到着を記録</button>
          </div>
        </div>`);
      const note = overlay.querySelector('#po-arrive-note');
      const check = () => {
        const over = [...overlay.querySelectorAll('.po-arrive-qty')].filter(i => num(i.value) > num(i.dataset.rem));
        note.classList.toggle('text-danger', over.length > 0);
        note.textContent = over.length
          ? '⚠ 残りより多い数が入っています（多く届いた場合はそのまま記録できます）'
          : '一部だけ届いたときは、届いた数を入れてください。残りは発注残に残ります。今回届かなかった品目は 0 にします。';
      };
      overlay.querySelectorAll('.po-arrive-qty').forEach(i => i.addEventListener('input', check));
      overlay.querySelector('#po-arrive-save').addEventListener('click', async (e) => {
        e.target.disabled = true;
        const qty = {};
        overlay.querySelectorAll('.po-arrive-qty').forEach(i => { qty[i.dataset.line] = i.value; });
        try {
          const r = await this._pm().markArrived(orderId, overlay.querySelector('#po-arrive-date').value || PurchaseManager.today(), qty, this._userName());
          overlay.remove();
          const head = r.complete ? 'すべて届いたので「到着済」にしました。' : '到着を記録しました（残りは発注残に残ります）。';
          const msg = head + (r.added.length ? `<br>在庫に足した部品: ${r.added.map(a => `${esc(a.partCode)} +${a.amount}`).join('、')}` : '');
          this.showAlert(msg + (r.skipped.length ? `<br>部品マスタに無いため在庫は変えていません: ${r.skipped.map(esc).join('、')}` : '') +
            (r.covered?.length ? `<br>数えた日より前の到着のため在庫は増やしていません: ${r.covered.map(esc).join('、')}` : ''));
          await this.loadOrder();
        } catch (err) {
          console.error(err);
          e.target.disabled = false;
          this.showAlert('到着の記録に失敗しました: ' + esc(err.message), 'error');
        }
      });
    },

    // ─────────────────────────────────────────────
    // 残りの打ち切り（届かないまま完納にする）
    // ─────────────────────────────────────────────
    async openCloseRemainingModal(orderId) {
      const o = await this.db.get('purchaseOrders', orderId);
      if (!o) return;
      if ((o.status || PURCHASE_STATUS.ORDERED) !== PURCHASE_STATUS.ORDERED) { this.showAlert(`この注文は「${esc(o.status)}」です`, 'error'); return; }
      const fmt = (v) => num(v).toLocaleString('ja-JP');
      const open = (o.lines || []).filter(l => PurchaseManager.remainingOf(o, l) > 0);
      if (!open.length) { this.showAlert('打ち切る残りはありません'); return; }
      const overlay = this._poOverlay('po-close-modal', `
        <div class="modal" style="max-width:680px;">
          <div class="modal-header">
            <h2 class="modal-title">✂ 残りを打ち切る</h2>
            <button class="modal-close" data-close>&times;</button>
          </div>
          <div class="po-muted" style="margin-bottom:var(--spacing-sm);">${o.poNo ? `${esc(o.poNo)}　` : ''}${esc(o.vendorName || '')}（${esc(o.orderDate || '')} 発注）</div>
          <div class="po-note">届かない残りを打ち切って完納にします。在庫は増えません。打ち切った分は発注残から消えます。</div>
          <table class="data-table po-table">
            <thead><tr><th></th><th>品目</th><th class="num">注文</th><th class="num">届いた</th><th class="num">打ち切る数</th></tr></thead>
            <tbody>${open.map(l => `
              <tr>
                <td><input type="checkbox" class="po-close-line" data-line="${esc(l.lineId)}" checked /></td>
                <td>${esc(l.itemName || l.description || '-')}</td>
                <td class="num">${fmt(l.qty)} ${esc(l.unit || '')}</td>
                <td class="num">${fmt(PurchaseManager.receivedOf(o, l))}</td>
                <td class="num"><b>${fmt(PurchaseManager.remainingOf(o, l))}</b></td>
              </tr>`).join('')}
            </tbody>
          </table>
          <div class="po-grid" style="margin-top:var(--spacing-md);">
            <label>打ち切った日<input type="date" id="po-close-date" class="form-input" value="${PurchaseManager.today()}" /></label>
            <label class="po-span3">理由（必須）<input type="text" id="po-close-reason" class="form-input" placeholder="例: 相手先の在庫切れで残りは入らない／数が足りたので不要" /></label>
          </div>
          <div style="margin-top:var(--spacing-md);display:flex;gap:8px;justify-content:flex-end;">
            <button class="btn btn-secondary" data-close>やめる</button>
            <button class="btn btn-danger" id="po-close-save">打ち切る</button>
          </div>
        </div>`);
      overlay.querySelector('#po-close-save').addEventListener('click', async (e) => {
        const ids = [...overlay.querySelectorAll('.po-close-line:checked')].map(c => c.dataset.line);
        const reason = overlay.querySelector('#po-close-reason').value.trim();
        if (!ids.length) { this.showAlert('打ち切る品目を選んでください', 'error'); return; }
        if (!reason) { this.showAlert('理由を入れてください', 'error'); overlay.querySelector('#po-close-reason').focus(); return; }
        e.target.disabled = true;
        try {
          const r = await this._pm().closeRemaining(orderId, ids, overlay.querySelector('#po-close-date').value || PurchaseManager.today(), reason, this._userName());
          overlay.remove();
          this.showAlert(r.complete ? '残りを打ち切り、「到着済」（完納）にしました' : '選んだ品目の残りを打ち切りました');
          await this.loadOrder();
        } catch (err) {
          console.error(err);
          e.target.disabled = false;
          this.showAlert('打ち切りに失敗しました: ' + esc(err.message), 'error');
        }
      });
    },

    // ─────────────────────────────────────────────
    // 発注書（保存した注文から。部品発注番号を載せる）
    // ─────────────────────────────────────────────
    async printPurchaseOrder(orderId, win = null) {
      const o = await this.db.get('purchaseOrders', orderId);
      if (!o) { win?.close(); return; }
      const companyName = await this._getCompanyName();
      if (companyName === null) { win?.close(); return; }
      const suppliers = await this.db.getAll('suppliers');
      const sup = suppliers.find(s => (o.vendorCode && s.supplierCode === o.vendorCode) || s.supplierName === o.vendorName);
      const w = win || window.open('', '_blank');
      if (!w) {
        this.showAlert('発注書の窓を開けませんでした（ポップアップがブロックされています）。発注残の「🖨 発注書」から開いてください。', 'error');
        return;
      }
      const fmt = (v) => num(v).toLocaleString('ja-JP');
      w.document.write(`<!DOCTYPE html>
<html lang="ja"><head><meta charset="UTF-8"><title>発注書 ${esc(o.poNo || '')}</title>
<style>
  body{font-family:'Meiryo',sans-serif;padding:40px;color:#000;}
  h1{font-size:24px;text-align:center;border-bottom:2px solid #000;padding-bottom:10px;}
  .meta{display:flex;justify-content:space-between;margin:20px 0;}
  .meta p{margin:4px 0;font-size:14px;}
  .pono{font-size:16px;font-weight:bold;}
  table{width:100%;border-collapse:collapse;margin-top:20px;}
  th,td{border:1px solid #000;padding:8px 12px;font-size:14px;}
  th{background:#eee;}
  td.n{text-align:right;white-space:nowrap;}
  @media print{button{display:none;}}
</style></head><body>
<h1>発 注 書</h1>
<div class="meta">
  <div>
    <p><strong>${esc(o.vendorName || '')} 御中</strong></p>
    ${sup?.fax ? `<p>FAX: ${esc(sup.fax)}</p>` : ''}
    ${sup?.phone ? `<p>TEL: ${esc(sup.phone)}</p>` : ''}
  </div>
  <div style="text-align:right;">
    <p class="pono">部品発注番号: ${esc(o.poNo || '-')}</p>
    <p>発注日: ${esc(o.orderDate || '')}</p>
    <p>${esc(companyName)}</p>
    ${o.orderedBy ? `<p>担当: ${esc(o.orderedBy)}</p>` : ''}
  </div>
</div>
<p style="font-size:13px;">請求書・納品書には、上の部品発注番号をご記入ください。</p>
<table>
  <thead><tr><th style="width:40px;">No.</th><th>品名・規格</th><th style="width:130px;">数量</th><th style="width:160px;">当社部品番号</th></tr></thead>
  <tbody>
    ${(o.lines || []).map((l, i) => `<tr>
      <td class="n">${i + 1}</td>
      <td>${esc(l.description || l.itemName || '')}${l.description && l.itemName && l.description !== l.itemName ? `<br><span style="font-size:12px;color:#555;">${esc(l.itemName)}</span>` : ''}${l.drawingRev ? `<br><span style="font-size:12px;color:#555;">図面 ${esc(l.drawingRev)}</span>` : ''}</td>
      <td class="n">${fmt(l.qty)} ${esc(l.unit || '')}</td>
      <td>${l.partCode ? esc(l.partCode) : ''}</td>
    </tr>`).join('')}
  </tbody>
</table>
<p style="margin-top:20px;">希望納期: ${o.expectedDate ? esc(o.expectedDate) : '&nbsp;&nbsp;&nbsp;&nbsp;年&nbsp;&nbsp;月&nbsp;&nbsp;日'}</p>
${o.memo ? `<p>備考: ${esc(o.memo).replace(/\n/g, '<br>')}</p>` : ''}
<br><button onclick="window.print()" style="padding:8px 20px;font-size:14px;cursor:pointer;">🖨️ 印刷</button>
</body></html>`);
      w.document.close();
    },

    // ─────────────────────────────────────────────
    // 注文の入力（新規・編集・前回と同じで発注）
    // ─────────────────────────────────────────────

    /**
     * @param {object|null} draft - 初期値（「この内容で発注」や発注推奨から）
     * @param {string|null} editId - 既存の注文を開くとき
     */
    async openPurchaseOrderModal(draft = null, editId = null, opts = {}) {
      const [items, orders, suppliers, parts] = await Promise.all([
        this._pm().getItems(), this._pm().getOrders(), this.db.getAll('suppliers'), this.db.getAll('parts')
      ]);
      const editing = editId ? orders.find(o => o.id === editId) : null;
      if (editId && !editing) { this.showAlert('注文が見つかりません', 'error'); return; }
      const o = editing ? structuredClone(editing) : {
        orderDate: PurchaseManager.today(), orderedBy: this._userName(), vendorName: '', method: '',
        currency: 'JPY', fxRate: 1, lines: [], attachments: [], ...(draft || {})
      };
      if (!o.orderedBy) o.orderedBy = this._userName();
      if (!o.lines?.length) o.lines = [{}];
      this._poDraft = { order: o, items, newFiles: [] };

      const lastRate = (() => {
        const f = orders.filter(x => x.currency && x.currency !== 'JPY' && PurchaseManager.rateOf(x) > 0)
          .sort((a, b) => String(b.orderDate).localeCompare(String(a.orderDate)))[0];
        return f ? PurchaseManager.rateOf(f) : '';
      })();
      if (o.currency !== 'JPY' && !(num(o.fxRate) > 0) && !(num(o.paidJPY) > 0)) o.fxRate = lastRate;

      const partCodes = [...new Set(parts.map(p => p.partCode).filter(Boolean))].sort();
      const title = editing ? '発注を開く' : (o.copiedFrom ? '前回と同じ内容で発注' : '発注を記録');
      const overlay = this._poOverlay('po-order-modal', `
        <div class="modal po-modal-wide">
          <div class="modal-header">
            <h2 class="modal-title">📦 ${title}</h2>
            <button class="modal-close" data-close>&times;</button>
          </div>
          ${editing ? `<div class="po-muted" style="margin-bottom:8px;">${o.poNo ? `部品発注番号: <b>${esc(o.poNo)}</b>　` : ''}状態: ${orderBadge(o)}　作成: ${esc(o.createdBy || '-')}　最終更新: ${esc(o.updatedBy || '-')}</div>` : '<div class="po-muted" style="margin-bottom:8px;">部品発注番号は、保存したときに付きます。</div>'}
          ${editing && (editing.lines || []).some(l => (l.receipts || []).length || l.closed) ? `<div class="po-note">到着・打ち切りの記録: ${(editing.lines || []).filter(l => (l.receipts || []).length || l.closed).map(l => `${esc(l.itemName || '')}${lineProgress(editing, l) || ` <span class="po-muted">（到着 ${num(PurchaseManager.receivedOf(editing, l)).toLocaleString('ja-JP')}）</span>`}${l.closed ? ` <span class="po-muted">${esc(l.closed.date)} ${esc(l.closed.by)}「${esc(l.closed.reason)}」</span>` : ''}`).join('、')}</div>` : ''}
          ${o.copiedFrom ? '<div class="po-note">前回の注文から、購入先・品目・数量・単価・添付をコピーしました。今回の内容に合わせて直してください。</div>' : ''}
          <datalist id="po-vendors">${PurchaseManager.vendorNames(suppliers, orders).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
          <datalist id="po-items">${items.map(i => `<option value="${esc(i.name)}">${esc(i.kind)}</option>`).join('')}</datalist>
          <datalist id="po-parts">${partCodes.map(c => `<option value="${esc(c)}">`).join('')}</datalist>

          <div class="po-grid">
            <label>発注日<input type="date" id="po-date" class="form-input" value="${esc(o.orderDate || '')}" /></label>
            <label>発注者<input type="text" id="po-by" class="form-input" value="${esc(o.orderedBy || '')}" /></label>
            <label class="po-span2">購入先（必須）<input type="text" id="po-vendor" class="form-input" list="po-vendors" value="${esc(o.vendorName || '')}" placeholder="通販サイト名・外注先名（未登録でも入力できます）" /></label>
            <label>発注方法<select id="po-method" class="form-input">
              <option value="">-</option>${PURCHASE_METHODS.map(m => `<option${o.method === m ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
            <label>相手の注文番号<input type="text" id="po-vno" class="form-input" value="${esc(o.vendorOrderNo || '')}" placeholder="アリババの注文番号など" /></label>
            <label>納期予定<input type="date" id="po-expected" class="form-input" value="${esc(o.expectedDate || '')}" /></label>
            <label>通貨<select id="po-currency" class="form-input">${PURCHASE_CURRENCIES.map(c => `<option${o.currency === c ? ' selected' : ''}>${c}</option>`).join('')}</select></label>
          </div>

          <div id="po-fx" class="po-fx">
            <div class="po-grid">
              <label>支払った額（外貨）<input type="number" step="any" id="po-paid-foreign" class="form-input" value="${esc(o.paidForeign ?? '')}" placeholder="送料なども含めて実際に払った額" /></label>
              <label>支払った額（円）<input type="number" step="any" id="po-paid-jpy" class="form-input" value="${esc(o.paidJPY ?? '')}" placeholder="カード明細などの円の額" /></label>
              <label>為替レート（1外貨＝円）<input type="number" step="any" id="po-rate" class="form-input" value="${esc(o.fxRate ?? '')}" /></label>
              <div id="po-rate-note" class="po-muted" style="align-self:end;"></div>
            </div>
          </div>

          <h3 class="po-h3">品目 <span class="po-muted">単価は税抜</span></h3>
          <div id="po-lines"></div>
          <button class="btn btn-sm btn-secondary" id="po-add-line">＋ 品目を追加</button>

          <div class="po-grid" style="margin-top:var(--spacing-md);">
            <label>送料（参考）<input type="number" step="any" id="po-shipping" class="form-input" value="${esc(o.shipping ?? '')}" placeholder="価格の比較には使いません" /></label>
            <label class="po-span3">メモ<textarea id="po-memo" class="form-textarea" rows="2">${esc(o.memo || '')}</textarea></label>
          </div>

          <h3 class="po-h3">添付 <span class="po-muted">送った図面・見積書・注文書など</span></h3>
          <div id="po-attach-list"></div>
          ${this.db.canUploadFiles
            ? `<label class="po-drop" id="po-drop"><input type="file" id="po-files" multiple hidden />ここにファイルをドラッグ、またはクリックして選ぶ</label>`
            : '<div class="po-muted">（ファイルの添付は SharePoint 保存のときだけ使えます）</div>'}
          <div id="po-total" class="po-total"></div>

          <div style="margin-top:var(--spacing-md);display:flex;gap:8px;justify-content:space-between;flex-wrap:wrap;">
            <div>${editing && editing.status !== PURCHASE_STATUS.CANCELED ? `<button class="btn btn-danger" id="po-delete">この注文を削除</button>` : ''}</div>
            <div style="display:flex;gap:8px;">
              <button class="btn btn-secondary" data-close>やめる</button>
              ${editing && !editing.historyOnly && (editing.status || PURCHASE_STATUS.ORDERED) === PURCHASE_STATUS.ORDERED ? `<button class="btn btn-secondary" id="po-save-arrive">保存して到着へ</button>` : ''}
              <button class="btn btn-primary" id="po-save">保存</button>
            </div>
          </div>
        </div>`);

      const q = (s) => overlay.querySelector(s);
      const itemByName = new Map(items.map(i => [PurchaseManager.nameKey(i.name), i]));
      const lastLineOf = (itemId) => {
        let best = null;
        for (const x of orders) for (const l of x.lines || []) {
          if (l.itemId === itemId && (!best || String(x.orderDate) > String(best.o.orderDate))) best = { o: x, l };
        }
        return best?.l || null;
      };

      const readLines = () => [...overlay.querySelectorAll('.po-line')].map(row => {
        const g = (n) => row.querySelector(`[data-f="${n}"]`)?.value ?? '';
        return {
          lineId: row.dataset.lineId || '', itemId: row.dataset.itemId || '', stockAdded: row.dataset.stockAdded === '1',
          itemName: g('itemName'), itemKind: g('itemKind'), description: g('description'), url: g('url'),
          qty: g('qty'), unit: g('unit'), unitPrice: g('unitPrice'), partCode: g('partCode'), yield: g('yield'), drawingRev: g('drawingRev')
        };
      });
      const readOrder = () => ({
        ...o,
        orderDate: q('#po-date').value, orderedBy: q('#po-by').value.trim(), vendorName: q('#po-vendor').value.trim(),
        method: q('#po-method').value, vendorOrderNo: q('#po-vno').value.trim(), expectedDate: q('#po-expected').value,
        currency: q('#po-currency').value, paidForeign: q('#po-paid-foreign').value, paidJPY: q('#po-paid-jpy').value,
        fxRate: q('#po-rate').value, shipping: q('#po-shipping').value, memo: q('#po-memo').value,
        lines: readLines(), attachments: this._poDraft.order.attachments || []
      });

      const lineHtml = (l) => `
        <div class="po-line" data-line-id="${esc(l.lineId || '')}" data-item-id="${esc(l.itemId || '')}" data-stock-added="${l.stockAdded ? '1' : ''}">
          <div class="po-line-grid">
            <label>購入品（必須）<input type="text" class="form-input" data-f="itemName" list="po-items" value="${esc(l.itemName || '')}" placeholder="例: 真鍮パイプ φ14/φ12×2.0m ／ 図番○○ の加工品" /></label>
            <label>種類<select class="form-input" data-f="itemKind">${PURCHASE_KINDS.map(k => `<option${(l.itemKind || '材料') === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
            <label>数量<input type="number" step="any" class="form-input" data-f="qty" value="${esc(l.qty ?? '')}" /></label>
            <label>単位<input type="text" class="form-input" data-f="unit" value="${esc(l.unit || '')}" placeholder="本・個" /></label>
            <label>単価（税抜）<input type="number" step="any" class="form-input" data-f="unitPrice" value="${esc(l.unitPrice ?? '')}" /></label>
            <div class="po-jpy-cell"><span class="po-jpy" data-jpy></span><button class="btn btn-sm btn-danger po-remove" title="この品目を消す">×</button></div>
            <label>注文時の表記・品番<input type="text" class="form-input" data-f="description" value="${esc(l.description || '')}" placeholder="相手に伝えた名前・規格・商品コード" /></label>
            <label class="po-span2">URL<span class="po-url-row"><input type="url" class="form-input" data-f="url" value="${esc(l.url || '')}" placeholder="通販の商品ページなど" /><button type="button" class="btn btn-sm btn-secondary po-open-url" title="このURLを新しいタブで開く"${isUrl(l.url) ? '' : ' disabled'}>開く ↗</button></span></label>
            <label>在庫に足す部品<input type="text" class="form-input" data-f="partCode" list="po-parts" value="${esc(l.partCode || '')}" placeholder="部品番号" /></label>
            <label>部品換算<input type="number" step="any" class="form-input" data-f="yield" value="${esc(l.yield ?? 1)}" title="1単位で部品何個分か（材料の取れ数）" /></label>
            <label>図面の版（改訂日）<input type="date" class="form-input" data-f="drawingRev" value="${esc(l.drawingRev || '')}" /></label>
          </div>
        </div>`;

      const renderLines = (lines) => {
        q('#po-lines').innerHTML = lines.map(lineHtml).join('');
        wireLines();
        recalc();
      };
      const wireLines = () => {
        overlay.querySelectorAll('.po-line').forEach(row => {
          row.querySelector('.po-remove').onclick = () => {
            const ls = readLines();
            const idx = [...overlay.querySelectorAll('.po-line')].indexOf(row);
            ls.splice(idx, 1);
            renderLines(ls.length ? ls : [{}]);
          };
          const nameInput = row.querySelector('[data-f="itemName"]');
          nameInput.onchange = () => {
            const it = itemByName.get(PurchaseManager.nameKey(nameInput.value));
            row.dataset.itemId = it ? it.id : '';
            if (!it) return;
            // 既存の購入品なら、種類と前回の明細の内容を空欄に入れる
            row.querySelector('[data-f="itemKind"]').value = it.kind;
            const last = lastLineOf(it.id);
            const fill = (f, v) => { const el = row.querySelector(`[data-f="${f}"]`); if (el && !el.value && v != null && v !== '') el.value = v; };
            fill('unit', last?.unit || it.unit);
            if (last) {
              fill('description', last.description); fill('url', last.url); fill('partCode', last.partCode);
              const y = row.querySelector('[data-f="yield"]'); if (y && (!y.value || y.value === '1') && num(last.yield) > 1) y.value = last.yield;
              fill('drawingRev', last.drawingRev);
            }
            recalc();
          };
          row.querySelectorAll('input,select').forEach(el => el.addEventListener('input', recalc));
          // URL の「開く」ボタン（URL が入っているときだけ押せる）
          const urlInput = row.querySelector('[data-f="url"]');
          const openBtn = row.querySelector('.po-open-url');
          urlInput.addEventListener('input', () => { openBtn.disabled = !isUrl(urlInput.value); });
          openBtn.onclick = (e) => {
            e.preventDefault();
            if (isUrl(urlInput.value)) window.open(urlInput.value.trim(), '_blank', 'noopener,noreferrer');
          };
        });
      };

      const recalc = () => {
        const cur = q('#po-currency').value;
        const fx = q('#po-fx');
        fx.style.display = cur === 'JPY' ? 'none' : '';
        const draftOrder = readOrder();
        const rate = PurchaseManager.rateOf(draftOrder);
        const paidJ = num(q('#po-paid-jpy').value), paidF = num(q('#po-paid-foreign').value);
        q('#po-rate').readOnly = cur !== 'JPY' && paidJ > 0 && paidF > 0;
        if (cur !== 'JPY') {
          if (paidJ > 0 && paidF > 0) q('#po-rate').value = Math.round(rate * 10000) / 10000;
          q('#po-rate-note').textContent = paidJ > 0 && paidF > 0
            ? '支払った円 ÷ 外貨 で計算しました'
            : '支払額が分かったら両方入れると、レートを逆算します（今は前回のレートを仮に使っています）';
        }
        overlay.querySelectorAll('.po-line').forEach((row, i) => {
          const l = draftOrder.lines[i];
          const jpy = PurchaseManager.unitPriceJPY(draftOrder, l);
          row.querySelector('[data-jpy]').textContent = cur !== 'JPY' && jpy != null ? `≒ ${yen(jpy)}` : '';
        });
        const total = PurchaseManager.goodsTotal(draftOrder);
        q('#po-total').innerHTML = total > 0
          ? `品目の合計（税抜）: <b>${money(total, cur)}</b>${cur !== 'JPY' && rate > 0 ? `（≒ ${yen(total * rate)}）` : ''}`
          : '';
      };

      const renderAttachments = () => {
        const atts = this._poDraft.order.attachments || [];
        const files = this._poDraft.newFiles;
        q('#po-attach-list').innerHTML = [
          ...atts.map((a, i) => `<div class="po-att"><a href="${esc(a.webUrl)}" target="_blank" rel="noopener" class="po-file">📎 ${esc(a.name)}</a>${a.fromOrderId ? ' <span class="po-muted">前回の注文から</span>' : ''} <button class="btn btn-sm btn-secondary" data-rm-att="${i}">外す</button></div>`),
          ...files.map((f, i) => `<div class="po-att">🆕 ${esc(f.name)} <span class="po-muted">保存すると SharePoint に保存されます</span> <button class="btn btn-sm btn-secondary" data-rm-file="${i}">外す</button></div>`)
        ].join('') || '<div class="po-muted">添付はありません</div>';
        overlay.querySelectorAll('[data-rm-att]').forEach(b => b.onclick = () => { atts.splice(+b.dataset.rmAtt, 1); renderAttachments(); });
        overlay.querySelectorAll('[data-rm-file]').forEach(b => b.onclick = () => { files.splice(+b.dataset.rmFile, 1); renderAttachments(); });
      };

      renderLines(o.lines);
      renderAttachments();
      ['#po-currency', '#po-paid-jpy', '#po-paid-foreign', '#po-rate'].forEach(s => q(s).addEventListener('input', recalc));
      q('#po-add-line').onclick = () => renderLines([...readLines(), {}]);
      const fileInput = q('#po-files');
      if (fileInput) {
        fileInput.onchange = () => { this._poDraft.newFiles.push(...fileInput.files); fileInput.value = ''; renderAttachments(); };
        const drop = q('#po-drop');
        drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('over'));
        drop.addEventListener('drop', e => {
          e.preventDefault(); drop.classList.remove('over');
          this._poDraft.newFiles.push(...e.dataTransfer.files); renderAttachments();
        });
      }

      const save = async (thenArrive) => {
        const data = readOrder();
        const lines = data.lines.filter(l => l.itemName.trim() || l.itemId);
        const errs = [];
        if (!data.vendorName) errs.push('購入先を入れてください');
        if (!data.orderDate) errs.push('発注日を入れてください');
        if (!lines.length) errs.push('品目を1つ以上入れてください');
        lines.forEach((l, i) => { if (!(num(l.qty) > 0)) errs.push(`品目${i + 1}: 数量を入れてください`); });
        if (errs.length) { this.showAlert(errs.join('<br>'), 'error'); return; }
        data.lines = lines;
        const sup = suppliers.find(s => s.supplierName === data.vendorName);
        data.vendorCode = sup ? sup.supplierCode : '';
        data.id = data.id || PurchaseManager.newId('PO');
        // 発注書を開く窓は、クリックの直後に開いておく（保存を待つとブロックされることがある）
        const printWin = opts.after?.type === 'print' ? window.open('', '_blank') : null;
        const btns = overlay.querySelectorAll('#po-save,#po-save-arrive');
        btns.forEach(b => { b.disabled = true; });
        try {
          if (this._poDraft.newFiles.length) {
            q('#po-total').innerHTML = '添付を保存しています…';
            const up = await this._pm().uploadAttachments(data.id, this._poDraft.newFiles, this._userName());
            data.attachments = [...(data.attachments || []), ...up];
          }
          delete data.copiedFrom;
          const saved = await this._pm().saveOrder(data, items, this._userName());
          overlay.remove();
          this.showAlert((editing ? '発注を更新しました' : '発注を記録しました') + (saved.poNo ? `（部品発注番号 ${esc(saved.poNo)}）` : ''));
          if (opts.after?.type === 'print') await this.printPurchaseOrder(saved.id, printWin);
          if (opts.after?.type === 'mail') this._openMailOrder(opts.after.item, opts.after.supplier, opts.after.qty, saved.orderDate || PurchaseManager.today(), saved.poNo);
          if (thenArrive) { await this.openArriveModal(data.id); return; }
          // 新しく記録した注文は「発注残」に出るので、そのタブを開く
          if (!editing) this._orderSubTab = 'pending';
          await this.loadOrder();
        } catch (err) {
          console.error(err);
          printWin?.close();
          btns.forEach(b => { b.disabled = false; });
          recalc();
          this.showAlert('保存に失敗しました: ' + esc(err.message), 'error');
        }
      };
      q('#po-save').onclick = () => save(false);
      q('#po-save-arrive')?.addEventListener('click', () => save(true));
      q('#po-delete')?.addEventListener('click', async () => {
        const added = (editing.lines || []).some(l => l.stockAdded && l.partCode);
        if (!confirm(`この注文を削除しますか？${added ? '\n（到着で足した在庫は元に戻りません。必要なら在庫画面で直してください）' : ''}`)) return;
        await this._pm().deleteOrder(editing.id, this._userName());
        overlay.remove();
        this.showAlert('注文を削除しました');
        await this.loadOrder();
      });
    },

    /** 発注推奨の行から、新しい発注の下書きを開く（前回その部品で頼んだ内容があれば引き継ぐ） */
    async openPurchaseOrderFromRecommendation(item, orderQty, opts = {}) {
      const orders = await this._pm().getOrders();
      const last = PurchaseManager.lastLineForPart(orders, item.partCode);
      if (last) {
        const draft = PurchaseManager.draftFrom(last.order, [last.line.lineId]);
        if (orderQty) draft.lines[0].qty = orderQty;
        this.openPurchaseOrderModal(draft, null, opts);
        return;
      }
      const mat = typeof getMaterialLabel === 'function' ? getMaterialLabel(item) : '';
      this.openPurchaseOrderModal({
        vendorName: item.supplier?.supplierName || item.supplierName || '',
        method: { 'メール外注': 'メール', '通販': '通販', '電話・FAX': 'FAX' }[item.orderMethod] || '',
        memo: item.materialMemo || '',
        lines: [{
          itemName: mat || [item.partCode, item.partName].filter(Boolean).join(' '),
          itemKind: mat ? '材料' : '市販品',
          description: mat ? `${item.partName}用 ${mat}` : (item.partName || ''),
          url: /^https?:/i.test(item.orderLink || '') ? item.orderLink : '',
          qty: orderQty, unit: item.materialUnit || '個', partCode: item.partCode,
          yield: item.materialYield > 0 ? item.materialYield : 1
        }]
      }, null, opts);
    },

    /** 画面に重ねる窓を作る（閉じるボタン・外側クリックで閉じる） */
    _poOverlay(id, html) {
      document.getElementById(id)?.remove();
      const overlay = document.createElement('div');
      overlay.id = id;
      overlay.className = 'modal-overlay active';
      overlay.innerHTML = html;
      document.body.appendChild(overlay);
      // 入力中の窓（注文の入力）は、外側を誤ってクリックしても閉じないようにする
      const typing = id === 'po-order-modal';
      overlay.addEventListener('click', (e) => {
        if ((!typing && e.target === overlay) || e.target.closest('[data-close]')) overlay.remove();
      });
      return overlay;
    }
  });
})();

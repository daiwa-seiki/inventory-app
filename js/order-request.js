/**
 * 発注依頼（改修③）
 *
 *  - 在庫管理（現場の入口）で部品にチェックを付け、まとめて「発注依頼」を出す
 *    まだ数えていない部品は、箱を見て「ある・少ない・ない」を選べば依頼できる（数は任意）
 *    依頼中・発注済の分がある部品は、二重依頼の警告を出す
 *  - 状態: 依頼中 → 承認 → 発注済 → 到着済（差戻しは、依頼した人が再依頼か取消）
 *  - 承認は承認者。承認後、EC（通販）以外は発注者、ECはECの発注者が発注する
 *  - 担当者（承認者・発注者・ECの発注者）の名前は設定データ（appSettings: orderRoles）に保存し、コードには書かない
 *    担当者が決まっていれば、それ以外の人には「発注管理」を出さない
 *
 * UIManager に機能を足す形（Object.assign）。計算と保存は PurchaseManager。
 */

(function () {
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (Number(n) || 0).toLocaleString('ja-JP');
  const S = REQUEST_STATUS;
  const ACTIVE = [S.REQUESTED, S.APPROVED];
  const names = (text) => String(text || '').split(/[\n,、]/).map(x => x.trim()).filter(Boolean);
  const when = (t) => (t ? ModelUtils.formatDateTime(t) : '-');

  Object.assign(UIManager.prototype, {

    // ─────────────────────────────────────────────
    // 担当者（承認者・発注者・ECの発注者）
    // ─────────────────────────────────────────────

    async _getOrderRoles() {
      const rec = await this.db.get('appSettings', 'orderRoles');
      const v = rec?.value || {};
      const roles = {
        approvers: Array.isArray(v.approvers) ? v.approvers : [],
        orderers: Array.isArray(v.orderers) ? v.orderers : [],
        ecOrderers: Array.isArray(v.ecOrderers) ? v.ecOrderers : []
      };
      roles.configured = roles.approvers.length + roles.orderers.length + roles.ecOrderers.length > 0;
      return roles;
    },

    /** 今サインインしている人ができること（担当者が決まっていなければ全員なんでもできる） */
    _myRole(roles) {
      const me = this.db.userName || '';
      if (!roles.configured) return { approver: true, orderer: true, ecOrderer: true, office: true, configured: false };
      const approver = roles.approvers.includes(me);
      const orderer = roles.orderers.includes(me);
      const ecOrderer = roles.ecOrderers.includes(me);
      return { approver, orderer, ecOrderer, office: approver || orderer || ecOrderer, configured: true };
    },

    /** 担当者が決まっていれば、担当者以外には「発注管理」を出さない */
    async refreshRoleUI() {
      try {
        const role = this._myRole(await this._getOrderRoles());
        const tab = document.querySelector('.nav-tab[data-screen="order"]');
        if (tab) tab.style.display = role.office ? '' : 'none';
        this._officeRole = role;
        if (!role.office && document.getElementById('order-screen')?.classList.contains('active')) {
          document.querySelector('.nav-tab[data-screen="inventory"]')?.click();
        }
      } catch (e) {
        console.error('担当者の設定の読み込みに失敗:', e);
      }
    },

    async showOrderRolesDialog() {
      const roles = await this._getOrderRoles();
      const role = this._myRole(roles);
      if (roles.configured && !role.approver) {
        this.showAlert('担当者の設定は、承認者だけが変えられます', 'error');
        return;
      }
      const me = this.db.userName || '';
      document.getElementById('rq-roles')?.remove();
      const overlay = document.createElement('div');
      overlay.id = 'rq-roles';
      overlay.className = 'modal-overlay active';
      const area = (id, label, list, hint) => `
        <div class="form-group">
          <label class="form-label">${label}</label>
          <textarea id="${id}" class="form-input" rows="2" placeholder="1行に1人">${esc(list.join('\n'))}</textarea>
          <div class="form-hint">${hint}</div>
        </div>`;
      overlay.innerHTML = `
        <div class="modal" style="max-width: 520px;">
          <div class="modal-header">
            <h2 class="modal-title">⚙ 発注の担当者</h2>
            <button class="modal-close" data-close>&times;</button>
          </div>
          <div class="form-hint" style="margin-bottom: var(--spacing-md);">
            名前は Microsoft 365 の表示名で入れてください（今サインインしている人: <b>${esc(me || '（名前を取得できません）')}</b>）。
            ここに入れた人だけに「発注管理」が表示されます。名前は社内の SharePoint に保存されます。
          </div>
          ${area('rq-approvers', '承認者', roles.approvers, '発注依頼を承認・差戻しする人')}
          ${area('rq-orderers', '発注者（EC以外）', roles.orderers, '承認された依頼のうち、EC（通販）以外を発注する人')}
          ${area('rq-ec', '発注者（EC）', roles.ecOrderers, '承認された依頼のうち、EC（通販）を発注する人')}
          <button class="btn btn-primary" id="rq-roles-save" style="width: 100%;">保存</button>
        </div>`;
      document.body.appendChild(overlay);
      const close = () => overlay.remove();
      overlay.querySelector('[data-close]').addEventListener('click', close);
      overlay.querySelector('#rq-roles-save').addEventListener('click', async () => {
        const value = {
          approvers: names(overlay.querySelector('#rq-approvers').value),
          orderers: names(overlay.querySelector('#rq-orderers').value),
          ecOrderers: names(overlay.querySelector('#rq-ec').value)
        };
        const any = value.approvers.length + value.orderers.length + value.ecOrderers.length > 0;
        if (any && !value.approvers.length) { this.showAlert('承認者を1人以上入れてください', 'error'); return; }
        if (any && me && !value.approvers.includes(me) && !value.orderers.includes(me) && !value.ecOrderers.includes(me) &&
          !confirm('自分の名前が入っていないため、保存すると自分には「発注管理」が表示されなくなります。保存しますか？')) return;
        try {
          await this.db.put('appSettings', { key: 'orderRoles', value });
          this.showAlert('発注の担当者を保存しました');
          close();
          await this.refreshRoleUI();
          if (this._officeRole?.office) await this.loadOrder();
        } catch (e) {
          this.showAlert('保存に失敗しました: ' + esc(e.message), 'error');
        }
      });
    },

    // ─────────────────────────────────────────────
    // 在庫管理から発注依頼を出す
    // ─────────────────────────────────────────────

    /** 在庫管理の製品の中で、チェックした部品をまとめて依頼する */
    requestCheckedParts(productCode) {
      const body = document.getElementById(`accordion-${productCode}`);
      const codes = [...(body?.querySelectorAll('.rq-check:checked') || [])].map(x => x.dataset.partCode);
      if (!codes.length) { this.showAlert('依頼する部品にチェックを付けてください', 'error'); return; }
      this.showRequestDialog(productCode, codes);
    },

    async showRequestDialog(productCode, partCodes) {
      const product = (this._inventoryData || []).find(p => p.productCode === productCode);
      if (!product) return;
      const rows = [];
      for (const code of [...new Set(partCodes)]) {
        const i = product.items.find(x => x.partCode === code);
        if (i) rows.push(i);
      }
      if (!rows.length) return;

      document.getElementById('rq-dialog')?.remove();
      const overlay = document.createElement('div');
      overlay.id = 'rq-dialog';
      overlay.className = 'modal-overlay active';
      overlay.innerHTML = `
        <div class="modal rq-modal">
          <div class="modal-header">
            <h2 class="modal-title">📝 発注依頼</h2>
            <button class="modal-close" data-close>&times;</button>
          </div>
          <div style="margin-bottom: var(--spacing-sm); font-weight: 600;">${esc(product.productCode)} - ${esc(product.productName)}</div>
          <div class="form-hint" style="margin-bottom: var(--spacing-md);">
            欲しい数が分かれば入れてください（空欄でも依頼できます）。まだ数えていない部品は、箱を見て「ある・少ない・ない」を選んでください。
          </div>
          <div class="table-container rq-table-wrap">
            <table class="data-table rq-table">
              <thead><tr><th>部品</th><th>残り</th><th class="num">今後必要</th><th class="num">発注残</th><th>判定</th><th>箱の状態</th><th>欲しい数</th></tr></thead>
              <tbody>
                ${rows.map(i => {
                  const dup = (i.requested?.n || 0) > 0 || (i.onOrder || 0) > 0;
                  return `
                  <tr data-part-code="${esc(i.partCode)}" data-counted="${i.count ? '1' : ''}">
                    <td>${esc(i.partCode)}<div class="inv-sub">${esc(i.partName)}</div></td>
                    <td>${i.count ? fmt(i.currentStock) : this._countStatusHtml(null)}</td>
                    <td class="num">${fmt(i.required)}</td>
                    <td class="num">${fmt(i.onOrder)}</td>
                    <td>${this._judgeHtml(i.judge)}</td>
                    <td>
                      <select class="form-input rq-box">
                        <option value="">${i.count ? '（任意）' : '選んでください'}</option>
                        <option>ある</option><option>少ない</option><option>ない</option>
                      </select>
                    </td>
                    <td><input type="number" min="1" step="1" inputmode="numeric" class="form-input rq-qty" placeholder="任意" /></td>
                  </tr>
                  ${dup ? `
                  <tr class="rq-dup-row" data-part-code="${esc(i.partCode)}"><td colspan="7">
                    <label class="rq-dup">⚠ この部品は${(i.requested?.n || 0) > 0 ? `依頼中が ${fmt(i.requested.n)}件` : ''}${(i.requested?.n || 0) > 0 && i.onOrder ? '、' : ''}${i.onOrder ? `発注済で未入荷が ${fmt(i.onOrder)}個` : ''}あります。
                      <input type="checkbox" class="rq-dup-ok" /> それでも依頼する</label>
                  </td></tr>` : ''}`;
                }).join('')}
              </tbody>
            </table>
          </div>
          <div class="form-group" style="margin-top: var(--spacing-md);">
            <label class="form-label">ひとこと（任意）</label>
            <input type="text" id="rq-note" class="form-input" placeholder="例: 来週の組立で使う" />
          </div>
          <div style="display: flex; gap: var(--spacing-sm); justify-content: flex-end;">
            <button class="btn btn-secondary" data-close>やめる</button>
            <button class="btn btn-primary" id="rq-send">依頼する（${rows.length}点）</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);
      const close = () => overlay.remove();
      overlay.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));

      overlay.querySelector('#rq-send').addEventListener('click', async () => {
        const entries = [];
        for (const tr of overlay.querySelectorAll('.rq-table tbody tr[data-counted]')) {
          const code = tr.dataset.partCode;
          const box = tr.querySelector('.rq-box').value;
          const qtyRaw = tr.querySelector('.rq-qty').value.trim();
          if (qtyRaw && !/^\d+$/.test(qtyRaw)) { this.showAlert(`${code}: 欲しい数は1以上の整数で入れてください`, 'error'); return; }
          if (!tr.dataset.counted && !box) { this.showAlert(`${code}: まだ数えていない部品です。箱の状態を選んでください`, 'error'); return; }
          const dupRow = overlay.querySelector(`.rq-dup-row[data-part-code="${CSS.escape(code)}"]`);
          if (dupRow && !dupRow.querySelector('.rq-dup-ok').checked) {
            this.showAlert(`${code}: 依頼中・発注済の分があります。重ねて依頼する場合はチェックを付けてください`, 'error'); return;
          }
          entries.push({ item: rows.find(r => r.partCode === code), box, qty: qtyRaw ? Number(qtyRaw) : '' });
        }
        const btn = overlay.querySelector('#rq-send');
        btn.disabled = true;
        try {
          await this._saveRequests(product, entries, overlay.querySelector('#rq-note').value.trim());
          this.showAlert(`${entries.length}点の発注依頼を出しました`, 'success');
          close();
          await this.loadInventory();
        } catch (e) {
          console.error('発注依頼の保存に失敗:', e);
          this.showAlert('依頼に失敗しました: ' + esc(e.message), 'danger');
          btn.disabled = false;
        }
      });
    },

    async _saveRequests(product, entries, note) {
      const [suppliers, parts] = await Promise.all([this.db.getAll('suppliers'), this.db.getAll('parts')]);
      const supMap = new Map(suppliers.map(s => [s.supplierCode, s]));
      const me = StockHistory.currentUserName();
      const now = Date.now();
      const batchId = `RB_${now}`;
      const ops = entries.map(({ item, box, qty }, k) => {
        const part = parts.find(p => p.partCode === item.partCode && p.productCode === product.productCode) ||
          parts.find(p => p.partCode === item.partCode) || item;
        const sup = part.supplierCode ? supMap.get(part.supplierCode) : null;
        const req = {
          id: `RQ_${now}_${String(k + 1).padStart(3, '0')}`, batchId,
          partCode: item.partCode, partName: item.partName,
          productCode: product.productCode, productName: product.productName,
          qty, boxState: box, countedAtRequest: !!item.count,
          stockAtRequest: item.count ? item.currentStock : null,
          note, status: S.REQUESTED, requestedBy: me, requestedAt: now,
          supplierCode: part.supplierCode || '', supplierName: sup?.supplierName || part.supplier || '',
          ec: PurchaseManager.isEC(part, sup), updatedAt: now
        };
        return { op: 'put', store: 'purchaseRequests', data: PurchaseManager.withLog(req, '依頼', me, note) };
      });
      await this.db.batch(ops);
    },

    // ─────────────────────────────────────────────
    // 発注管理の「📝 発注依頼」タブ（承認する人・発注する人の画面）
    // ─────────────────────────────────────────────

    async loadPurchaseRequests(status = this._rqStatus || S.REQUESTED) {
      this._rqStatus = status;
      const container = document.getElementById('order-subtab-content');
      const [all, roles, bulk] = await Promise.all([
        this.db.getAll('purchaseRequests'), this._getOrderRoles(), this.inventoryLogic.getAllInventoryBulk()
      ]);
      const role = this._myRole(roles);
      const nowByPart = new Map();
      for (const i of bulk) if (!nowByPart.has(i.partCode)) nowByPart.set(i.partCode, i);
      const tabs = [S.REQUESTED, S.APPROVED, S.ORDERED, S.ARRIVED, S.RETURNED, S.CANCELED];
      const count = (st) => all.filter(r => r.status === st).length;
      const list = all.filter(r => r.status === status).sort((a, b) => (b.requestedAt || 0) - (a.requestedAt || 0));
      const nextWho = (r) => {
        if (r.status === S.REQUESTED) return roles.approvers.join('・') || '承認者';
        if (r.status === S.APPROVED) return (r.ec ? roles.ecOrderers : roles.orderers).join('・') || (r.ec ? 'ECの発注者' : '発注者');
        if (r.status === S.RETURNED) return r.requestedBy || '依頼した人';
        return '';
      };
      const canApprove = role.approver;
      const canOrder = (r) => r.ec ? role.ecOrderer || !role.configured : role.orderer || !role.configured;
      const label = { [S.APPROVED]: '承認（発注待ち）' };

      container.innerHTML = `
        <div class="po-toolbar" style="flex-wrap: wrap;">
          <div class="rq-tabs">
            ${tabs.map(st => `<button class="ship-customer-tab ${st === status ? 'active' : ''}" data-st="${st}">${label[st] || st}<span class="ship-customer-count">${count(st)}</span></button>`).join('')}
          </div>
          <button class="btn btn-sm btn-secondary" id="rq-roles-btn" style="margin-left: auto;">⚙ 発注の担当者</button>
        </div>
        ${!roles.configured ? '<div class="form-hint" style="margin-bottom: var(--spacing-sm);">「⚙ 発注の担当者」で承認者・発注者を決めると、承認や発注ができる人を分け、ほかの人には発注管理を出さないようにできます。</div>' : ''}
        ${status === S.REQUESTED && canApprove && list.length ? '<div class="rq-bulk"><button class="btn btn-sm btn-primary" id="rq-bulk-approve">選んだ依頼を承認</button></div>' : ''}
        ${status === S.APPROVED && list.length ? '<div class="rq-bulk"><button class="btn btn-sm btn-accent" id="rq-bulk-order">選んだ依頼をまとめて発注</button><span class="form-hint">同じ発注先のものをまとめて1件の注文にできます</span></div>' : ''}
        <div class="table-container">
          <table class="data-table rq-list">
            <thead><tr>
              <th><input type="checkbox" id="rq-all" title="すべて選ぶ" /></th>
              <th>依頼</th><th>部品</th><th>欲しい数・箱</th><th>今の判定</th><th>発注先</th><th>${status === S.RETURNED ? '差戻しの理由' : '次の担当'}</th><th>操作</th>
            </tr></thead>
            <tbody>
              ${list.length === 0 ? '<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">ありません</td></tr>' : list.map(r => {
                const cur = nowByPart.get(r.partCode);
                const ops = [];
                if (r.status === S.REQUESTED && canApprove) ops.push(`<button class="btn btn-sm btn-primary" data-act="approve">承認</button>`, `<button class="btn btn-sm btn-secondary" data-act="return">差戻し</button>`);
                if (r.status === S.APPROVED && canOrder(r)) ops.push(`<button class="btn btn-sm btn-accent" data-act="order">発注する</button>`);
                if (r.status === S.APPROVED && canApprove) ops.push(`<button class="btn btn-sm btn-secondary" data-act="return">差戻し</button>`);
                if (r.status === S.RETURNED) ops.push(`<button class="btn btn-sm btn-primary" data-act="resend">再依頼</button>`);
                if ([S.REQUESTED, S.RETURNED, S.APPROVED].includes(r.status)) ops.push(`<button class="btn btn-sm btn-danger" data-act="cancel">取消</button>`);
                if (r.orderId) ops.push(`<button class="btn btn-sm btn-secondary" data-act="open-order">注文を開く</button>`);
                return `
                <tr data-id="${esc(r.id)}">
                  <td><input type="checkbox" class="rq-row-check" /></td>
                  <td style="white-space:nowrap;">${when(r.requestedAt)}<div class="inv-sub">${esc(r.requestedBy || '-')}</div></td>
                  <td>${esc(r.partCode)}<div class="inv-sub">${esc(r.partName)}（${esc(r.productCode)}）</div></td>
                  <td>${r.qty ? `${fmt(r.qty)}個` : '<span class="po-muted">数の指定なし</span>'}${r.boxState ? `<div class="inv-sub">箱: ${esc(r.boxState)}</div>` : ''}${r.note ? `<div class="inv-sub">${esc(r.note)}</div>` : ''}</td>
                  <td>${cur ? this._judgeHtml(cur.judge) : '-'}${cur ? `<div class="inv-sub">今後必要 ${fmt(cur.required)}・発注残 ${fmt(cur.onOrder)}</div>` : ''}</td>
                  <td>${esc(r.supplierName || '未設定')}${r.ec ? ' <span class="rq-ec">EC</span>' : ''}</td>
                  <td>${r.status === S.RETURNED ? esc(r.returnReason || '-') : esc(nextWho(r))}</td>
                  <td class="rq-ops">${ops.join(' ')}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;

      container.querySelectorAll('.rq-tabs [data-st]').forEach(b => b.addEventListener('click', () => this.loadPurchaseRequests(b.dataset.st)));
      container.querySelector('#rq-roles-btn').addEventListener('click', () => this.showOrderRolesDialog());
      container.querySelector('#rq-all')?.addEventListener('change', (e) => container.querySelectorAll('.rq-row-check').forEach(x => { x.checked = e.target.checked; }));
      const checkedIds = () => [...container.querySelectorAll('.rq-row-check:checked')].map(x => x.closest('tr').dataset.id);
      container.querySelector('#rq-bulk-approve')?.addEventListener('click', () => this._changeRequests(checkedIds(), 'approve'));
      container.querySelector('#rq-bulk-order')?.addEventListener('click', () => this._orderFromRequests(checkedIds()));
      container.querySelectorAll('.rq-ops [data-act]').forEach(b => b.addEventListener('click', async () => {
        const id = b.closest('tr').dataset.id;
        const act = b.dataset.act;
        if (act === 'order') return this._orderFromRequests([id]);
        if (act === 'open-order') { const r = all.find(x => x.id === id); return this.openPurchaseOrderModal(null, r.orderId); }
        return this._changeRequests([id], act);
      }));
    },

    /** 承認・差戻し・再依頼・取消 */
    async _changeRequests(ids, act) {
      if (!ids.length) { this.showAlert('依頼を選んでください', 'error'); return; }
      let reason = '';
      if (act === 'return') {
        reason = prompt('差戻しの理由（依頼した人に見えます）');
        if (reason === null) return;
        reason = reason.trim();
        if (!reason) { this.showAlert('差戻しの理由を入れてください', 'error'); return; }
      }
      if (act === 'cancel' && !confirm(`${ids.length}件の依頼を取り消しますか？`)) return;
      const me = StockHistory.currentUserName();
      const now = Date.now();
      const all = await this.db.getAll('purchaseRequests');
      const ops = [];
      for (const r of all.filter(x => ids.includes(x.id))) {
        let next = null;
        if (act === 'approve' && r.status === S.REQUESTED) next = { status: S.APPROVED, approvedBy: me, approvedAt: now };
        if (act === 'return' && [S.REQUESTED, S.APPROVED].includes(r.status)) next = { status: S.RETURNED, returnedBy: me, returnedAt: now, returnReason: reason };
        if (act === 'resend' && r.status === S.RETURNED) next = { status: S.REQUESTED, requestedAt: now };
        if (act === 'cancel' && [S.REQUESTED, S.APPROVED, S.RETURNED].includes(r.status)) next = { status: S.CANCELED, canceledBy: me, canceledAt: now };
        if (!next) continue;
        const action = { approve: '承認', return: '差戻し', resend: '再依頼', cancel: '取消' }[act];
        ops.push({ op: 'put', store: 'purchaseRequests', data: PurchaseManager.withLog({ ...r, ...next, updatedAt: now }, action, me, reason) });
      }
      if (!ops.length) { this.showAlert('変えられる依頼がありませんでした', 'error'); return; }
      await this.db.batch(ops);
      this.showAlert(`${ops.length}件を${{ approve: '承認', return: '差戻し', resend: '再依頼', cancel: '取消' }[act]}しました`);
      await this.loadPurchaseRequests();
    },

    /** 承認済みの依頼から注文を作る（同じ発注先のものは1件の注文にまとめる） */
    async _orderFromRequests(ids) {
      if (!ids.length) { this.showAlert('依頼を選んでください', 'error'); return; }
      const [all, parts, orders, roles] = await Promise.all([
        this.db.getAll('purchaseRequests'), this.db.getAll('parts'), this._pm().getOrders(), this._getOrderRoles()
      ]);
      const role = this._myRole(roles);
      const reqs = all.filter(r => ids.includes(r.id) && r.status === S.APPROVED);
      if (!reqs.length) { this.showAlert('承認済みの依頼を選んでください', 'error'); return; }
      const notMine = reqs.filter(r => role.configured && !(r.ec ? role.ecOrderer : role.orderer));
      if (notMine.length) { this.showAlert(`${notMine.length}件は${notMine[0].ec ? 'EC' : 'EC以外'}の発注者が発注する依頼です`, 'error'); return; }
      const vendors = new Set(reqs.map(r => r.supplierName || ''));
      if (vendors.size > 1) { this.showAlert('発注先がちがう依頼が含まれています。発注先ごとに選んでください', 'error'); return; }

      const lines = reqs.map(r => {
        const last = PurchaseManager.lastLineForPart(orders, r.partCode);
        if (last) {
          const l = PurchaseManager.draftFrom(last.order, [last.line.lineId]).lines[0];
          return { ...l, qty: r.qty || '' };
        }
        const p = parts.find(x => x.partCode === r.partCode) || {};
        const mat = typeof getMaterialLabel === 'function' ? getMaterialLabel(p) : '';
        return {
          itemName: mat || [r.partCode, r.partName].filter(Boolean).join(' '),
          itemKind: mat ? '材料' : '市販品', description: mat ? `${r.partName}用 ${mat}` : (r.partName || ''),
          url: /^https?:/i.test(p.orderLink || '') ? p.orderLink : '',
          qty: r.qty || '', unit: p.materialUnit || '個', partCode: r.partCode,
          yield: p.materialYield > 0 ? p.materialYield : 1
        };
      });
      const memo = reqs.map(r => `${r.partCode}: ${r.requestedBy || ''}の依頼${r.boxState ? `（箱: ${r.boxState}）` : ''}${r.note ? ` ${r.note}` : ''}`).join('\n');
      await this.openPurchaseOrderModal({ vendorName: reqs[0].supplierName || '', memo, lines, requestIds: reqs.map(r => r.id) });
    }
  });
})();

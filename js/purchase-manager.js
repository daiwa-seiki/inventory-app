/**
 * 発注記録（購入品・注文）の処理（画面に依存しない部分）
 *
 * 【考え方】設計メモ「在庫管理システム 発注記録機能 設計メモ」（2026-12-15）
 *  - 「買う物（購入品）」と「作る部品」を分ける。材料は複数の部品で共通に使うことが多いため、
 *    価格の履歴は購入品に集まるようにする
 *  - 注文 ＝ ヘッダー（発注日・購入先・通貨・為替…）＋ 明細（購入品・数量・単価…）
 *    明細は注文の中に持つ（1回の保存で注文全体がそろい、途中で切れない）
 *  - 単価は税抜で統一。比べるのは明細の単価（円換算）だけで、送料は参考として持つだけ
 *  - 外貨（中国外注は基本ドル建て）は、支払った円 ÷ 支払った外貨 で為替レートを逆算する
 *  - 到着したら、明細の「対象部品」の在庫に 数量 × 部品換算 を足す（材料そのものの在庫は持たない）
 *  - 分納：1つの明細に到着を何回でも記録できる（receipts）。残りは発注残に残る
 *    届かない残りは「打ち切り」で完納にできる（closed。在庫は増やさない）
 *    明細がすべて「届いた」か「打ち切った」になったら、注文は「到着済」
 *  - MJS から取り込んだ発注（historyOnly）は過去の記録として見るだけ。在庫・発注残には入れない
 *    仕入明細とは番号でつながらないので、仕入先・商品コード・日付から到着を推定して結び付ける（matchMjs）
 *  - 部品発注番号（poNo）：アプリで記録した発注ごとに P2612-001 の形で付ける（月ごとの通し番号）
 *    取引先の注文番号と混同しないよう「部品発注番号」と呼ぶ
 *
 * 【保存先】
 *  purchaseItems  : 購入品 { id, kind, name, unit, note, createdAt, createdBy }
 *  purchaseOrders : 注文   { id, orderDate, orderedBy, vendorName, vendorCode, method, status,
 *                           vendorOrderNo, currency, fxRate, paidForeign, paidJPY, shipping,
 *                           expectedDate, arrivedDate, memo, attachments[], lines[], … }
 *     lines[] : { lineId, itemId, itemName, itemKind, description, url, qty, unit,
 *                 unitPrice(注文の通貨・税抜), partCode, yield, drawingRev, stockAdded,
 *                 receipts[]: { id, date, qty, by, at, stockAdded }（到着1回ごと）,
 *                 closed: { date, by, at, reason, qty }（残りの打ち切り）, receivedQty（届いた合計） }
 *     以前の到着済みの注文（receipts が無い）は、全部届いたものとして扱う
 */

const PURCHASE_KINDS = ['材料', '外注加工品', '市販品'];
// 発注依頼の状態: 依頼中 → 承認 → 発注済 → 到着済（差戻しは依頼した人が直して再依頼、または取消）
const REQUEST_STATUS = { REQUESTED: '依頼中', APPROVED: '承認', RETURNED: '差戻し', ORDERED: '発注済', ARRIVED: '到着済', CANCELED: '取消' };
const PURCHASE_METHODS = ['通販', 'FAX', 'メール', '海外外注', 'その他'];
const PURCHASE_STATUS = { ORDERED: '発注済', ARRIVED: '到着済', CANCELED: '取消' };
const PURCHASE_CURRENCIES = ['JPY', 'USD', 'CNY'];

class PurchaseManager {
    constructor(db) {
        this.db = db;
    }

    static newId(prefix) {
        return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    }

    static today() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    static num(v) {
        const n = parseFloat(String(v ?? '').replace(/,/g, ''));
        return Number.isFinite(n) ? n : 0;
    }

    /** 名前の比べ方（全角/半角・空白の違いを無視） */
    static nameKey(t) {
        return String(t ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
    }

    // ------------------------------------------------------------
    // 金額
    // ------------------------------------------------------------

    /** 注文の明細合計（注文の通貨・税抜） */
    static goodsTotal(order) {
        return (order.lines || []).reduce((a, l) => a + PurchaseManager.num(l.qty) * PurchaseManager.num(l.unitPrice), 0);
    }

    /**
     * 為替レート（1外貨＝何円）
     *  円のとき 1 ／ 支払った円と外貨が両方あれば逆算 ／ それ以外は入力されたレート
     */
    static rateOf(order) {
        if (!order.currency || order.currency === 'JPY') return 1;
        const paidJPY = PurchaseManager.num(order.paidJPY);
        const paidForeign = PurchaseManager.num(order.paidForeign);
        if (paidJPY > 0 && paidForeign > 0) return paidJPY / paidForeign;
        return PurchaseManager.num(order.fxRate);
    }

    /** 明細の円換算単価（税抜）。レートが分からなければ null */
    static unitPriceJPY(order, line) {
        const price = PurchaseManager.num(line.unitPrice);
        if (!(price > 0)) return null;
        const rate = PurchaseManager.rateOf(order);
        if (!(rate > 0)) return null;
        return price * rate;
    }

    // ------------------------------------------------------------
    // 読み込み
    // ------------------------------------------------------------

    async getItems() { return this.db.getAll('purchaseItems'); }
    async getOrders() { return this.db.getAll('purchaseOrders'); }

    /**
     * 購入品ごとの発注履歴（新しい順）
     * @returns {Promise<Array<{order, line, unitPriceJPY}>>}
     */
    /** MJSの仕入明細の行で、発注に結び付いたもの（発注の行と同じ物なので、一覧では二重に数えない） */
    static isMatchedPurchaseLine(order, line) {
        return order.source === 'MJS' && order.mjsKind !== 'order' &&
            PurchaseManager.num(line.matched) > 0 && PurchaseManager.num(line.matched) >= PurchaseManager.num(line.qty);
    }

    async historyOf(itemId) {
        const orders = await this.getOrders();
        const rows = [];
        for (const o of orders) {
            for (const l of o.lines || []) {
                if (l.itemId === itemId && !PurchaseManager.isMatchedPurchaseLine(o, l)) rows.push({ order: o, line: l, unitPriceJPY: PurchaseManager.unitPriceJPY(o, l) });
            }
        }
        rows.sort((a, b) => String(b.order.orderDate).localeCompare(String(a.order.orderDate)) ||
            (b.order.createdAt || 0) - (a.order.createdAt || 0));
        return rows;
    }

    /** 購入品の一覧に出す要約（最終発注・最安単価・回数） */
    static summarize(items, orders) {
        const byItem = new Map(items.map(i => [i.id, { item: i, count: 0, last: null, cheapest: null }]));
        for (const o of orders) {
            if (o.status === PURCHASE_STATUS.CANCELED) continue;
            for (const l of o.lines || []) {
                const s = byItem.get(l.itemId);
                if (!s || PurchaseManager.isMatchedPurchaseLine(o, l)) continue;
                s.count++;
                if (!s.last || String(o.orderDate) > String(s.last.order.orderDate)) s.last = { order: o, line: l };
                const jpy = PurchaseManager.unitPriceJPY(o, l);
                if (jpy != null && (!s.cheapest || jpy < s.cheapest.jpy)) s.cheapest = { order: o, line: l, jpy };
            }
        }
        return [...byItem.values()];
    }

    /** 部品番号から、その部品のために最後に発注した明細を探す（発注推奨から開くとき） */
    static lastLineForPart(orders, partCode) {
        let best = null;
        for (const o of orders) {
            if (o.status === PURCHASE_STATUS.CANCELED) continue;
            for (const l of o.lines || []) {
                if (l.partCode !== partCode) continue;
                if (!best || String(o.orderDate) > String(best.order.orderDate)) best = { order: o, line: l };
            }
        }
        return best;
    }

    /** ECで買うものか（仕入先か部品の発注方法が「通販」） */
    static isEC(part, supplier) {
        return (supplier?.defaultOrderMethod === '通販') || (part?.orderMethod === '通販');
    }

    /** 依頼の記録に1行足したもの（誰がいつ何をしたか） */
    static withLog(req, action, by, note = '') {
        return { ...req, log: [...(req.log || []), { at: Date.now(), by: by || '', action, note }] };
    }

    // ------------------------------------------------------------
    // 分納（届いた数・残り・打ち切り）
    // ------------------------------------------------------------

    /** 明細の届いた数（以前の到着済みの注文は、記録された数か注文数） */
    static receivedOf(order, line) {
        // MJS から取り込んだ発注は、MJS の納入数がいちばん確か
        if (order.historyOnly && line.mjsReceived !== undefined) return PurchaseManager.num(line.mjsReceived);
        if (Array.isArray(line.receipts) && line.receipts.length) {
            return line.receipts.reduce((a, r) => a + PurchaseManager.num(r.qty), 0);
        }
        if (order.status === PURCHASE_STATUS.ARRIVED) {
            return line.receivedQty !== undefined && line.receivedQty !== '' ? PurchaseManager.num(line.receivedQty) : PurchaseManager.num(line.qty);
        }
        return 0;
    }

    /** 明細の残り（まだ届いていない数。打ち切り・到着済・取消は0） */
    static remainingOf(order, line) {
        if (order.historyOnly) return 0;   // 過去の記録（MJS）は発注残に入れない
        if (order.status === PURCHASE_STATUS.CANCELED || order.status === PURCHASE_STATUS.ARRIVED) return 0;
        if (line.closed) return 0;
        return Math.max(0, PurchaseManager.num(line.qty) - PurchaseManager.receivedOf(order, line));
    }

    /** 明細がすべて「届いた」か「打ち切った」か（注文の状態に関係なく、明細だけで判断） */
    static isComplete(order) {
        const lines = order.lines || [];
        if (!lines.length) return false;
        return lines.every(l => l.closed ||
            (Array.isArray(l.receipts) && l.receipts.length
                ? l.receipts.reduce((a, r) => a + PurchaseManager.num(r.qty), 0) >= PurchaseManager.num(l.qty)
                : false));
    }

    /** 注文の進み具合: 一部届いている・打ち切りがある */
    static progressOf(order) {
        const lines = order.lines || [];
        return {
            partial: order.status === PURCHASE_STATUS.ORDERED && lines.some(l => (l.receipts || []).length > 0),
            closed: lines.some(l => l.closed)
        };
    }

    /** 部品ごとの発注残（未到着の 残り × 部品換算） */
    static pendingByPart(orders) {
        const map = new Map();
        for (const o of orders) {
            if (o.status !== PURCHASE_STATUS.ORDERED) continue;
            for (const l of o.lines || []) {
                if (!l.partCode) continue;
                const q = PurchaseManager.remainingOf(o, l) * (PurchaseManager.num(l.yield) || 1);
                if (q > 0) map.set(l.partCode, (map.get(l.partCode) || 0) + q);
            }
        }
        return map;
    }

    // ------------------------------------------------------------
    // 部品発注番号
    // ------------------------------------------------------------

    /** 発注日の月の頭文字（P2612-） */
    static poPrefix(orderDate) {
        const d = String(orderDate || PurchaseManager.today());
        return `P${d.slice(2, 4)}${d.slice(5, 7)}-`;
    }

    /**
     * 次の部品発注番号（その月の通し番号）。番号を消した注文があっても同じ番号は使わない
     * @returns {{poNo: string, counterOp: object}}
     */
    async _nextPoNo(orderDate) {
        const prefix = PurchaseManager.poPrefix(orderDate);
        const [orders, counter] = await Promise.all([this.getOrders(), this.db.get('appSettings', 'poNoCounter')]);
        const value = { ...(counter?.value || {}) };
        let max = PurchaseManager.num(value[prefix]);
        for (const o of orders) {
            if (String(o.poNo || '').startsWith(prefix)) max = Math.max(max, PurchaseManager.num(String(o.poNo).slice(prefix.length)));
        }
        const n = max + 1;
        value[prefix] = n;
        return {
            poNo: `${prefix}${String(n).padStart(3, '0')}`,
            counterOp: { op: 'put', store: 'appSettings', data: { key: 'poNoCounter', value } }
        };
    }

    /** 購入先の候補（仕入先マスタ＋過去の注文） */
    static vendorNames(suppliers, orders) {
        const set = new Set();
        for (const s of suppliers) if (s.supplierName) set.add(s.supplierName);
        for (const o of orders) if (o.vendorName) set.add(o.vendorName);
        return [...set].sort((a, b) => a.localeCompare(b, 'ja'));
    }

    // ------------------------------------------------------------
    // 保存
    // ------------------------------------------------------------

    /**
     * 注文を保存する（新しい購入品があれば一緒に作る）
     * @param {object} order - 注文（lines の itemId が空で itemName があれば、購入品を新しく作る）
     * @param {Array<object>} items - いまの購入品の一覧
     * @param {string} userName
     * @returns {Promise<object>} 保存した注文
     */
    async saveOrder(order, items, userName = '') {
        const now = Date.now();
        const ops = [];
        // 画面から来た明細には到着・打ち切りの記録が無いので、保存済みの注文から引き継ぐ
        const prev = order.id ? await this.db.get('purchaseOrders', order.id) : null;
        const prevLine = new Map((prev?.lines || []).map(l => [l.lineId, l]));
        const byName = new Map(items.map(i => [PurchaseManager.nameKey(i.name), i]));
        const lines = [];
        for (const l of order.lines || []) {
            const name = String(l.itemName || '').trim();
            if (!name && !l.itemId) continue;
            let itemId = l.itemId;
            let kind = l.itemKind || '材料';
            if (!itemId) {
                // 同じ名前の購入品があればそれを使う（表記ゆれで別物を作らない）
                const same = byName.get(PurchaseManager.nameKey(name));
                if (same) {
                    itemId = same.id;
                    kind = same.kind;
                } else {
                    const item = {
                        id: PurchaseManager.newId('PI'), kind, name, unit: l.unit || '',
                        note: '', createdAt: now, createdBy: userName
                    };
                    ops.push({ op: 'put', store: 'purchaseItems', data: item });
                    byName.set(PurchaseManager.nameKey(name), item);
                    itemId = item.id;
                }
            }
            lines.push({
                lineId: l.lineId || PurchaseManager.newId('L'),
                itemId, itemName: name, itemKind: kind,
                description: String(l.description || '').trim(),
                url: String(l.url || '').trim(),
                qty: PurchaseManager.num(l.qty),
                unit: String(l.unit || '').trim(),
                unitPrice: l.unitPrice === '' || l.unitPrice == null ? '' : PurchaseManager.num(l.unitPrice),
                partCode: String(l.partCode || '').trim(),
                yield: PurchaseManager.num(l.yield) || 1,
                drawingRev: l.drawingRev || '',
                stockAdded: !!l.stockAdded,
                ...PurchaseManager._arrivalFields(l, prevLine.get(l.lineId))
            });
        }
        const data = {
            ...order,
            id: order.id || PurchaseManager.newId('PO'),
            lines,
            status: order.status || PURCHASE_STATUS.ORDERED,
            currency: order.currency || 'JPY',
            createdAt: order.createdAt || now,
            createdBy: order.createdBy || userName,
            updatedAt: now,
            updatedBy: userName
        };
        // 到着・打ち切りの記録がある注文は、明細から状態を決め直す（数量を直したときなど）
        if (data.status !== PURCHASE_STATUS.CANCELED && lines.some(l => (l.receipts || []).length || l.closed)) {
            data.status = PurchaseManager.isComplete(data) ? PURCHASE_STATUS.ARRIVED : PURCHASE_STATUS.ORDERED;
        }
        // 部品発注番号（アプリで記録した発注だけ。MJSから取り込んだ過去の発注には付けない）
        if (!data.poNo && data.source !== 'MJS') {
            const { poNo, counterOp } = await this._nextPoNo(data.orderDate);
            data.poNo = poNo;
            ops.push(counterOp);
        }
        // 為替レートは、逆算できるときは逆算した値を残す（一覧で毎回計算しなくて済むように）
        if (data.currency !== 'JPY') data.fxRate = PurchaseManager.rateOf(data) || '';
        else data.fxRate = 1;
        ops.push({ op: 'put', store: 'purchaseOrders', data });
        // 発注依頼から作った注文なら、その依頼を「発注済」にする（承認済みのものだけ）
        if (Array.isArray(data.requestIds) && data.requestIds.length) {
            const reqs = await this.db.getAll('purchaseRequests');
            for (const r of reqs) {
                if (!data.requestIds.includes(r.id) || r.status !== REQUEST_STATUS.APPROVED) continue;
                ops.push({ op: 'put', store: 'purchaseRequests', data: PurchaseManager.withLog(
                    { ...r, status: REQUEST_STATUS.ORDERED, orderId: data.id, orderedBy: userName, orderedAt: now, updatedAt: now },
                    '発注', userName, data.vendorName || '') });
            }
        }
        await this.db.batch(ops);
        return data;
    }

    /** 明細の到着・打ち切りの記録（画面の値 → 保存済みの値 の順で探す） */
    static _arrivalFields(l, prev) {
        const src = (Array.isArray(l.receipts) || l.closed) ? l : (prev || {});
        const out = {};
        if (Array.isArray(src.receipts) && src.receipts.length) out.receipts = src.receipts;
        if (src.closed) out.closed = src.closed;
        if (src.receivedQty !== undefined) out.receivedQty = src.receivedQty;
        if (prev?.stockAdded && !l.stockAdded) out.stockAdded = true;
        return out;
    }

    /**
     * 到着を記録する（分納なら何回でも）：届いた数だけ、対象部品の在庫に 数 × 部品換算 を足す
     *  - 残りは発注残に残る。明細がすべて届いたか打ち切ったら、注文は「到着済」
     *  - 数えた日より前の到着は、数えた数にもう入っているので在庫に足さない
     * @param {string} orderId
     * @param {string} arrivedDate - YYYY-MM-DD
     * @param {object} qtyByLine - { lineId: 実際に届いた数 }（省略時は注文数）
     * @returns {Promise<{added: Array<{partCode, amount}>, skipped: Array<string>}>}
     */
    async markArrived(orderId, arrivedDate, qtyByLine = {}, userName = '') {
        const order = await this.db.get('purchaseOrders', orderId);
        if (!order) throw new Error('注文が見つかりません');
        if ((order.status || PURCHASE_STATUS.ORDERED) !== PURCHASE_STATUS.ORDERED) {
            throw new Error(`この注文は「${order.status}」です`);
        }
        if (order.historyOnly) throw new Error('MJSから取り込んだ過去の発注には、到着を記録できません');
        const [parts, inventory, counts] = await Promise.all([
            this.db.getAll('parts'), this.db.getAll('inventory'), this.db.getAll('partCounts')
        ]);
        const partSet = new Set(parts.map(p => p.partCode));
        const stock = new Map(inventory.map(i => [i.partCode, PurchaseManager.num(i.currentStock)]));
        const invMap = new Map(inventory.map(i => [i.partCode, i]));
        const countMap = new Map(counts.map(c => [c.partCode, c]));
        const ops = [];
        const added = [];
        const skipped = [];
        const covered = [];   // 数えた日より前の到着のため、在庫を足さなかった部品
        const now = Date.now();
        let any = false;
        const lines = (order.lines || []).map(l => {
            const line = { ...l };
            const remaining = PurchaseManager.remainingOf(order, l);
            const got = qtyByLine[l.lineId] !== undefined ? PurchaseManager.num(qtyByLine[l.lineId]) : remaining;
            if (!(got > 0) || line.closed) return line;
            any = true;
            const receipt = { id: PurchaseManager.newId('R'), date: arrivedDate, qty: got, by: userName || '', at: now, stockAdded: false };
            line.receipts = [...(line.receipts || []), receipt];
            line.receivedQty = line.receipts.reduce((a, r) => a + PurchaseManager.num(r.qty), 0);
            if (!line.partCode || !partSet.has(line.partCode)) {
                skipped.push(line.itemName || line.description || '(名前なし)');
                return line;
            }
            const amount = got * (PurchaseManager.num(line.yield) || 1);
            // 数えた日より前の到着は、数えた数にもう入っているので足さない
            if (PartCount.coversArrival(countMap.get(line.partCode), arrivedDate)) {
                covered.push(line.partCode);
                receipt.stockAdded = true;
                receipt.countCovered = true;
                return line;
            }
            const prev = stock.get(line.partCode) || 0;
            const next = prev + amount;
            stock.set(line.partCode, next);
            // 在庫データのほかの項目は消さない
            ops.push({ op: 'put', store: 'inventory', data: { ...(invMap.get(line.partCode) || {}), partCode: line.partCode, currentStock: next, updatedAt: now } });
            const h = new StockHistory(line.partCode, '入荷', amount, prev, next,
                `発注の到着: ${[order.poNo, order.vendorName, line.itemName].filter(Boolean).join(' ')}`.trim(), '').toObject();
            if (userName) h.createdBy = userName;   // 無ければサインイン中の人（StockHistory の既定）
            ops.push({ op: 'add', store: 'stockHistory', data: h });
            added.push({ partCode: line.partCode, amount });
            receipt.stockAdded = true;
            line.stockAdded = true;
            return line;
        });
        if (!any) throw new Error('届いた数を入れてください');
        const next = { ...order, lines, updatedAt: now, updatedBy: userName };
        // 届き始めた日（日付を前にさかのぼって入れた場合も、いちばん早い日）
        if (!next.firstArrivedDate || String(arrivedDate) < String(next.firstArrivedDate)) next.firstArrivedDate = arrivedDate;
        const complete = PurchaseManager.isComplete(next);
        if (complete) {
            next.status = PURCHASE_STATUS.ARRIVED;
            next.arrivedDate = arrivedDate;
        }
        ops.push({ op: 'put', store: 'purchaseOrders', data: next });
        if (complete) ops.push(...await this._requestOpsForOrder(orderId, REQUEST_STATUS.ARRIVED, '到着', userName));
        else ops.push(...await this._requestLogOps(orderId, '一部到着', userName, arrivedDate));
        await this.db.batch(ops);
        return { added, skipped, covered, complete };
    }

    /**
     * 届かない残りを打ち切って完納にする（在庫は増やさない。1個も届いていない明細でも使える）
     * @param {string} orderId
     * @param {Array<string>} lineIds - 打ち切る明細
     * @param {string} date - 打ち切った日
     * @param {string} reason - 理由（必須）
     */
    async closeRemaining(orderId, lineIds, date, reason, userName = '') {
        const order = await this.db.get('purchaseOrders', orderId);
        if (!order) throw new Error('注文が見つかりません');
        if ((order.status || PURCHASE_STATUS.ORDERED) !== PURCHASE_STATUS.ORDERED) throw new Error(`この注文は「${order.status}」です`);
        if (order.historyOnly) throw new Error('MJSから取り込んだ過去の発注は、打ち切りにできません');
        reason = String(reason || '').trim();
        if (!reason) throw new Error('打ち切る理由を入れてください');
        const now = Date.now();
        let n = 0;
        const lines = (order.lines || []).map(l => {
            if (!lineIds.includes(l.lineId) || l.closed) return l;
            const remaining = PurchaseManager.remainingOf(order, l);
            if (!(remaining > 0)) return l;
            n++;
            return { ...l, closed: { date, by: userName || '', at: now, reason, qty: remaining } };
        });
        if (!n) throw new Error('打ち切る明細がありません');
        const next = { ...order, lines, updatedAt: now, updatedBy: userName };
        const complete = PurchaseManager.isComplete(next);
        const ops = [];
        if (complete) {
            next.status = PURCHASE_STATUS.ARRIVED;
            // 到着日は最後に届いた日（1個も届いていなければ空。日数の計算に入れない）
            next.arrivedDate = lines.flatMap(l => (l.receipts || []).map(r => r.date)).filter(Boolean).sort().pop() || '';
            ops.push(...await this._requestOpsForOrder(orderId, REQUEST_STATUS.ARRIVED, '残りの打ち切り（完納）', userName));
        } else {
            ops.push(...await this._requestLogOps(orderId, '一部の打ち切り', userName, reason));
        }
        ops.unshift({ op: 'put', store: 'purchaseOrders', data: next });
        await this.db.batch(ops);
        return { lines: n, complete };
    }

    async setStatus(orderId, status, userName = '') {
        const order = await this.db.get('purchaseOrders', orderId);
        if (!order) throw new Error('注文が見つかりません');
        if (status === PURCHASE_STATUS.CANCELED && (order.lines || []).some(l => (l.receipts || []).length)) {
            throw new Error('一部が届いている注文は取消にできません。届かない残りは「打ち切り」にしてください');
        }
        const ops = [{ op: 'put', store: 'purchaseOrders', data: { ...order, status, updatedAt: Date.now(), updatedBy: userName } }];
        // 注文を取り消したら、その注文の発注依頼は「承認」（発注待ち）に戻す
        if (status === PURCHASE_STATUS.CANCELED) ops.push(...await this._requestOpsForOrder(orderId, REQUEST_STATUS.APPROVED, '注文の取消で発注待ちに戻す', userName));
        await this.db.batch(ops);
    }

    async deleteOrder(orderId, userName = '') {
        await this.db.batch([
            { op: 'delete', store: 'purchaseOrders', key: orderId },
            ...await this._requestOpsForOrder(orderId, REQUEST_STATUS.APPROVED, '注文の削除で発注待ちに戻す', userName)
        ]);
    }

    /**
     * MJS の仕入明細（CSV）から、過去の発注（到着済み）を取り込む
     *  - 1つの伝票NO（仕入先ごと）を1件の注文にし、行NOごとに明細を作る。同じ伝票はもう一度取り込まない
     *  - 到着日 = 発行日。発注日はこのCSVに無いので空（日数は出ない）
     *  - 商品ｺｰﾄﾞが部品マスタにあれば、その部品の発注として部品番号を付ける
     *  - 「原材料コードなし」の行は商品摘要を品名にする。差額（端数調整）の行・数量0以下・仕入以外の行は取り込まない
     *  - 単価は税抜で持つ（内税の行は 金額−消費税等 を数量で割る）
     *  - 過去の到着なので在庫は増やさない（stockAdded: true）
     * @param {string} csvText
     * @param {string} userName
     * @returns {Promise<{orders: number, lines: number, skippedLines: number, duplicates: number, linkedParts: number}>}
     */
    async importMjsPurchases(csvText, userName = '') {
        const rows = PurchaseManager._parseCsv(csvText);
        if (rows.length < 2) throw new Error('CSVにデータがありません');
        const head = rows[0].map(h => String(h).trim());
        const detail = head.indexOf('【明細】');
        // 見出しが伝票と明細の両方にあるものは、【明細】より後ろを使う
        const col = (name, after = false) => {
            if (after && detail >= 0) return head.findIndex((h, i) => i > detail && h === name);
            return head.indexOf(name);
        };
        const C = {
            vendorCode: col('仕入先ｺｰﾄﾞ'), vendorName: col('仕入先名'), date: col('発行日'), slip: col('伝票NO'),
            red: col('赤伝'), lineNo: col('行NO', true), trade: col('取引区分名', true), code: col('商品ｺｰﾄﾞ', true),
            name: col('商品名', true), memo: col('商品摘要', true), lineMemo: col('明細備考', true), qty: col('数量', true),
            unit: col('単位名', true), price: col('仕入単価', true), amount: col('仕入金額', true), tax: col('消費税等', true),
            taxKind: col('課税区分', true)
        };
        const missing = ['vendorName', 'date', 'slip', 'code', 'name', 'qty', 'price'].filter(k => C[k] < 0);
        if (missing.length) throw new Error('MJSの仕入明細の形式ではありません（必要な列が見つかりません）');

        const [parts, items, orders] = await Promise.all([this.db.getAll('parts'), this.getItems(), this.getOrders()]);
        const partByCode = new Map(parts.map(p => [p.partCode, p]));
        const existing = new Set(orders.map(o => o.id));
        const itemByName = new Map(items.map(i => [PurchaseManager.nameKey(i.name), i]));
        const v = (r, i) => (i >= 0 ? String(r[i] ?? '').trim() : '');
        const toDate = (d) => {
            const m = String(d).match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
            return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
        };
        const now = Date.now();
        const byOrder = new Map();
        const stat = { orders: 0, lines: 0, skippedLines: 0, duplicates: 0, linkedParts: 0 };
        const newItems = [];

        for (const r of rows.slice(1)) {
            if (!r.length || !v(r, C.slip)) continue;
            const id = `MJS_${v(r, C.vendorCode) || 'X'}_${v(r, C.slip)}`;
            if (existing.has(id)) { stat.duplicates++; continue; }
            const qty = PurchaseManager.num(v(r, C.qty));
            const code = v(r, C.code);
            const memo = v(r, C.memo);
            const noCode = /^WOMC/i.test(code) || /原材料コードなし/.test(v(r, C.name));
            if ((C.trade >= 0 && v(r, C.trade) && v(r, C.trade) !== '仕入') || v(r, C.red) || !(qty > 0) ||
                (noCode && (!memo || memo === '差額')) || PurchaseManager.isNonPartName(noCode ? memo : v(r, C.name))) { stat.skippedLines++; continue; }

            const name = noCode ? memo : v(r, C.name);
            const amount = PurchaseManager.num(v(r, C.amount));
            const tax = PurchaseManager.num(v(r, C.tax));
            const unitPrice = v(r, C.taxKind) === '内税' && amount > 0
                ? Math.round(((amount - tax) / qty) * 100) / 100
                : PurchaseManager.num(v(r, C.price));
            const part = !noCode ? partByCode.get(code) : null;
            if (part) stat.linkedParts++;

            let item = itemByName.get(PurchaseManager.nameKey(name));
            if (!item) {
                item = { id: PurchaseManager.newId('PI'), kind: part ? '市販品' : '材料', name, unit: v(r, C.unit) || '', note: '', createdAt: now, createdBy: userName };
                itemByName.set(PurchaseManager.nameKey(name), item);
                newItems.push(item);
            }
            if (!byOrder.has(id)) {
                const date = toDate(v(r, C.date));
                byOrder.set(id, {
                    id, source: 'MJS', mjsKind: 'purchase', vendorName: v(r, C.vendorName), vendorCode: v(r, C.vendorCode),
                    vendorOrderNo: v(r, C.slip), orderDate: '', arrivedDate: date, orderedBy: '',
                    method: '', currency: 'JPY', fxRate: 1, memo: 'MJSの仕入明細から取込', lines: [], attachments: [],
                    status: PURCHASE_STATUS.ARRIVED, createdAt: now, createdBy: userName, updatedAt: now, updatedBy: userName
                });
            }
            byOrder.get(id).lines.push({
                lineId: `${id}_${v(r, C.lineNo) || byOrder.get(id).lines.length + 1}`,
                itemId: item.id, itemName: name, itemKind: item.kind,
                description: v(r, C.lineMemo),
                url: '', qty, unit: v(r, C.unit) || '', unitPrice,
                partCode: part ? code : '', mjsCode: noCode ? '' : code, yield: 1, drawingRev: '',
                receivedQty: qty, stockAdded: true
            });
            stat.lines++;
        }
        const ops = [
            ...newItems.map(i => ({ op: 'put', store: 'purchaseItems', data: i })),
            ...[...byOrder.values()].map(o => ({ op: 'put', store: 'purchaseOrders', data: o }))
        ];
        stat.orders = byOrder.size;
        if (ops.length) await this.db.batch(ops);
        return stat;
    }

    /** 送料・手数料・値引きなど、物ではない行（取り込まない） */
    static isNonPartName(name) {
        return /送料|運賃|荷造|梱包料|手数料|値引|差額|振込/.test(String(name || ''));
    }

    /** MJS の CSV の種類（見出しで見分ける）: 'order' 発注明細 / 'purchase' 仕入明細 / '' */
    static mjsCsvKind(csvText) {
        const head = (PurchaseManager._parseCsv(String(csvText).split(/\r?\n/)[0] || '')[0] || []).map(h => String(h).trim());
        if (head.includes('発注日') && head.includes('発注残数')) return 'order';
        if (head.includes('発行日') && head.includes('仕入単価')) return 'purchase';
        return '';
    }

    /**
     * MJS の発注明細（CSV）を、過去の発注として取り込む
     *  - 伝票Noごとに1件の注文。同じ伝票をもう一度取り込むと、MJS の納入数・発注残数などを新しくする
     *  - 在庫も発注残も増減しない（historyOnly）。MJS で発注残があるものは「発注済」、無いものは「到着済」
     *  - 送料・手数料など物ではない行、数量0以下、発注以外の行は取り込まない
     *  - 部品発注番号は付けない（MJS の伝票Noを「相手の注文番号」の欄に入れる）
     */
    async importMjsOrders(csvText, userName = '') {
        const rows = PurchaseManager._parseCsv(csvText);
        if (rows.length < 2) throw new Error('CSVにデータがありません');
        const head = rows[0].map(h => String(h).trim());
        const detail = head.indexOf('【明細】');
        const col = (name, after = false) => {
            if (after && detail >= 0) return head.findIndex((h, i) => i > detail && h === name);
            return head.indexOf(name);
        };
        const C = {
            date: col('発注日'), slip: col('伝票No') >= 0 ? col('伝票No') : col('伝票NO'), vendorCode: col('仕入先ｺｰﾄﾞ'), vendorName: col('仕入先名'),
            due: col('納期'), red: col('赤伝'), slipMemo: col('伝票備考'),
            lineNo: col('行NO', true), trade: col('取引区分名', true), code: col('商品ｺｰﾄﾞ', true), name: col('商品名', true),
            memo: col('商品摘要', true), lineMemo: col('明細備考', true), lineDue: col('納期', true), qty: col('数量', true),
            unit: col('単位名', true), price: col('発注単価', true), amount: col('発注金額', true), tax: col('消費税等', true),
            received: col('納入数', true), remaining: col('発注残数', true), taxKind: col('課税区分', true)
        };
        const missing = ['date', 'slip', 'vendorName', 'code', 'name', 'qty', 'received', 'remaining'].filter(k => C[k] < 0);
        if (missing.length) throw new Error('MJSの発注明細の形式ではありません（必要な列が見つかりません）');

        const [parts, items, orders] = await Promise.all([this.db.getAll('parts'), this.getItems(), this.getOrders()]);
        const partByCode = new Map(parts.map(p => [p.partCode, p]));
        const existing = new Map(orders.map(o => [o.id, o]));
        const itemByName = new Map(items.map(i => [PurchaseManager.nameKey(i.name), i]));
        const v = (r, i) => (i >= 0 ? String(r[i] ?? '').trim() : '');
        const toDate = (d) => {
            const m = String(d).match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
            return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
        };
        const now = Date.now();
        const byOrder = new Map();
        const stat = { orders: 0, updated: 0, lines: 0, skippedLines: 0, linkedParts: 0 };
        const newItems = [];

        for (const r of rows.slice(1)) {
            if (!r.length || !v(r, C.slip)) continue;
            const id = `MJSO_${v(r, C.vendorCode) || 'X'}_${v(r, C.slip)}`;
            const qty = PurchaseManager.num(v(r, C.qty));
            const code = v(r, C.code);
            const noCode = /^WOMC/i.test(code);
            const name = v(r, C.name) || v(r, C.memo);
            if ((C.trade >= 0 && v(r, C.trade) && v(r, C.trade) !== '発注') || v(r, C.red) || !(qty > 0) ||
                !name || PurchaseManager.isNonPartName(name) || PurchaseManager.isNonPartName(v(r, C.memo))) { stat.skippedLines++; continue; }

            const amount = PurchaseManager.num(v(r, C.amount));
            const tax = PurchaseManager.num(v(r, C.tax));
            const unitPrice = v(r, C.taxKind) === '内税' && amount > 0
                ? Math.round(((amount - tax) / qty) * 100) / 100
                : PurchaseManager.num(v(r, C.price));
            const part = !noCode ? partByCode.get(code) : null;
            if (part) stat.linkedParts++;

            let item = itemByName.get(PurchaseManager.nameKey(name));
            if (!item) {
                item = { id: PurchaseManager.newId('PI'), kind: part ? '市販品' : '材料', name, unit: v(r, C.unit) || '', note: '', createdAt: now, createdBy: userName };
                itemByName.set(PurchaseManager.nameKey(name), item);
                newItems.push(item);
            }
            if (!byOrder.has(id)) {
                const prev = existing.get(id);
                byOrder.set(id, {
                    id, source: 'MJS', mjsKind: 'order', historyOnly: true,
                    vendorName: v(r, C.vendorName), vendorCode: v(r, C.vendorCode), vendorOrderNo: v(r, C.slip),
                    orderDate: toDate(v(r, C.date)), expectedDate: toDate(v(r, C.due)), orderedBy: '',
                    method: '', currency: 'JPY', fxRate: 1,
                    memo: prev?.memo ?? ['MJSの発注明細から取込', v(r, C.slipMemo)].filter(Boolean).join('　'),
                    attachments: prev?.attachments || [], lines: [],
                    createdAt: prev?.createdAt || now, createdBy: prev?.createdBy || userName, updatedAt: now, updatedBy: userName
                });
                if (prev) stat.updated++;
            }
            const o = byOrder.get(id);
            const lineId = `${id}_${v(r, C.lineNo) || o.lines.length + 1}`;
            const prevLine = (existing.get(id)?.lines || []).find(l => l.lineId === lineId);
            o.lines.push({
                lineId, itemId: item.id, itemName: name, itemKind: item.kind,
                description: [noCode ? '' : v(r, C.memo), v(r, C.lineMemo)].filter(Boolean).join(' '),
                url: '', qty, unit: v(r, C.unit) || '', unitPrice,
                partCode: part ? code : '', mjsCode: noCode ? '' : code, yield: 1, drawingRev: '',
                expectedDate: toDate(v(r, C.lineDue)),
                mjsReceived: PurchaseManager.num(v(r, C.received)), mjsRemaining: PurchaseManager.num(v(r, C.remaining)),
                ...(prevLine?.receipts ? { receipts: prevLine.receipts } : {}),
                stockAdded: true
            });
            stat.lines++;
        }
        for (const o of byOrder.values()) {
            o.status = o.lines.every(l => !(l.mjsRemaining > 0)) ? PURCHASE_STATUS.ARRIVED : PURCHASE_STATUS.ORDERED;
            const prev = existing.get(o.id);
            if (prev?.firstArrivedDate) o.firstArrivedDate = prev.firstArrivedDate;
            if (prev?.arrivedDate && o.status === PURCHASE_STATUS.ARRIVED) o.arrivedDate = prev.arrivedDate;
        }
        const ops = [
            ...newItems.map(i => ({ op: 'put', store: 'purchaseItems', data: i })),
            ...[...byOrder.values()].map(o => ({ op: 'put', store: 'purchaseOrders', data: o }))
        ];
        stat.orders = byOrder.size - stat.updated;
        if (ops.length) await this.db.batch(ops);
        return stat;
    }

    /**
     * MJS の発注と仕入を結び付け、発注から到着までの日数を推定する（何度やり直しても同じ結果）
     *  - 同じ仕入先コード・同じ商品コードで、発注日 ≦ 仕入の日付 のものを、発注日（同じなら納期）の早い順に割り当てる
     *  - 1つの発注に割り当てるのは、MJS の納入数まで（まだ納入の無い発注には割り当てない）
     *  - 仕入の日付は MJS の伝票の日付。締日にまとめて入力した仕入は、実際より遅い日付になる
     *  - 結び付いた仕入明細は、発注履歴では発注の中に表示する（仕入の記録そのものは残す）
     * @returns {Promise<{purchaseLines: number, matchedLines: number, ordersWithArrival: number}>}
     */
    async matchMjs() {
        const orders = await this.getOrders();
        const isOrder = (o) => o.source === 'MJS' && o.mjsKind === 'order';
        const isPurchase = (o) => o.source === 'MJS' && o.mjsKind !== 'order';
        // 作り直し用に、結び付けの結果を消した写しを作る
        const work = new Map();
        for (const o of orders) {
            if (isOrder(o)) work.set(o.id, { ...o, lines: (o.lines || []).map(l => ({ ...l, receipts: [] })) });
            if (isPurchase(o)) work.set(o.id, { ...o, lines: (o.lines || []).map(l => ({ ...l, matched: 0, matchedTo: [] })) });
        }
        const key = (o, l) => `${o.vendorCode || ''}|${l.mjsCode || ''}`;
        const groups = new Map();
        for (const o of work.values()) {
            for (const l of o.lines) {
                if (!o.vendorCode || !l.mjsCode) continue;
                const k = key(o, l);
                if (!groups.has(k)) groups.set(k, { ords: [], purs: [] });
                if (isOrder(o)) groups.get(k).ords.push({ o, l, cap: PurchaseManager.num(l.mjsReceived) });
                else if (o.arrivedDate) groups.get(k).purs.push({ o, l, date: o.arrivedDate });
            }
        }
        const stat = { purchaseLines: 0, matchedLines: 0, ordersWithArrival: 0 };
        for (const g of groups.values()) {
            g.ords.sort((a, b) => String(a.o.orderDate).localeCompare(String(b.o.orderDate)) ||
                String(a.l.expectedDate || a.o.expectedDate || '').localeCompare(String(b.l.expectedDate || b.o.expectedDate || '')) ||
                String(a.l.lineId).localeCompare(String(b.l.lineId)));
            g.purs.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.l.lineId).localeCompare(String(b.l.lineId)));
            for (const p of g.purs) {
                stat.purchaseLines++;
                let left = PurchaseManager.num(p.l.qty);
                const cands = g.ords.filter(x => x.o.orderDate && x.o.orderDate <= p.date && x.cap > 0);
                for (const x of cands) {
                    if (!(left > 0)) break;
                    const take = Math.min(left, x.cap);
                    x.cap -= take;
                    left -= take;
                    // 候補が1つで、数もぴったりのときだけ「推定」ではない
                    const estimated = cands.length > 1 || take !== PurchaseManager.num(p.l.qty) || take !== PurchaseManager.num(x.l.qty);
                    x.l.receipts.push({ id: `M_${p.l.lineId}`, date: p.date, qty: take, by: 'MJS', source: 'MJS', estimated, stockAdded: true,
                        purchaseOrderId: p.o.id, purchaseLineId: p.l.lineId });
                    p.l.matched += take;
                    p.l.matchedTo.push({ orderId: x.o.id, lineId: x.l.lineId, qty: take });
                }
                if (p.l.matched > 0) stat.matchedLines++;
            }
        }
        const ops = [];
        for (const o of work.values()) {
            if (isOrder(o)) {
                const dates = o.lines.flatMap(l => l.receipts.map(r => r.date)).filter(Boolean).sort();
                o.firstArrivedDate = dates[0] || '';
                o.arrivedDate = o.status === PURCHASE_STATUS.ARRIVED ? (dates[dates.length - 1] || '') : '';
                o.leadEstimated = o.lines.some(l => l.receipts.some(r => r.estimated));
                o.lines = o.lines.map(l => { const x = { ...l }; if (!x.receipts.length) delete x.receipts; return x; });
                if (dates.length) stat.ordersWithArrival++;
            } else {
                const matchable = o.lines.filter(l => l.mjsCode);
                o.mjsMatched = matchable.length > 0 && matchable.length === o.lines.length && o.lines.every(l => l.matched >= PurchaseManager.num(l.qty));
            }
            const before = orders.find(x => x.id === o.id);
            if (JSON.stringify(before) !== JSON.stringify(o)) ops.push({ op: 'put', store: 'purchaseOrders', data: o });
        }
        if (ops.length) await this.db.batch(ops);
        return stat;
    }

    /** CSV を行の配列にする（ダブルクォートで囲んだカンマ・改行に対応） */
    static _parseCsv(text) {
        const rows = [];
        let row = [], cell = '', q = false;
        const t = String(text).replace(/^\ufeff/, '');
        for (let i = 0; i < t.length; i++) {
            const c = t[i];
            if (q) {
                if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
                else cell += c;
            } else if (c === '"') q = true;
            else if (c === ',') { row.push(cell); cell = ''; }
            else if (c === '\n' || c === '\r') {
                if (c === '\r' && t[i + 1] === '\n') i++;
                row.push(cell); cell = '';
                if (row.some(x => x !== '')) rows.push(row);
                row = [];
            } else cell += c;
        }
        row.push(cell);
        if (row.some(x => x !== '')) rows.push(row);
        return rows;
    }

    /** ある注文につながっている発注依頼の状態を変える操作 */
    async _requestOpsForOrder(orderId, status, action, userName) {
        const now = Date.now();
        return (await this.db.getAll('purchaseRequests'))
            .filter(r => r.orderId === orderId && r.status !== status && r.status !== REQUEST_STATUS.CANCELED)
            .map(r => ({
                op: 'put', store: 'purchaseRequests', data: PurchaseManager.withLog(
                    { ...r, status, ...(status === REQUEST_STATUS.APPROVED ? { orderId: '' } : {}), updatedAt: now }, action, userName)
            }));
    }

    /** その注文の発注依頼に、状態は変えずに記録だけ足す（一部到着など） */
    async _requestLogOps(orderId, action, userName, note = '') {
        const reqs = await this.db.getAll('purchaseRequests');
        const now = Date.now();
        return reqs.filter(r => r.orderId === orderId && r.status === REQUEST_STATUS.ORDERED)
            .map(r => ({ op: 'put', store: 'purchaseRequests', data: PurchaseManager.withLog({ ...r, updatedAt: now }, action, userName, note) }));
    }

    /**
     * 添付ファイルを SharePoint に保存し、注文の添付一覧に加える形で返す
     * @returns {Promise<Array<object>>} 添付の記録
     */
    async uploadAttachments(orderId, files, userName = '') {
        const out = [];
        for (const f of files) {
            const safe = String(f.name || 'file').replace(/[\\/:*?"<>|#%]/g, '_');
            const r = await this.db.uploadFile(`attachments/${orderId}/${safe}`, f);
            out.push({ id: r.id, name: r.name, webUrl: r.webUrl, size: r.size, uploadedAt: Date.now(), uploadedBy: userName });
        }
        return out;
    }

    // ------------------------------------------------------------
    // 「この内容で発注」：前回の注文から新しい注文の下書きを作る
    // ------------------------------------------------------------

    /**
     * @param {object} order - もとの注文
     * @param {Array<string>} [lineIds] - 引き継ぐ明細（省略時はすべて）
     */
    static draftFrom(order, lineIds = null) {
        const lines = (order.lines || [])
            .filter(l => !lineIds || lineIds.includes(l.lineId))
            .map(l => ({
                itemId: l.itemId, itemName: l.itemName, itemKind: l.itemKind,
                description: l.description, url: l.url, qty: l.qty, unit: l.unit,
                unitPrice: l.unitPrice, partCode: l.partCode, yield: l.yield, drawingRev: l.drawingRev
            }));
        return {
            orderDate: PurchaseManager.today(),
            vendorName: order.vendorName, vendorCode: order.vendorCode, method: order.method,
            currency: order.currency || 'JPY',
            // 為替は前回の値を初期値に（支払額は新しく入れてもらう）
            fxRate: order.currency && order.currency !== 'JPY' ? (PurchaseManager.rateOf(order) || '') : 1,
            memo: order.memo || '',
            // 前回の添付（送った図面など）も引き継ぐ。ファイルはコピーせず、同じものを指す
            attachments: (order.attachments || []).map(a => ({ ...a, fromOrderId: order.id })),
            lines,
            copiedFrom: order.id
        };
    }

    // ------------------------------------------------------------
    // 以前の発注記録（orderRecords）からの引き継ぎ（1回だけ）
    // ------------------------------------------------------------

    async migrateOldRecords(userName = '') {
        const flag = await this.db.get('appSettings', 'purchaseMigratedV1');
        if (flag?.value) return 0;
        const [old, items, parts] = await Promise.all([
            this.db.getAll('orderRecords'), this.getItems(), this.db.getAll('parts')
        ]);
        const ops = [];
        const now = Date.now();
        const partByCode = new Map(parts.map(p => [p.partCode, p]));
        const byName = new Map(items.map(i => [PurchaseManager.nameKey(i.name), i]));
        const methodMap = { 'メール外注': 'メール', '通販': '通販', '電話・FAX': 'FAX' };
        for (const r of old) {
            const part = partByCode.get(r.partCode);
            const matLabel = part && typeof getMaterialLabel === 'function' ? getMaterialLabel(part) : '';
            const name = matLabel || [r.partCode, r.partName].filter(Boolean).join(' ');
            if (!name) continue;
            let item = byName.get(PurchaseManager.nameKey(name));
            if (!item) {
                item = {
                    id: PurchaseManager.newId('PI'), kind: matLabel ? '材料' : '市販品', name,
                    unit: part?.materialUnit || '個', note: '以前の発注記録から作成', createdAt: now, createdBy: userName
                };
                byName.set(PurchaseManager.nameKey(name), item);
                ops.push({ op: 'put', store: 'purchaseItems', data: item });
            }
            const delivered = r.status === 'delivered';
            const d = r.deliveredAt ? new Date(r.deliveredAt) : null;
            ops.push({
                op: 'put', store: 'purchaseOrders', data: {
                    id: `PO_OLD_${r.id}`,
                    orderDate: r.orderDate || '', orderedBy: '', vendorName: r.supplier || '', vendorCode: r.supplierCode || '',
                    method: methodMap[r.orderMethod] || (r.orderMethod ? 'その他' : ''),
                    status: delivered ? PURCHASE_STATUS.ARRIVED : PURCHASE_STATUS.ORDERED,
                    vendorOrderNo: '', currency: 'JPY', fxRate: 1, paidForeign: '', paidJPY: '', shipping: '',
                    expectedDate: r.expectedDeliveryDate || '',
                    arrivedDate: d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '',
                    memo: r.memo || '', attachments: [],
                    lines: [{
                        lineId: PurchaseManager.newId('L'), itemId: item.id, itemName: item.name, itemKind: item.kind,
                        description: r.partName || '', url: r.orderLink || '', qty: PurchaseManager.num(r.orderQuantity),
                        unit: item.unit || '個', unitPrice: '', partCode: r.partCode || '',
                        yield: PurchaseManager.num(part?.materialYield) || 1, drawingRev: '',
                        // 以前の仕組みは到着で在庫を足していないが、すでに手で調整済みのはずなので二重に足さない
                        stockAdded: delivered
                    }],
                    createdAt: r.createdAt || now, createdBy: '以前の発注記録', updatedAt: now, updatedBy: userName,
                    migratedFrom: r.id
                }
            });
        }
        ops.push({ op: 'put', store: 'appSettings', data: { key: 'purchaseMigratedV1', value: true, at: now, count: old.length } });
        await this.db.batch(ops);
        return old.length;
    }

    // ------------------------------------------------------------
    // 仕入先マスタを構成表（部品マスタの仕入先）に合わせる
    // ------------------------------------------------------------

    /** 部品マスタにあって仕入先マスタに無い仕入先を登録する。登録した件数を返す */
    async importSuppliersFromParts() {
        const [parts, suppliers] = await Promise.all([this.db.getAll('parts'), this.db.getAll('suppliers')]);
        const have = new Set(suppliers.map(s => s.supplierCode));
        const haveName = new Set(suppliers.map(s => PurchaseManager.nameKey(s.supplierName)));
        const add = new Map();
        for (const p of parts) {
            const name = String(p.supplier || '').trim();
            const code = String(p.supplierCode || '').trim();
            if (!name && !code) continue;
            const key = code || `NAME_${PurchaseManager.nameKey(name)}`;
            if (have.has(key) || add.has(key)) continue;
            if (!code && haveName.has(PurchaseManager.nameKey(name))) continue;
            add.set(key, new Supplier({ supplierCode: key, supplierName: name || code, notes: '構成表から登録' }).toObject());
        }
        if (add.size) await this.db.batch([...add.values()].map(data => ({ op: 'put', store: 'suppliers', data })));
        return add.size;
    }
}

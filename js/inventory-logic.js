/**
 * 在庫ロジック管理クラス
 * 工程完了入力と上流工程の自動減算を担当
 */
class InventoryLogic {
    constructor() {
        this.db = db;
    }

    /**
     * 工程完了入力を実行
     * @param {string} productCode - 製品番号
     * @param {string} process - 完了した工程（A, B, C...）
     * @param {number} completedQuantity - 完了数
     * @returns {Promise<object>} 実行結果
     */
    async processCompletion(productCode, process, completedQuantity) {
        try {
            // 1. 製品が存在するか確認
            const product = await this.db.get('products', productCode);
            if (!product) {
                throw new Error(`製品番号 ${productCode} が見つかりません`);
            }

            // 2. 該当製品のすべての部品を取得
            const allParts = await this.db.getByIndex('parts', 'productCode', productCode);
            if (allParts.length === 0) {
                throw new Error(`製品 ${productCode} に紐づく部品が登録されていません`);
            }

            // 3. 完了工程の部品を特定
            const completedPart = allParts.find(p => p.process === process);
            if (!completedPart) {
                throw new Error(`工程 ${process} の部品が見つかりません`);
            }

            // 4. 上流工程の部品を特定
            const upstreamProcesses = ModelUtils.getUpstreamProcesses(process);
            const upstreamParts = allParts.filter(p => upstreamProcesses.includes(p.process));

            // 5. 在庫変更のシミュレーション
            const changes = await this.simulateStockChanges(
                completedPart,
                upstreamParts,
                completedQuantity
            );

            // 6. 在庫不足チェック
            const insufficientStock = changes.filter(c => c.newStock < 0);
            if (insufficientStock.length > 0) {
                const errors = insufficientStock.map(c =>
                    `部品 ${c.partCode} (${c.partName}): 必要数 ${Math.abs(c.changeAmount)} に対して在庫 ${c.currentStock} が不足`
                );
                throw new Error('在庫不足:\n' + errors.join('\n'));
            }

            // 7. 在庫更新を実行
            await this.applyStockChanges(changes, process, completedQuantity);

            return {
                success: true,
                message: `工程 ${process} の完了処理が完了しました`,
                changes: changes
            };

        } catch (error) {
            return {
                success: false,
                message: error.message,
                changes: []
            };
        }
    }

    /**
     * 在庫変更をシミュレーション
     * @param {object} completedPart - 完了工程の部品
     * @param {Array<object>} upstreamParts - 上流工程の部品
     * @param {number} completedQuantity - 完了数
     * @returns {Promise<Array>} 変更予定の配列
     */
    async simulateStockChanges(completedPart, upstreamParts, completedQuantity) {
        const changes = [];

        // 完了工程の在庫を増加
        const completedInventory = await this.db.get('inventory', completedPart.partCode) ||
            new Inventory(completedPart.partCode, 0).toObject();

        const completedIncrease = completedQuantity * completedPart.quantity;
        changes.push({
            partCode: completedPart.partCode,
            partName: completedPart.partName,
            process: completedPart.process,
            changeType: 'increase',
            changeAmount: completedIncrease,
            currentStock: completedInventory.currentStock,
            newStock: completedInventory.currentStock + completedIncrease
        });

        // 上流工程の在庫を減少
        for (const upstreamPart of upstreamParts) {
            const upstreamInventory = await this.db.get('inventory', upstreamPart.partCode) ||
                new Inventory(upstreamPart.partCode, 0).toObject();

            const decrease = completedQuantity * upstreamPart.quantity;
            changes.push({
                partCode: upstreamPart.partCode,
                partName: upstreamPart.partName,
                process: upstreamPart.process,
                changeType: 'decrease',
                changeAmount: -decrease,
                currentStock: upstreamInventory.currentStock,
                newStock: upstreamInventory.currentStock - decrease
            });
        }

        return changes;
    }

    /**
     * 在庫変更を適用
     * @param {Array} changes - 変更内容の配列
     * @param {string} relatedProcess - 関連工程
     * @param {number} completedQuantity - 完了数
     * @returns {Promise<void>}
     */
    async applyStockChanges(changes, relatedProcess, completedQuantity) {
        await this.db.transaction(['inventory', 'stockHistory'], (transaction) => {
            const inventoryStore = transaction.objectStore('inventory');
            const historyStore = transaction.objectStore('stockHistory');

            for (const change of changes) {
                // 在庫更新
                const inventoryData = {
                    partCode: change.partCode,
                    currentStock: change.newStock,
                    updatedAt: Date.now()
                };
                inventoryStore.put(inventoryData);

                // 履歴記録
                const historyData = new StockHistory(
                    change.partCode,
                    '工程完了',
                    change.changeAmount,
                    change.currentStock,
                    change.newStock,
                    `工程 ${relatedProcess} 完了: ${completedQuantity}個`,
                    relatedProcess
                ).toObject();
                historyStore.add(historyData);
            }
        });
    }

    /**
     * 在庫を直接編集
     * @param {string} partCode - 部品番号
     * @param {number} newStock - 新しい在庫数
     * @param {string} reason - 変更理由
     * @returns {Promise<object>} 実行結果
     */
    async directStockEdit(partCode, newStock, reason) {
        try {
            // 1. 部品の存在確認（getAll経由で検索）
            const allParts = await this.db.getAll('parts');
            const part = allParts.find(p => p.partCode === partCode);
            if (!part) {
                throw new Error(`部品番号 ${partCode} が見つかりません`);
            }

            // 2. 変更理由のチェック（任意なので削除）

            // 3. 現在の在庫を取得
            const currentInventory = await this.db.get('inventory', partCode) ||
                new Inventory(partCode, 0).toObject();

            const previousStock = currentInventory.currentStock;
            const changeAmount = newStock - previousStock;

            // 4. 在庫更新と履歴記録
            await this.db.transaction(['inventory', 'stockHistory'], (transaction) => {
                const inventoryStore = transaction.objectStore('inventory');
                const historyStore = transaction.objectStore('stockHistory');

                // 在庫更新
                inventoryStore.put({
                    partCode: partCode,
                    currentStock: newStock,
                    updatedAt: Date.now()
                });

                // 履歴記録
                const historyData = new StockHistory(
                    partCode,
                    '直接編集',
                    changeAmount,
                    previousStock,
                    newStock,
                    reason || '理由なし', // 空の場合デフォルト値
                    ''
                ).toObject();
                historyStore.add(historyData);
            });

            return {
                success: true,
                message: '在庫を更新しました',
                change: {
                    partCode: partCode,
                    partName: part.partName,
                    previousStock: previousStock,
                    newStock: newStock,
                    changeAmount: changeAmount
                }
            };

        } catch (error) {
            return {
                success: false,
                message: error.message,
                change: null
            };
        }
    }

    /**
     * 部品の在庫情報を取得（部品情報と在庫を結合）
     * @param {string} partCode - 部品番号
     * @returns {Promise<object>} 部品と在庫の結合情報
     */
    async getPartWithInventory(partCode) {
        const parts = await this.db.getByIndex('parts', 'partCode', partCode);
        const part = parts[0] || null;
        const inventory = await this.db.get('inventory', partCode);

        if (!part) {
            return null;
        }

        return {
            ...part,
            currentStock: inventory ? inventory.currentStock : 0,
            inventoryUpdatedAt: inventory ? inventory.updatedAt : null
        };
    }

    /**
     * 製品のすべての部品の在庫情報を取得
     * @param {string} productCode - 製品番号
     * @returns {Promise<Array>} 部品と在庫の結合情報の配列
     */
    async getProductPartsWithInventory(productCode) {
        const parts = await this.db.getByIndex('parts', 'productCode', productCode);

        const partsWithInventory = await Promise.all(
            parts.map(async (part) => {
                const inventory = await this.db.get('inventory', part.partCode);
                return {
                    ...part,
                    currentStock: inventory ? inventory.currentStock : 0,
                    inventoryUpdatedAt: inventory ? inventory.updatedAt : null
                };
            })
        );

        // 工程順にソート
        return partsWithInventory.sort((a, b) =>
            ModelUtils.getProcessOrder(a.process) - ModelUtils.getProcessOrder(b.process)
        );
    }

    /**
     * すべての在庫情報を取得（部品情報と結合）
     * @returns {Promise<Array>} すべての部品と在庫の結合情報
     */
    async getAllInventory() {
        const parts = await this.db.getAll('parts');

        const inventory = await Promise.all(
            parts.map(async (part) => {
                const inv = await this.db.get('inventory', part.partCode);
                return {
                    ...part,
                    currentStock: inv ? inv.currentStock : 0,
                    inventoryUpdatedAt: inv ? inv.updatedAt : null
                };
            })
        );

        return inventory;
    }

    /**
     * 在庫履歴を取得（フィルタ付き）
     * @param {object} filters - フィルタ条件
     * @returns {Promise<Array>} 履歴データの配列
     */
    async getStockHistory(filters = {}) {
        let history = await this.db.getAll('stockHistory');

        // 部品番号でフィルタ
        if (filters.partCode) {
            history = history.filter(h => h.partCode === filters.partCode);
        }

        // 変更区分でフィルタ
        if (filters.changeType) {
            history = history.filter(h => h.changeType === filters.changeType);
        }

        // 日付範囲でフィルタ
        if (filters.startDate) {
            const startTime = new Date(filters.startDate).getTime();
            history = history.filter(h => h.createdAt >= startTime);
        }

        if (filters.endDate) {
            const endTime = new Date(filters.endDate).getTime() + 86400000; // +1日
            history = history.filter(h => h.createdAt < endTime);
        }

        // 新しい順にソート
        history.sort((a, b) => b.createdAt - a.createdAt);

        // 部品名を付与
        const historyWithPartNames = await Promise.all(
            history.map(async (h) => {
                const partResults = await this.db.getByIndex('parts', 'partCode', h.partCode);
                const part = partResults[0] || null;
                return {
                    ...h,
                    partName: part ? part.partName : '不明',
                    process: part ? part.process : ''
                };
            })
        );

        return historyWithPartNames;
    }

    /**
     * 注残在庫を計算
     * 注残在庫 = 現在庫 - Σ(構成数 × 該当する製品の出荷数)
     * ※ 出荷日を過ぎてまだ出荷していない予定（遅れ）も差し引く
     * @param {string} partCode - 部品番号
     * @returns {Promise<number>} 注残在庫
     */
    async calculateOrderRemainingStock(partCode) {
        try {
            // 現在庫を取得
            const inventory = await this.db.get('inventory', partCode);
            const currentStock = inventory?.currentStock || 0;

            // この部品を含む全ての製品を取得
            const parts = await this.db.getByIndex('parts', 'partCode', partCode);

            let reservedStock = 0;
            for (const part of parts) {
                // この製品の出荷予定を取得
                const shipments = await this.db.getByIndex('shipmentSchedules', 'productCode', part.productCode);

                // 未出荷の出荷予定の合計（取消・完了は除く。出荷日を過ぎた遅れも含める）
                for (const shipment of shipments.filter(x => isActiveShipment(x))) {
                    reservedStock += part.quantity * shipment.shipmentQuantity;
                }
            }

            return currentStock - reservedStock;
        } catch (error) {
            console.error('注残在庫の計算に失敗:', error);
            return 0;
        }
    }

    /**
     * 期限切れ出荷予定を処理
     * 出荷日の翌日になった出荷予定を自動的に処理（在庫減算＆削除）
     * @returns {Promise<number>} 処理した出荷予定の件数
     */
    async processExpiredShipments() {
        try {
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            const allShipments = await this.db.getAll('shipmentSchedules');

            // 出荷日の翌日になった出荷予定を抽出
            const expiredShipments = allShipments.filter(s => {
                const shipDate = new Date(s.shipmentDate);
                const nextDay = new Date(shipDate);
                nextDay.setDate(nextDay.getDate() + 1);
                nextDay.setHours(0, 0, 0, 0);
                return today >= nextDay;
            });

            // 各出荷予定を処理
            for (const shipment of expiredShipments) {
                await this.executeShipment(shipment);
                await this.db.delete('shipmentSchedules', shipment.id);
                console.log(`出荷予定を処理: ${shipment.productName} (${shipment.productCode}) ${shipment.shipmentQuantity}個`);
            }

            return expiredShipments.length;
        } catch (error) {
            console.error('期限切れ出荷予定の処理に失敗:', error);
            return 0;
        }
    }

    /**
     * 出荷を実行（在庫減算と履歴記録）
     * @param {object} shipment - 出荷予定オブジェクト
     * @returns {Promise<void>}
     */
    async executeShipment(shipment) {
        try {
            // この製品の全部品を取得
            const parts = await this.db.getByIndex('parts', 'productCode', shipment.productCode);

            for (const part of parts) {
                // 在庫を取得
                const inventory = await this.db.get('inventory', part.partCode);
                const currentStock = inventory?.currentStock || 0;
                const deduction = part.quantity * shipment.shipmentQuantity;
                const newStock = currentStock - deduction;

                // 在庫を更新
                await this.db.put('inventory', {
                    partCode: part.partCode,
                    currentStock: newStock,
                    updatedAt: Date.now()
                });

                // 履歴を記録
                const history = new StockHistory(
                    part.partCode,
                    '出荷',
                    -deduction,
                    currentStock,
                    newStock,
                    `製品出荷: ${shipment.productName} (${shipment.productCode}) ${shipment.shipmentQuantity}個 [出荷日: ${shipment.shipmentDate}]`,
                    part.process || ''
                );
                await this.db.add('stockHistory', history.toObject());

                console.log(`在庫減算: ${part.partCode} ${currentStock} → ${newStock} (${deduction}個)`);
            }
        } catch (error) {
            console.error('出荷実行に失敗:', error);
            throw error;
        }
    }

    /**
     * CSV一括インポート用の高速在庫更新
     * @param {Array<{partCode: string, newStock: number, partName: string}>} updates - 更新データの配列
     * @returns {Promise<{success: boolean, count: number, message: string}>}
     */
    async bulkStockUpdate(updates) {
        try {
            // サーバーへ 1 回でまとめて送信（全部成功 or 全部取り消し）
            const timestamp = Date.now();
            const ops = updates.map(update => ({
                op: 'put',
                store: 'inventory',
                data: {
                    partCode: update.partCode,
                    currentStock: update.newStock,
                    updatedAt: timestamp
                }
            }));
            const successCount = ops.length;

            // 履歴を1件だけ記録
            const history = new StockHistory(
                'CSV_BULK_IMPORT',
                'CSV一括インポート',
                0,
                0,
                0,
                `CSV一括インポート: ${successCount}件の在庫を更新`,
                ''
            );
            ops.push({ op: 'add', store: 'stockHistory', data: history.toObject() });

            await this.db.batch(ops);

            return {
                success: true,
                count: successCount,
                message: `${successCount}件の在庫を一括更新しました`
            };
        } catch (error) {
            console.error('一括在庫更新に失敗:', error);
            return {
                success: false,
                count: 0,
                message: `一括更新に失敗しました: ${error.message}`
            };
        }
    }

    /**
     * 全在庫情報を一括取得（高速版）
     * DBアクセスを3回のみに抑え、注残在庫もメモリ上で計算する
     * @returns {Promise<Array>} 部品・在庫・注残在庫の結合データ
     */
    /**
     * 判定（現場用）: まだ数えていない部品は「箱を確認」、
     * 数えた部品は 残り＋発注残 と 今後必要な数 を比べて「足りる」か「○個不足」
     * @returns {{kind: 'check'|'ok'|'short', short: number}}
     */
    static judge(count, stock, onOrder, required) {
        if (!count) return { kind: 'check', short: 0 };
        const short = (Number(required) || 0) - ((Number(stock) || 0) + (Number(onOrder) || 0));
        return short > 0 ? { kind: 'short', short } : { kind: 'ok', short: 0 };
    }

    async getAllInventoryBulk() {
        const [parts, allInventory, allShipments, allCounts, allOrders, allRequests] = await Promise.all([
            this.db.getAll('parts'),
            this.db.getAll('inventory'),
            this.db.getAll('shipmentSchedules'),
            this.db.getAll('partCounts'),
            this.db.getAll('purchaseOrders'),
            this.db.getAll('purchaseRequests')
        ]);
        // 依頼中（承認待ち・発注待ち）の発注依頼を部品ごとに数える
        const requestMap = new Map();
        for (const r of allRequests) {
            if (r.status !== REQUEST_STATUS.REQUESTED && r.status !== REQUEST_STATUS.APPROVED) continue;
            const e = requestMap.get(r.partCode) || { n: 0, qty: 0 };
            e.n++;
            e.qty += Number(r.qty) || 0;
            requestMap.set(r.partCode, e);
        }
        const countMap = new Map(allCounts.map(c => [c.partCode, c]));
        // 発注残 = 発注済みでまだ届いていない数（数量 × 部品換算）
        const onOrderMap = PurchaseManager.pendingByPart(allOrders);

        // 在庫をpartCodeキーのMapに変換
        const inventoryMap = new Map(allInventory.map(inv => [inv.partCode, inv.currentStock]));

        // 出荷予定を製品コード別に合計（取消・完了は除く。出荷日を過ぎた遅れも含め、遅れの分は別にも数える）
        const shipmentTotalByProduct = new Map();
        const overdueByProduct = new Map();
        for (const s of allShipments.filter(x => isActiveShipment(x))) {
            const q = Number(s.shipmentQuantity) || 0;
            shipmentTotalByProduct.set(s.productCode, (shipmentTotalByProduct.get(s.productCode) || 0) + q);
            if (isOverdueShipment(s)) overdueByProduct.set(s.productCode, (overdueByProduct.get(s.productCode) || 0) + q);
        }

        // partCodeごとの必要数（今後必要な数。同一partCodeが複数製品にまたがる場合はほかの製品で使う分も足す）
        const reservedByPartCode = new Map();
        const overdueByPartCode = new Map();
        for (const part of parts) {
            const use = Number(part.quantity) || 0;
            const reserved = use * (shipmentTotalByProduct.get(part.productCode) || 0);
            const overdue = use * (overdueByProduct.get(part.productCode) || 0);
            reservedByPartCode.set(part.partCode, (reservedByPartCode.get(part.partCode) || 0) + reserved);
            overdueByPartCode.set(part.partCode, (overdueByPartCode.get(part.partCode) || 0) + overdue);
        }

        return parts.map(part => {
            const currentStock = inventoryMap.get(part.partCode) || 0;
            const reserved = reservedByPartCode.get(part.partCode) || 0;
            const count = countMap.get(part.partCode) || null;   // 数えた記録（無ければ未確認）
            const onOrder = onOrderMap.get(part.partCode) || 0;
            return {
                ...part,
                currentStock,
                orderRemaining: currentStock - reserved,
                required: reserved,                                 // 今後必要な数（ほかの製品の分・遅れも含む）
                overdueRequired: overdueByPartCode.get(part.partCode) || 0,
                onOrder,                                            // 発注済みで未入荷の数
                requested: requestMap.get(part.partCode) || null,   // 依頼中（承認待ち・発注待ち）の件数と数
                count,
                judge: InventoryLogic.judge(count, currentStock, onOrder, reserved)
            };
        });
    }
}


// ─────────────────────────────────────────────
// 部品を数えた記録（partCounts）と、在庫を増減するかどうかの決まり
//  - 数えた日（その日を含む）までの出荷は、在庫から引かない（数えた時点で箱から出ていて、数に入っていないため）
//  - 数えた日より前の到着は、在庫に足さない（数えた時点で箱に入っていて、数に入っているため）
//  - 数えた日と同じ日の到着は、数えたあとに到着処理したものなので足す
// ─────────────────────────────────────────────
const PartCount = {
    /** 数えた日（YYYY-MM-DD、その端末の日付） */
    dateOf(count) {
        if (!count?.countedAt) return '';
        const d = new Date(count.countedAt);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    /** この日付の出荷は、数えた数にもう入っている（在庫から引かない）か */
    coversShipment(count, shipmentDate) {
        const d = PartCount.dateOf(count);
        return !!d && !!shipmentDate && String(shipmentDate).slice(0, 10) <= d;
    },

    /** この日付の到着は、数えた数にもう入っている（在庫に足さない）か */
    coversArrival(count, arrivedDate) {
        const d = PartCount.dateOf(count);
        return !!d && !!arrivedDate && String(arrivedDate).slice(0, 10) < d;
    }
};

// インスタンスをエクスポート
const inventoryLogic = new InventoryLogic();

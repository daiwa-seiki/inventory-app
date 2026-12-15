/**
 * あいまい検索（製品名の予測入力などで使う）
 *
 * 表記ゆれを吸収してから比べる:
 *  - 全角/半角（ＤＰ－ＣＯ３ → dp-co3）、大文字/小文字
 *  - カタカナ/ひらがな（ビーカー ＝ びーかー）
 *  - 空白・ハイフン・長音・中点・括弧などの記号は無視（DP-CO3 ＝ dpco3）
 *
 * 一致の強さ（点数が高いほど上に並べる）:
 *  1000 完全一致 / 900 前方一致 / 800 部分一致 / 600 空白区切りの語がすべて含まれる
 *  300〜 文字が順番どおりに含まれる（飛び飛びでもよい） / 200〜 1〜2文字の打ち間違い程度
 */
const FuzzyMatch = {
    /** 比較用に文字列を整える */
    normalize(s) {
        return String(s ?? '')
            .normalize('NFKC')
            .toLowerCase()
            // カタカナ → ひらがな
            .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
            // 記号・空白を取り除く
            .replace(/[\s\-‐‑‒–—―ー－_・･/／\\.,，、。()（）［］\[\]「」『』【】〈〉<>＜＞:：;；'"“”‘’`]/g, '');
    },

    /** 2文字ずつの組（打ち間違いの判定用） */
    _bigrams(s) {
        const out = [];
        for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
        return out;
    },

    /**
     * query が text にどれだけ合うか（0 = 合わない）
     * @param {string} query - 入力された文字
     * @param {string} text  - 候補の文字（製品名など）
     * @returns {number}
     */
    score(query, text) {
        const q = this.normalize(query);
        const t = this.normalize(text);
        if (!q || !t) return 0;

        if (t === q) return 1000;
        if (t.startsWith(q)) return 900;
        const idx = t.indexOf(q);
        if (idx >= 0) return 800 - Math.min(idx, 50);

        // 空白で区切った語がすべて含まれる（順不同）
        const words = String(query).normalize('NFKC').split(/\s+/).map(w => this.normalize(w)).filter(Boolean);
        if (words.length > 1 && words.every(w => t.includes(w))) return 600;

        let best = 0;

        // 文字が順番どおりに含まれる（例: 「ビカ500」→「ビーカー 500ml」）
        if (q.length >= 2) {
            let pos = -1, gaps = 0, runs = 0;
            let ok = true;
            for (const ch of q) {
                const next = t.indexOf(ch, pos + 1);
                if (next < 0) { ok = false; break; }
                if (pos >= 0 && next !== pos + 1) { gaps += next - pos - 1; runs++; }
                pos = next;
            }
            // 飛びすぎ（ほとんど関係ない文字列）は除外
            if (ok && runs <= Math.max(1, Math.floor(q.length / 2))) {
                best = Math.max(best, 300 + Math.max(0, 100 - gaps * 5 - runs * 10));
            }
        }

        // 打ち間違い（2文字の組の多くが含まれる）。数字だけの入力は誤ヒットが多いので対象外
        if (q.length >= 4 && !/^\d+$/.test(q)) {
            const qb = this._bigrams(q);
            const pool = this._bigrams(t);
            let hit = 0;
            for (const b of qb) {
                const i = pool.indexOf(b);
                if (i >= 0) { hit++; pool.splice(i, 1); }   // 同じ組を二度数えない
            }
            const ratio = hit / qb.length;
            if (ratio >= 0.6) best = Math.max(best, 200 + Math.round(ratio * 90));
        }

        return best;
    },

    /**
     * 候補を点数順に並べて返す
     * @param {string} query
     * @param {Array} items
     * @param {(item) => string[]} fields - 比べる文字列（製品名・製品番号など）
     * @param {object} [opt]
     * @param {number} [opt.limit=10]
     * @param {(item) => number} [opt.bonus] - 追加点（よく使う候補を上にするなど）
     * @returns {Array<{item, score}>}
     */
    search(query, items, fields, opt = {}) {
        const limit = opt.limit ?? 10;
        const out = [];
        for (const item of items) {
            let s = 0;
            for (const f of fields(item)) s = Math.max(s, this.score(query, f));
            if (s <= 0) continue;
            out.push({ item, score: s + (opt.bonus ? opt.bonus(item) : 0) });
        }
        out.sort((a, b) => b.score - a.score);
        return out.slice(0, limit);
    }
};

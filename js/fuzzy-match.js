/**
 * あいまい検索（アプリ内のすべての検索・絞り込み・予測入力で使う）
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
    _cache: new Map(),

    /** 比較用に文字列を整える（同じ文字列は使い回す） */
    normalize(s) {
        const src = String(s ?? '');
        let v = this._cache.get(src);
        if (v === undefined) {
            if (this._cache.size > 50000) this._cache.clear();
            v = this._norm(src);
            this._cache.set(src, v);
        }
        return v;
    },

    _norm(src) {
        return src
            .normalize('NFKC')
            .toLowerCase()
            // カタカナ → ひらがな
            .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
            // 記号・空白を取り除く
            .replace(/[\s\-‐‑‒–—―ー－_・･/／\\.,，、。()（）［］\[\]「」『』【】〈〉<>＜＞:：;；'"“”‘’`]/g, '');
    },

    /**
     * 部分一致（表記ゆれを無視）
     *  - 空白で区切ると「すべての語を含む」（順不同）: 「ビーカー 500」→「500ml ビーカー」も一致
     *  - 記号だけの入力など、整えると空になる場合は、そのままの文字で比べる
     */
    has(text, query) {
        const raw = String(query ?? '').trim();
        if (!raw) return true;
        const words = raw.normalize('NFKC').split(/\s+/).filter(Boolean);
        const t = this.normalize(text);
        return words.every(w => {
            const q = this.normalize(w);
            if (!q) return String(text ?? '').toLowerCase().includes(w.toLowerCase());
            return t.includes(q);
        });
    },

    /** どれか1つに部分一致 */
    hasAny(values, query) {
        return values.some(v => this.has(v, query));
    },

    /** 文字が順番どおりに含まれる（飛び飛びでもよい。表記ゆれを無視） */
    hasInOrder(text, query) {
        const q = this.normalize(query);
        const t = this.normalize(text);
        if (!q || !t) return false;
        let pos = -1;
        for (const ch of q) {
            pos = t.indexOf(ch, pos + 1);
            if (pos < 0) return false;
        }
        return true;
    },

    /**
     * 元の文字列のどこに一致したか（候補の強調表示用）
     * @returns {{start: number, end: number} | null}
     */
    locate(text, query) {
        const src = String(text ?? '');
        const q = this.normalize(query);
        if (!q) return null;
        let norm = '';
        const starts = [], ends = [];
        let i = 0;
        for (const ch of src) {
            const len = ch.length;
            const piece = this._norm(ch);
            // 半角の濁点・半濁点（ｶﾞ）は前の文字とくっつける
            if ((piece === '\u3099' || piece === '\u309a') && norm) {
                const last = norm.slice(-1);
                norm = norm.slice(0, -1) + (last + piece).normalize('NFC');
                ends[ends.length - 1] = i + len;
            } else {
                for (const c of piece) {
                    norm += c;
                    starts.push(i);
                    ends.push(i + len);
                }
            }
            i += len;
        }
        const idx = norm.indexOf(q);
        if (idx < 0) return null;
        return { start: starts[idx], end: ends[idx + q.length - 1] };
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

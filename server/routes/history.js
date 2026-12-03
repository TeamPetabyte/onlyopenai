// history.js — ประวัติการใช้ (คิดราคาผ่าน lib/pricing-sql)
const express = require('express');

module.exports = function (ctx) {
const router = express.Router();
const {
    pool,
    PRICING_COST_EXPR,
    PRICING_LATERAL_JOIN,
    PRICING_PRICE_EXPR_RAW,
    requireAdmin,
    requireAuth,
    safeError,
} = ctx;
router.get('/api/history', requireAuth, async (req, res) => {
    // alias คอลัมน์ให้ frontend; cost คำนวณจาก token × tbl_pricing
    try {
        // user ธรรมดาอ่านได้เฉพาะของตัวเอง — query userId เชื่อได้เฉพาะ admin
        const isAdmin = req.session.role === 'admin' || req.session.role === 'trainer';
        const userId = isAdmin ? req.query.userId : req.session.userId;
        let r;
        if (userId) {
            r = await pool.query(`
                SELECT r.*,
                       r.input_param  AS prompt,
                       r.output_param AS response,
                       r.input_cached_tokens     AS cached_tokens,
                       r.output_reasoning_tokens AS reasoning_tokens,
                       ${PRICING_COST_EXPR} AS cost,
                       u.username, (u.name||' '||u.surname) AS display_name
                FROM tbl_response r
                LEFT JOIN tbl_user    u ON r.user_id    = u.user_id
                LEFT JOIN tbl_project p ON r.project_id = p.project_id
                ${PRICING_LATERAL_JOIN}
                WHERE r.user_id = $1
                ORDER BY r.created_at DESC LIMIT 100`, [userId]);
        } else {
            r = await pool.query(`
                -- every row (the admin totals sum these); text only for the 20 newest per user,
                -- the most the usage page shows
                SELECT r.response_id, r.project_id, r.model, r.created_at, r.user_id,
                       r.input_tokens, r.output_tokens, r.total_tokens, p.project_name,
                       CASE WHEN ROW_NUMBER() OVER w <= 20 THEN r.input_param  END AS prompt,
                       CASE WHEN ROW_NUMBER() OVER w <= 20 THEN r.output_param END AS response,
                       r.input_cached_tokens     AS cached_tokens,
                       r.output_reasoning_tokens AS reasoning_tokens,
                       ${PRICING_COST_EXPR} AS cost,
                       u.username, (u.name||' '||u.surname) AS display_name
                FROM tbl_response r
                JOIN tbl_project p ON r.project_id = p.project_id
                LEFT JOIN tbl_user u ON r.user_id = u.user_id
                ${PRICING_LATERAL_JOIN}
                WINDOW w AS (PARTITION BY r.user_id ORDER BY r.created_at DESC)
                ORDER BY r.created_at DESC`);
        }
        // the list is capped; the usage summary needs the real totals
        let totals;
        if (userId) {
            const t = await pool.query(`
                SELECT COUNT(*) AS requests,
                       COALESCE(SUM(r.input_tokens + r.output_tokens), 0) AS tokens,
                       ROUND(COALESCE(SUM(${PRICING_PRICE_EXPR_RAW}), 0)::numeric, 2) AS cost
                FROM tbl_response r
                ${PRICING_LATERAL_JOIN}
                WHERE r.user_id = $1`, [userId]);
            totals = { requests: Number(t.rows[0].requests), tokens: Number(t.rows[0].tokens), cost: Number(t.rows[0].cost) };
        }
        res.json({ ok: true, history: r.rows, totals });
    } catch (e) { res.status(500).json({ ok: false, ...safeError(e, req) }); }
});

// DELETE /api/history  — ล้าง log (admin)
router.delete('/api/history', requireAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM tbl_response');
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ ok: false, ...safeError(e, req) }); }
});

// POST /api/history  — บันทึกหลังรัน skill
router.post('/api/history', requireAuth, async (req, res) => {
    // DEPRECATED no-op — การหักเงินอยู่ที่ /api/chat; เหลือไว้กัน 404
    res.json({ ok: true, deducted: false, deprecated: true });
});



return router;
};

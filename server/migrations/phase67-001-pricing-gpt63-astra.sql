-- Phase 67: gpt-6.3-astra pricing (released 2026-12-11, same Standard rate as gpt-6.2-astra).
-- cost = $8 / $0.40 / $40 per 1M at FX 35 THB/USD, per 1K tokens → 0.28 / 0.014 / 1.40.
-- price = cost x5 (80% margin), the convention since phase62-001.
-- Idempotent: only inserts if no active row exists for the model.

INSERT INTO tbl_pricing
    (model, input_cost, cached_cost, output_cost,
     input_price, cached_price, output_price, effective_from, note)
SELECT 'gpt-6.3-astra', 0.28, 0.014, 1.40, 0.28 * 5, 0.014 * 5, 1.40 * 5, NOW(),
       'gpt-6.3-astra: OpenAI $8/$0.4/$40 per 1M (FX35). Price = cost x5 (80% margin).'
WHERE NOT EXISTS (
    SELECT 1 FROM tbl_pricing WHERE model = 'gpt-6.3-astra' AND effective_to IS NULL
);

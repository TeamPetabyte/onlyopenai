-- Phase 66: gpt-6.2-astra, gpt-6.2-sol and gpt-6.1-terra pricing.
-- cost = OpenAI's published Standard rate per 1M (input / cached / output) at FX 35 THB/USD,
-- expressed per 1K tokens, same as phase65-001:
--   gpt-6.2-astra  $8 / $0.40 / $40 → 0.28  / 0.014   / 1.40
--   gpt-6.2-sol    $2 / $0.10 / $10 → 0.07  / 0.0035  / 0.35
--   gpt-6.1-terra  $1 / $0.05 / $5  → 0.035 / 0.00175 / 0.175
-- price = cost x5 (80% margin), the convention since phase62-001.
-- Idempotent: only inserts if no active row exists for the model.

INSERT INTO tbl_pricing
    (model, input_cost, cached_cost, output_cost,
     input_price, cached_price, output_price, effective_from, note)
SELECT v.model, v.ic, v.cc, v.oc, v.ic * 5, v.cc * 5, v.oc * 5, NOW(), v.note
FROM (VALUES
    ('gpt-6.2-astra', 0.28,  0.014,   1.40,  'gpt-6.2-astra: OpenAI $8/$0.4/$40 per 1M (FX35). Price = cost x5 (80% margin).'),
    ('gpt-6.2-sol',   0.07,  0.0035,  0.35,  'gpt-6.2-sol: OpenAI $2/$0.1/$10 per 1M (FX35). Price = cost x5 (80% margin).'),
    ('gpt-6.1-terra', 0.035, 0.00175, 0.175, 'gpt-6.1-terra: OpenAI $1/$0.05/$5 per 1M (FX35). Price = cost x5 (80% margin).')
) AS v(model, ic, cc, oc, note)
WHERE NOT EXISTS (
    SELECT 1 FROM tbl_pricing p WHERE p.model = v.model AND p.effective_to IS NULL
);

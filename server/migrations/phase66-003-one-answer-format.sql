-- Phase 66: review skills drop the old <analysis>/<code> output template and the
-- "full ABAP code after each modification step" line. gpt-6.2-sol followed them and
-- printed the program six times inside tags; the shared "Answer format for a code fix"
-- is now the only format. Touches only an <output_format> block that OPENS with <analysis>
-- (any skill, including ones a trainer made); the rest of each prompt is untouched.
-- The first quantifier is non-greedy on purpose: Postgres takes greediness from it, and a greedy
-- one would swallow everything up to the LAST </output_format> in the prompt.
-- History row first; a no-op where the template is already gone.

INSERT INTO tbl_prompt_history (prompt_id, action, label, description, content, changed_by)
SELECT id, 'update', label, description, content, 'phase66-003'
  FROM tbl_prompt
 WHERE content ~ '<output_format>\s*<analysis>'
    OR content LIKE '%Put the full ABAP code in your response after each modification step%';

UPDATE tbl_prompt
   SET content = regexp_replace(content,
           '<output_format>\s*?<analysis>.*?</output_format>',
           $q$<output_format>
Follow the "Answer format for a code fix" section: a short summary, then "⚠️ Needs your decision" if there is anything to ask, then ONE fenced ```abap block with the complete corrected file. No <analysis> or <code> tags.
</output_format>$q$),
       updated_at = NOW(), updated_by = 'phase66-003'
 WHERE content ~ '<output_format>\s*<analysis>';

UPDATE tbl_prompt
   SET content = replace(content,
           $q$Put the full ABAP code in your response after each modification step; do not use placeholders like [... Rest of the code remains unchanged ...].$q$,
           $q$Put the full ABAP code in your response once, after all steps; do not use placeholders like [... Rest of the code remains unchanged ...].$q$),
       updated_at = NOW(), updated_by = 'phase66-003'
 WHERE content LIKE '%Put the full ABAP code in your response after each modification step%';

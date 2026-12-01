-- Phase 66: unused DATA/CONSTANTS/TYPES are deleted when local, or program-level in a standalone
-- REPORT with no INCLUDEs; anywhere else (includes, TOP, function groups, module pools) ask.
-- gpt-6.2-sol read "local variable" literally and kept an unused report-level DATA while
-- gpt-6.1-sol deleted it; user chose this rule 2026-12-01.
-- Targeted replace(), same as phase61-001, so a trainer's
-- other edits survive; a no-op where the sentence is already gone.

INSERT INTO tbl_prompt_history (prompt_id, action, label, description, content, changed_by)
SELECT id, 'update', label, description, content, 'phase66-002'
  FROM tbl_prompt
 WHERE id = 'abap_best_practice'
   AND content LIKE '%Delete unused local variables that this file proves nothing references.%';

UPDATE tbl_prompt SET content = replace(content, $q$Delete unused local variables that this file proves nothing references.$q$, $q$Delete unused DATA, CONSTANTS and TYPES declarations that this file proves nothing references: local ones always, program-level ones only in a standalone report (the file starts with REPORT and has no INCLUDE statements). In an include, a TOP include, a function group, a module pool or a report with INCLUDEs, code outside this file may use a program-level declaration: list those under "⚠️ Needs your decision" instead.$q$), updated_at = NOW(), updated_by = 'phase66-002'
 WHERE id = 'abap_best_practice'
   AND content LIKE '%Delete unused local variables that this file proves nothing references.%';

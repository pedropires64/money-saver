-- ─────────────────────────────────────────────────────────────────────────
-- Caixa de revisão — nome do titular (Definições → Bancos).
--
-- Uma transferência entre duas contas próprias ligadas só é juntada
-- automaticamente quando o nome do titular aparece num dos lados (ou é um
-- câmbio); sem ele fica como "Possível transferência", a confirmar.
-- As políticas de app_settings (só o próprio utilizador) já cobrem a coluna.
-- ─────────────────────────────────────────────────────────────────────────

alter table public.app_settings
  add column holder_name text check (holder_name is null or char_length(holder_name) <= 120);

-- Novo tipo de bem: relógio ('watch'). Só alarga o check do tipo; os bens
-- existentes ficam como estão.
alter table public.assets drop constraint if exists assets_type_check;
alter table public.assets
  add constraint assets_type_check check (type in ('property', 'vehicle', 'watch', 'other'));

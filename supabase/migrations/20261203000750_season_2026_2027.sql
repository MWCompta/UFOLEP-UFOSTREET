-- Saison 2026-2027 et ses quatre modèles de catégories officiels.
-- Les saisons sont livrées par migration (et non par le seed) : une base reconstruite
-- par `supabase db push` a ainsi une saison courante. Idempotent (on conflict do nothing).

insert into public.seasons (label, starts_on, ends_on, is_current) values
  ('2026-2027', '2026-09-01', '2027-08-31', true)
on conflict (label) do nothing;

insert into public.category_templates (season_id, code, label, birth_year_min, birth_year_max, gender_rule, sort_order)
select s.id, v.code, v.label, v.ymin, v.ymax, v.gender_rule, v.sort_order
from public.seasons s,
(values
  ('u14_mixte', '11-14 ans (possiblement mixte)', 2013, 2016, 'mixed', 1),
  ('u17_mixte', '15-17 ans (possiblement mixte)', 2010, 2012, 'mixed', 2),
  ('u14_feminin', '11-14 ans féminin', 2013, 2016, 'female', 3),
  ('u17_feminin', '15-17 ans féminin', 2010, 2012, 'female', 4)
) as v (code, label, ymin, ymax, gender_rule, sort_order)
where s.label = '2026-2027'
on conflict (season_id, code) do nothing;

-- Seed : dispositif et comités (un par département).

insert into public.programs (slug, name, theme) values
  ('ufostreet', 'UFOSTREET', '{"colors":{"primary":"#111111","onPrimary":"#FFFFFF","secondary":"#FFD400","onSecondary":"#111111","accent":"#E4002B","background":"#FFFFFF","surface":"#F4F4F4","text":"#111111","muted":"#4B5563"},"fonts":{"heading":"Bebas Neue","body":"Inter"},"logoPath":null}'::jsonb)
on conflict (slug) do nothing;

insert into public.committees (code, name, department, region) values
  ('01', 'Comité UFOLEP Ain', 'Ain', 'Auvergne-Rhône-Alpes'),
  ('02', 'Comité UFOLEP Aisne', 'Aisne', 'Hauts-de-France'),
  ('03', 'Comité UFOLEP Allier', 'Allier', 'Auvergne-Rhône-Alpes'),
  ('04', 'Comité UFOLEP Alpes-de-Haute-Provence', 'Alpes-de-Haute-Provence', 'Provence-Alpes-Côte d''Azur'),
  ('05', 'Comité UFOLEP Hautes-Alpes', 'Hautes-Alpes', 'Provence-Alpes-Côte d''Azur'),
  ('06', 'Comité UFOLEP Alpes-Maritimes', 'Alpes-Maritimes', 'Provence-Alpes-Côte d''Azur'),
  ('07', 'Comité UFOLEP Ardèche', 'Ardèche', 'Auvergne-Rhône-Alpes'),
  ('08', 'Comité UFOLEP Ardennes', 'Ardennes', 'Grand Est'),
  ('09', 'Comité UFOLEP Ariège', 'Ariège', 'Occitanie'),
  ('10', 'Comité UFOLEP Aube', 'Aube', 'Grand Est'),
  ('11', 'Comité UFOLEP Aude', 'Aude', 'Occitanie'),
  ('12', 'Comité UFOLEP Aveyron', 'Aveyron', 'Occitanie'),
  ('13', 'Comité UFOLEP Bouches-du-Rhône', 'Bouches-du-Rhône', 'Provence-Alpes-Côte d''Azur'),
  ('14', 'Comité UFOLEP Calvados', 'Calvados', 'Normandie'),
  ('15', 'Comité UFOLEP Cantal', 'Cantal', 'Auvergne-Rhône-Alpes'),
  ('16', 'Comité UFOLEP Charente', 'Charente', 'Nouvelle-Aquitaine'),
  ('17', 'Comité UFOLEP Charente-Maritime', 'Charente-Maritime', 'Nouvelle-Aquitaine'),
  ('18', 'Comité UFOLEP Cher', 'Cher', 'Centre-Val de Loire'),
  ('19', 'Comité UFOLEP Corrèze', 'Corrèze', 'Nouvelle-Aquitaine'),
  ('21', 'Comité UFOLEP Côte-d''Or', 'Côte-d''Or', 'Bourgogne-Franche-Comté'),
  ('22', 'Comité UFOLEP Côtes-d''Armor', 'Côtes-d''Armor', 'Bretagne'),
  ('23', 'Comité UFOLEP Creuse', 'Creuse', 'Nouvelle-Aquitaine'),
  ('24', 'Comité UFOLEP Dordogne', 'Dordogne', 'Nouvelle-Aquitaine'),
  ('25', 'Comité UFOLEP Doubs', 'Doubs', 'Bourgogne-Franche-Comté'),
  ('26', 'Comité UFOLEP Drôme', 'Drôme', 'Auvergne-Rhône-Alpes'),
  ('27', 'Comité UFOLEP Eure', 'Eure', 'Normandie'),
  ('28', 'Comité UFOLEP Eure-et-Loir', 'Eure-et-Loir', 'Centre-Val de Loire'),
  ('29', 'Comité UFOLEP Finistère', 'Finistère', 'Bretagne'),
  ('2A', 'Comité UFOLEP Corse-du-Sud', 'Corse-du-Sud', 'Corse'),
  ('2B', 'Comité UFOLEP Haute-Corse', 'Haute-Corse', 'Corse'),
  ('30', 'Comité UFOLEP Gard', 'Gard', 'Occitanie'),
  ('31', 'Comité UFOLEP Haute-Garonne', 'Haute-Garonne', 'Occitanie'),
  ('32', 'Comité UFOLEP Gers', 'Gers', 'Occitanie'),
  ('33', 'Comité UFOLEP Gironde', 'Gironde', 'Nouvelle-Aquitaine'),
  ('34', 'Comité UFOLEP Hérault', 'Hérault', 'Occitanie'),
  ('35', 'Comité UFOLEP Ille-et-Vilaine', 'Ille-et-Vilaine', 'Bretagne'),
  ('36', 'Comité UFOLEP Indre', 'Indre', 'Centre-Val de Loire'),
  ('37', 'Comité UFOLEP Indre-et-Loire', 'Indre-et-Loire', 'Centre-Val de Loire'),
  ('38', 'Comité UFOLEP Isère', 'Isère', 'Auvergne-Rhône-Alpes'),
  ('39', 'Comité UFOLEP Jura', 'Jura', 'Bourgogne-Franche-Comté'),
  ('40', 'Comité UFOLEP Landes', 'Landes', 'Nouvelle-Aquitaine'),
  ('41', 'Comité UFOLEP Loir-et-Cher', 'Loir-et-Cher', 'Centre-Val de Loire'),
  ('42', 'Comité UFOLEP Loire', 'Loire', 'Auvergne-Rhône-Alpes'),
  ('43', 'Comité UFOLEP Haute-Loire', 'Haute-Loire', 'Auvergne-Rhône-Alpes'),
  ('44', 'Comité UFOLEP Loire-Atlantique', 'Loire-Atlantique', 'Pays de la Loire'),
  ('45', 'Comité UFOLEP Loiret', 'Loiret', 'Centre-Val de Loire'),
  ('46', 'Comité UFOLEP Lot', 'Lot', 'Occitanie'),
  ('47', 'Comité UFOLEP Lot-et-Garonne', 'Lot-et-Garonne', 'Nouvelle-Aquitaine'),
  ('48', 'Comité UFOLEP Lozère', 'Lozère', 'Occitanie'),
  ('49', 'Comité UFOLEP Maine-et-Loire', 'Maine-et-Loire', 'Pays de la Loire'),
  ('50', 'Comité UFOLEP Manche', 'Manche', 'Normandie'),
  ('51', 'Comité UFOLEP Marne', 'Marne', 'Grand Est'),
  ('52', 'Comité UFOLEP Haute-Marne', 'Haute-Marne', 'Grand Est'),
  ('53', 'Comité UFOLEP Mayenne', 'Mayenne', 'Pays de la Loire'),
  ('54', 'Comité UFOLEP Meurthe-et-Moselle', 'Meurthe-et-Moselle', 'Grand Est'),
  ('55', 'Comité UFOLEP Meuse', 'Meuse', 'Grand Est'),
  ('56', 'Comité UFOLEP Morbihan', 'Morbihan', 'Bretagne'),
  ('57', 'Comité UFOLEP Moselle', 'Moselle', 'Grand Est'),
  ('58', 'Comité UFOLEP Nièvre', 'Nièvre', 'Bourgogne-Franche-Comté'),
  ('59', 'Comité UFOLEP Nord', 'Nord', 'Hauts-de-France'),
  ('60', 'Comité UFOLEP Oise', 'Oise', 'Hauts-de-France'),
  ('61', 'Comité UFOLEP Orne', 'Orne', 'Normandie'),
  ('62', 'Comité UFOLEP Pas-de-Calais', 'Pas-de-Calais', 'Hauts-de-France'),
  ('63', 'Comité UFOLEP Puy-de-Dôme', 'Puy-de-Dôme', 'Auvergne-Rhône-Alpes'),
  ('64', 'Comité UFOLEP Pyrénées-Atlantiques', 'Pyrénées-Atlantiques', 'Nouvelle-Aquitaine'),
  ('65', 'Comité UFOLEP Hautes-Pyrénées', 'Hautes-Pyrénées', 'Occitanie'),
  ('66', 'Comité UFOLEP Pyrénées-Orientales', 'Pyrénées-Orientales', 'Occitanie'),
  ('67', 'Comité UFOLEP Bas-Rhin', 'Bas-Rhin', 'Grand Est'),
  ('68', 'Comité UFOLEP Haut-Rhin', 'Haut-Rhin', 'Grand Est'),
  ('69', 'Comité UFOLEP Rhône', 'Rhône', 'Auvergne-Rhône-Alpes'),
  ('70', 'Comité UFOLEP Haute-Saône', 'Haute-Saône', 'Bourgogne-Franche-Comté'),
  ('71', 'Comité UFOLEP Saône-et-Loire', 'Saône-et-Loire', 'Bourgogne-Franche-Comté'),
  ('72', 'Comité UFOLEP Sarthe', 'Sarthe', 'Pays de la Loire'),
  ('73', 'Comité UFOLEP Savoie', 'Savoie', 'Auvergne-Rhône-Alpes'),
  ('74', 'Comité UFOLEP Haute-Savoie', 'Haute-Savoie', 'Auvergne-Rhône-Alpes'),
  ('75', 'Comité UFOLEP Paris', 'Paris', 'Île-de-France'),
  ('76', 'Comité UFOLEP Seine-Maritime', 'Seine-Maritime', 'Normandie'),
  ('77', 'Comité UFOLEP Seine-et-Marne', 'Seine-et-Marne', 'Île-de-France'),
  ('78', 'Comité UFOLEP Yvelines', 'Yvelines', 'Île-de-France'),
  ('79', 'Comité UFOLEP Deux-Sèvres', 'Deux-Sèvres', 'Nouvelle-Aquitaine'),
  ('80', 'Comité UFOLEP Somme', 'Somme', 'Hauts-de-France'),
  ('81', 'Comité UFOLEP Tarn', 'Tarn', 'Occitanie'),
  ('82', 'Comité UFOLEP Tarn-et-Garonne', 'Tarn-et-Garonne', 'Occitanie'),
  ('83', 'Comité UFOLEP Var', 'Var', 'Provence-Alpes-Côte d''Azur'),
  ('84', 'Comité UFOLEP Vaucluse', 'Vaucluse', 'Provence-Alpes-Côte d''Azur'),
  ('85', 'Comité UFOLEP Vendée', 'Vendée', 'Pays de la Loire'),
  ('86', 'Comité UFOLEP Vienne', 'Vienne', 'Nouvelle-Aquitaine'),
  ('87', 'Comité UFOLEP Haute-Vienne', 'Haute-Vienne', 'Nouvelle-Aquitaine'),
  ('88', 'Comité UFOLEP Vosges', 'Vosges', 'Grand Est'),
  ('89', 'Comité UFOLEP Yonne', 'Yonne', 'Bourgogne-Franche-Comté'),
  ('90', 'Comité UFOLEP Territoire de Belfort', 'Territoire de Belfort', 'Bourgogne-Franche-Comté'),
  ('91', 'Comité UFOLEP Essonne', 'Essonne', 'Île-de-France'),
  ('92', 'Comité UFOLEP Hauts-de-Seine', 'Hauts-de-Seine', 'Île-de-France'),
  ('93', 'Comité UFOLEP Seine-Saint-Denis', 'Seine-Saint-Denis', 'Île-de-France'),
  ('94', 'Comité UFOLEP Val-de-Marne', 'Val-de-Marne', 'Île-de-France'),
  ('95', 'Comité UFOLEP Val-d''Oise', 'Val-d''Oise', 'Île-de-France'),
  ('971', 'Comité UFOLEP Guadeloupe', 'Guadeloupe', 'Guadeloupe'),
  ('972', 'Comité UFOLEP Martinique', 'Martinique', 'Martinique'),
  ('973', 'Comité UFOLEP Guyane', 'Guyane', 'Guyane'),
  ('974', 'Comité UFOLEP La Réunion', 'La Réunion', 'La Réunion'),
  ('976', 'Comité UFOLEP Mayotte', 'Mayotte', 'Mayotte')
on conflict (code) do nothing;

-- Familles d'activités
insert into public.activity_families (id, label, sort_order, in_rotation) values
  ('classic', 'Classique', 1, true),
  ('citizenship', 'Sport-Citoyenneté', 2, true),
  ('urban', 'Cultures urbaines', 3, true),
  ('freestyle', 'Freestyle imposé', 4, true),
  ('rupture', 'Rupture', 5, false),
  ('social', '11 Story Insta', 6, false)
on conflict (id) do nothing;

-- Catalogue officiel UFOSTREET (committee_id null)
insert into public.activities (program_id, family_id, committee_id, name, default_rule, default_duration_minutes)
select p.id, v.family_id, null, v.name, v.rule::jsonb, v.duration
from public.programs p
cross join (values
  ('classic', 'Foot à 5', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('classic', 'Basket 3c3', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('classic', 'Panna', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('citizenship', 'Santé', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('citizenship', 'Égalité', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('citizenship', 'Liberté', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('citizenship', 'Prévention', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('citizenship', 'Transition écologique', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Foot à 5 / Street Soccer', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Basket 3c3 / Street Basket', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Workout / Fitness', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Street Workout', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Freestyle', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Danse urbaine', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Double Dutch', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Parkour', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Art du déplacement', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'FreeRun', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Chase Tag', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Athlétisme / Golden blocks', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Wheeling', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'BMX', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Skateboard', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Trottinette', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Roller', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'HomeBall', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Street Golf', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Rap / Slam / Beat Box', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Graff', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Scratch / DJing', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Photographie', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Vidéo / Court métrage', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('urban', 'Baseball5', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('freestyle', 'Foot', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('freestyle', 'Basket', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('freestyle', 'Breaking', '{"type":"versus","win":4,"draw":2,"loss":2}', 10),
  ('rupture', '1 contre 1', '{"type":"winners","winner":3,"other":0}', 20),
  ('rupture', 'Agilité', '{"type":"winners","winner":3,"other":0}', 20),
  ('rupture', 'Parkour/Workout', '{"type":"winners","winner":3,"other":0}', 20),
  ('rupture', 'Talent UFO STREET', '{"type":"ranking","places":[6,4,3],"others":2}', 30),
  ('social', '11 Story Insta', '{"type":"contract","fulfilled":6,"failed":0}', 10)
) as v (family_id, name, rule, duration)
where p.slug = 'ufostreet'
on conflict (program_id, committee_id, name) do nothing;

-- Saison 2026-2027 et modèles de catégories officiels.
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

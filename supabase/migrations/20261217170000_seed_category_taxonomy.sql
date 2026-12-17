-- Families / familles (niveau 1)
insert into categories (slug, name_en, name_fr, sort_order, active, parent_id)
values
  ('physical-goods', 'Physical goods', 'Produits physiques', 10, true, null),
  ('digital', 'Digital products', 'Produits numériques', 20, true, null)
on conflict (slug) do update set
  name_en = excluded.name_en,
  name_fr = excluded.name_fr,
  sort_order = excluded.sort_order,
  active = excluded.active,
  parent_id = null,
  updated_at = now();


-- Catégories — Produits physiques (niveau 2)
insert into categories (slug, name_en, name_fr, sort_order, active, parent_id)
select v.slug, v.name_en, v.name_fr, v.sort_order, true, p.id
from (values
  ('physical-goods', 'electronique', 'Electronics', 'Électronique', 1),
  ('physical-goods', 'maison', 'Home', 'Maison', 2),
  ('physical-goods', 'mode', 'Fashion', 'Mode', 3),
  ('physical-goods', 'beaute-soins', 'Beauty & care', 'Beauté et soins', 4),
  ('physical-goods', 'sport-exterieur', 'Sports & outdoors', 'Sport et extérieur', 5),
  ('physical-goods', 'enfants', 'Kids', 'Enfants', 6),
  ('physical-goods', 'bureau-ecole', 'Office & school', 'Bureau et école', 7),
  ('physical-goods', 'automobile', 'Automotive', 'Automobile', 8),
  ('physical-goods', 'animaux', 'Pets', 'Animaux', 9),
  ('physical-goods', 'livres-medias-physiques', 'Physical books & media', 'Livres et médias physiques', 10),
  ('physical-goods', 'industrie-professionnel', 'Industry & professional', 'Industrie / professionnel', 11),
  ('physical-goods', 'alimentation', 'Food', 'Alimentation', 12)
) as v(parent_slug, slug, name_en, name_fr, sort_order)
join categories p on p.slug = v.parent_slug
on conflict (slug) do update set
  name_en = excluded.name_en,
  name_fr = excluded.name_fr,
  sort_order = excluded.sort_order,
  active = excluded.active,
  parent_id = excluded.parent_id,
  updated_at = now();


-- Catégories — Produits numériques (niveau 2)
insert into categories (slug, name_en, name_fr, sort_order, active, parent_id)
select v.slug, v.name_en, v.name_fr, v.sort_order, true, p.id
from (values
  ('digital', 'logiciels', 'Software', 'Logiciels', 1),
  ('digital', 'livres-numeriques', 'Digital books', 'Livres numériques', 2),
  ('digital', 'formations', 'Courses', 'Formations', 3),
  ('digital', 'design', 'Design', 'Design', 4),
  ('digital', 'audio-video', 'Audio & video', 'Audio et vidéo', 5),
  ('digital', 'developpement', 'Development', 'Développement', 6),
  ('digital', 'productivite', 'Productivity', 'Productivité', 7)
) as v(parent_slug, slug, name_en, name_fr, sort_order)
join categories p on p.slug = v.parent_slug
on conflict (slug) do update set
  name_en = excluded.name_en,
  name_fr = excluded.name_fr,
  sort_order = excluded.sort_order,
  active = excluded.active,
  parent_id = excluded.parent_id,
  updated_at = now();


-- Sous-catégories (niveau 3) — physical-goods
insert into categories (slug, name_en, name_fr, sort_order, active, parent_id)
select v.slug, v.name_en, v.name_fr, v.sort_order, true, p.id
from (values
  ('electronique', 'electronique-smartphones', 'Smartphones', 'Smartphones', 1),
  ('electronique', 'electronique-tablettes', 'Tablets', 'Tablettes', 2),
  ('electronique', 'electronique-ordinateurs', 'Computers', 'Ordinateurs', 3),
  ('electronique', 'electronique-laptops', 'Laptops', 'Laptops', 4),
  ('electronique', 'electronique-composants', 'Components', 'Composants', 5),
  ('electronique', 'electronique-ecrans', 'Screens', 'Écrans', 6),
  ('electronique', 'electronique-televisions', 'Televisions', 'Télévisions', 7),
  ('electronique', 'electronique-appareils-photo', 'Cameras', 'Appareils photo', 8),
  ('electronique', 'electronique-audio', 'Audio', 'Audio', 9),
  ('electronique', 'electronique-casques', 'Headphones', 'Casques', 10),
  ('electronique', 'electronique-ecouteurs', 'Earbuds', 'Écouteurs', 11),
  ('electronique', 'electronique-accessoires', 'Accessories', 'Accessoires', 12),
  ('electronique', 'electronique-cables', 'Cables', 'Câbles', 13),
  ('electronique', 'electronique-chargeurs', 'Chargers', 'Chargeurs', 14),
  ('electronique', 'electronique-stockage', 'Storage', 'Stockage', 15),
  ('electronique', 'electronique-reseau', 'Network', 'Réseau', 16),
  ('electronique', 'electronique-objets-connectes', 'Smart devices', 'Objets connectés', 17),
  ('maison', 'maison-meubles', 'Furniture', 'Meubles', 1),
  ('maison', 'maison-decoration', 'Decor', 'Décoration', 2),
  ('maison', 'maison-eclairage', 'Lighting', 'Éclairage', 3),
  ('maison', 'maison-cuisine', 'Kitchen', 'Cuisine', 4),
  ('maison', 'maison-electromenager', 'Appliances', 'Électroménager', 5),
  ('maison', 'maison-literie', 'Bedding', 'Literie', 6),
  ('maison', 'maison-rangement', 'Storage & organisation', 'Rangement', 7),
  ('maison', 'maison-salle-de-bain', 'Bathroom', 'Salle de bain', 8),
  ('maison', 'maison-nettoyage', 'Cleaning', 'Nettoyage', 9),
  ('maison', 'maison-jardin', 'Garden', 'Jardin', 10),
  ('maison', 'maison-bricolage', 'DIY', 'Bricolage', 11),
  ('maison', 'maison-securite-domestique', 'Home security', 'Sécurité domestique', 12),
  ('mode', 'mode-vetements', 'Clothing', 'Vêtements', 1),
  ('mode', 'mode-chaussures', 'Shoes', 'Chaussures', 2),
  ('mode', 'mode-sacs', 'Bags', 'Sacs', 3),
  ('mode', 'mode-accessoires', 'Accessories', 'Accessoires', 4),
  ('mode', 'mode-montres', 'Watches', 'Montres', 5),
  ('mode', 'mode-bijoux', 'Jewellery', 'Bijoux', 6),
  ('mode', 'mode-lunettes', 'Glasses', 'Lunettes', 7),
  ('mode', 'mode-vetements-enfants', 'Kids clothing', 'Vêtements enfants', 8),
  ('mode', 'mode-sportswear', 'Sportswear', 'Sportswear', 9),
  ('beaute-soins', 'beaute-soins-soins-du-visage', 'Face care', 'Soins du visage', 1),
  ('beaute-soins', 'beaute-soins-soins-du-corps', 'Body care', 'Soins du corps', 2),
  ('beaute-soins', 'beaute-soins-cheveux', 'Hair care', 'Cheveux', 3),
  ('beaute-soins', 'beaute-soins-parfums', 'Fragrances', 'Parfums', 4),
  ('beaute-soins', 'beaute-soins-accessoires', 'Accessories', 'Accessoires', 5),
  ('beaute-soins', 'beaute-soins-appareils-de-beaute', 'Beauty devices', 'Appareils de beauté', 6),
  ('sport-exterieur', 'sport-exterieur-fitness', 'Fitness', 'Fitness', 1),
  ('sport-exterieur', 'sport-exterieur-musculation', 'Strength training', 'Musculation', 2),
  ('sport-exterieur', 'sport-exterieur-running', 'Running', 'Running', 3),
  ('sport-exterieur', 'sport-exterieur-football', 'Football', 'Football', 4),
  ('sport-exterieur', 'sport-exterieur-basketball', 'Basketball', 'Basketball', 5),
  ('sport-exterieur', 'sport-exterieur-tennis', 'Tennis', 'Tennis', 6),
  ('sport-exterieur', 'sport-exterieur-randonnee', 'Hiking', 'Randonnée', 7),
  ('sport-exterieur', 'sport-exterieur-camping', 'Camping', 'Camping', 8),
  ('sport-exterieur', 'sport-exterieur-cyclisme', 'Cycling', 'Cyclisme', 9),
  ('sport-exterieur', 'sport-exterieur-natation', 'Swimming', 'Natation', 10),
  ('sport-exterieur', 'sport-exterieur-plein-air', 'Outdoor', 'Plein air', 11),
  ('enfants', 'enfants-jouets', 'Toys', 'Jouets', 1),
  ('enfants', 'enfants-jeux-educatifs', 'Educational games', 'Jeux éducatifs', 2),
  ('enfants', 'enfants-puericulture', 'Baby care', 'Puériculture', 3),
  ('enfants', 'enfants-vetements', 'Clothing', 'Vêtements', 4),
  ('enfants', 'enfants-mobilier', 'Furniture', 'Mobilier', 5),
  ('enfants', 'enfants-accessoires', 'Accessories', 'Accessoires', 6),
  ('bureau-ecole', 'bureau-ecole-fournitures', 'Supplies', 'Fournitures', 1),
  ('bureau-ecole', 'bureau-ecole-papeterie', 'Stationery', 'Papeterie', 2),
  ('bureau-ecole', 'bureau-ecole-mobilier', 'Furniture', 'Mobilier', 3),
  ('bureau-ecole', 'bureau-ecole-imprimantes', 'Printers', 'Imprimantes', 4),
  ('bureau-ecole', 'bureau-ecole-accessoires', 'Accessories', 'Accessoires', 5),
  ('bureau-ecole', 'bureau-ecole-equipements-professionnels', 'Professional equipment', 'Équipements professionnels', 6),
  ('automobile', 'automobile-accessoires', 'Accessories', 'Accessoires', 1),
  ('automobile', 'automobile-entretien', 'Maintenance', 'Entretien', 2),
  ('automobile', 'automobile-outils', 'Tools', 'Outils', 3),
  ('automobile', 'automobile-equipements', 'Equipment', 'Équipements', 4),
  ('automobile', 'automobile-electronique', 'Electronics', 'Électronique', 5),
  ('automobile', 'automobile-pieces-compatibles', 'Compatible parts', 'Pièces compatibles', 6),
  ('animaux', 'animaux-alimentation', 'Food', 'Alimentation', 1),
  ('animaux', 'animaux-accessoires', 'Accessories', 'Accessoires', 2),
  ('animaux', 'animaux-hygiene', 'Hygiene', 'Hygiène', 3),
  ('animaux', 'animaux-jouets', 'Toys', 'Jouets', 4),
  ('animaux', 'animaux-equipements', 'Equipment', 'Équipements', 5),
  ('livres-medias-physiques', 'livres-medias-physiques-livres', 'Books', 'Livres', 1),
  ('livres-medias-physiques', 'livres-medias-physiques-magazines', 'Magazines', 'Magazines', 2),
  ('livres-medias-physiques', 'livres-medias-physiques-bandes-dessinees', 'Comics', 'Bandes dessinées', 3),
  ('livres-medias-physiques', 'livres-medias-physiques-medias-physiques', 'Physical media', 'Médias physiques', 4),
  ('industrie-professionnel', 'industrie-professionnel-outils', 'Tools', 'Outils', 1),
  ('industrie-professionnel', 'industrie-professionnel-equipements', 'Equipment', 'Équipements', 2),
  ('industrie-professionnel', 'industrie-professionnel-securite', 'Safety', 'Sécurité', 3),
  ('industrie-professionnel', 'industrie-professionnel-instrumentation', 'Instrumentation', 'Instrumentation', 4),
  ('industrie-professionnel', 'industrie-professionnel-pieces', 'Parts', 'Pièces', 5),
  ('industrie-professionnel', 'industrie-professionnel-fournitures-professionnelles', 'Professional supplies', 'Fournitures professionnelles', 6),
  ('alimentation', 'alimentation-produits-alimentaires', 'Food products', 'Produits alimentaires', 1)
) as v(parent_slug, slug, name_en, name_fr, sort_order)
join categories p on p.slug = v.parent_slug
on conflict (slug) do update set
  name_en = excluded.name_en,
  name_fr = excluded.name_fr,
  sort_order = excluded.sort_order,
  active = excluded.active,
  parent_id = excluded.parent_id,
  updated_at = now();


-- Sous-catégories (niveau 3) — digital
insert into categories (slug, name_en, name_fr, sort_order, active, parent_id)
select v.slug, v.name_en, v.name_fr, v.sort_order, true, p.id
from (values
  ('logiciels', 'logiciels-licences', 'Licences', 'Licences', 1),
  ('logiciels', 'logiciels-applications', 'Applications', 'Applications', 2),
  ('logiciels', 'logiciels-plugins', 'Plugins', 'Plugins', 3),
  ('logiciels', 'logiciels-extensions', 'Extensions', 'Extensions', 4),
  ('logiciels', 'logiciels-outils-professionnels', 'Professional tools', 'Outils professionnels', 5),
  ('logiciels', 'logiciels-saas', 'SaaS', 'SaaS', 6),
  ('logiciels', 'logiciels-cles-d-activation', 'Activation keys', 'Clés d''activation', 7),
  ('livres-numeriques', 'livres-numeriques-ebooks', 'eBooks', 'eBooks', 1),
  ('livres-numeriques', 'livres-numeriques-pdf', 'PDF', 'PDF', 2),
  ('livres-numeriques', 'livres-numeriques-epub', 'EPUB', 'EPUB', 3),
  ('livres-numeriques', 'livres-numeriques-guides', 'Guides', 'Guides', 4),
  ('livres-numeriques', 'livres-numeriques-manuels', 'Manuals', 'Manuels', 5),
  ('livres-numeriques', 'livres-numeriques-rapports', 'Reports', 'Rapports', 6),
  ('formations', 'formations-cours', 'Courses', 'Cours', 1),
  ('formations', 'formations-masterclass', 'Masterclass', 'Masterclass', 2),
  ('formations', 'formations-formations-professionnelles', 'Professional training', 'Formations professionnelles', 3),
  ('formations', 'formations-certifications', 'Certifications', 'Certifications', 4),
  ('formations', 'formations-tutoriels', 'Tutorials', 'Tutoriels', 5),
  ('formations', 'formations-formations-video', 'Video training', 'Formations vidéo', 6),
  ('design', 'design-templates', 'Templates', 'Templates', 1),
  ('design', 'design-presentations', 'Presentations', 'Présentations', 2),
  ('design', 'design-ui-kits', 'UI kits', 'UI kits', 3),
  ('design', 'design-maquettes', 'Mockups', 'Maquettes', 4),
  ('design', 'design-illustrations', 'Illustrations', 'Illustrations', 5),
  ('design', 'design-icones', 'Icons', 'Icônes', 6),
  ('design', 'design-logos', 'Logos', 'Logos', 7),
  ('design', 'design-fichiers-svg', 'SVG files', 'Fichiers SVG', 8),
  ('design', 'design-psd', 'PSD', 'PSD', 9),
  ('design', 'design-figma', 'Figma', 'Figma', 10),
  ('design', 'design-modeles-3d', '3D models', 'Modèles 3D', 11),
  ('audio-video', 'audio-video-musique', 'Music', 'Musique', 1),
  ('audio-video', 'audio-video-sound-effects', 'Sound effects', 'Sound effects', 2),
  ('audio-video', 'audio-video-samples', 'Samples', 'Samples', 3),
  ('audio-video', 'audio-video-boucles', 'Loops', 'Boucles', 4),
  ('audio-video', 'audio-video-videos', 'Videos', 'Vidéos', 5),
  ('audio-video', 'audio-video-stock-footage', 'Stock footage', 'Stock footage', 6),
  ('audio-video', 'audio-video-photos', 'Photos', 'Photos', 7),
  ('audio-video', 'audio-video-voix', 'Voice-overs', 'Voix', 8),
  ('audio-video', 'audio-video-animations', 'Animations', 'Animations', 9),
  ('developpement', 'developpement-code', 'Code', 'Code', 1),
  ('developpement', 'developpement-templates', 'Templates', 'Templates', 2),
  ('developpement', 'developpement-themes', 'Themes', 'Thèmes', 3),
  ('developpement', 'developpement-scripts', 'Scripts', 'Scripts', 4),
  ('developpement', 'developpement-bibliotheques', 'Libraries', 'Bibliothèques', 5),
  ('developpement', 'developpement-composants', 'Components', 'Composants', 6),
  ('developpement', 'developpement-ressources-techniques', 'Technical resources', 'Ressources techniques', 7),
  ('productivite', 'productivite-feuilles-de-calcul', 'Spreadsheets', 'Feuilles de calcul', 1),
  ('productivite', 'productivite-modeles', 'Templates', 'Modèles', 2),
  ('productivite', 'productivite-checklists', 'Checklists', 'Checklists', 3),
  ('productivite', 'productivite-documents', 'Documents', 'Documents', 4),
  ('productivite', 'productivite-fichiers-imprimables', 'Printables', 'Fichiers imprimables', 5),
  ('productivite', 'productivite-outils-professionnels', 'Professional tools', 'Outils professionnels', 6)
) as v(parent_slug, slug, name_en, name_fr, sort_order)
join categories p on p.slug = v.parent_slug
on conflict (slug) do update set
  name_en = excluded.name_en,
  name_fr = excluded.name_fr,
  sort_order = excluded.sort_order,
  active = excluded.active,
  parent_id = excluded.parent_id,
  updated_at = now();


-- « Web services » joins the digital family as a category (its products keep working);
-- « Curated finds » stays a top-level family.
update categories
set parent_id = (select id from categories where slug = 'digital'),
    updated_at = now()
where slug = 'web-services'
  and parent_id is null
  and exists (select 1 from categories where slug = 'digital');

-- 2 families, 19 categories, 141 subcategories.

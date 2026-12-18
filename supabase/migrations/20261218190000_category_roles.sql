-- Category roles.
--
-- Until now a category was only a name in a tree: nothing told the admin form that a
-- "PDF" product is a download, that a "Licence" ships nothing, or that a "T-shirt" needs a
-- size. Every product therefore came with the same generic form, and a digital product was
-- asked for a fulfilment supplier and a shipping weight.
--
-- A category now carries its own role: the product type it produces, the selling unit, and
-- the attributes a listing in that category must document. Child categories inherit from
-- their parent unless they define their own, so the taxonomy stays maintainable.

alter table public.categories
  add column if not exists product_type text,
  add column if not exists unit_label text,
  add column if not exists attribute_schema jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'categories_product_type_check'
  ) then
    alter table public.categories
      add constraint categories_product_type_check
      check (product_type is null or product_type in (
        'digital_download', 'digital_license', 'digital_subscription', 'web_service', 'physical_dropship', 'bundle'
      ));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'categories_attribute_schema_check'
  ) then
    alter table public.categories
      add constraint categories_attribute_schema_check
      check (jsonb_typeof(attribute_schema) = 'array');
  end if;
end $$;

-- Families first: the role flows down to every child that does not override it.
update public.categories set product_type = 'digital_download', updated_at = now()
  where slug = 'digital' and product_type is null;
update public.categories set product_type = 'web_service', updated_at = now()
  where slug = 'web-services' and product_type is null;
update public.categories set product_type = 'physical_dropship', updated_at = now()
  where parent_id is null and product_type is null and slug <> 'digital';

-- Digital subcategories of the "digital" family are downloads, except the web services.
update public.categories c
  set product_type = coalesce(c.product_type, case when c.slug = 'web-services' then 'web_service' else 'digital_download' end),
      updated_at = now()
  where c.product_type is null
    and c.parent_id in (select id from public.categories where slug = 'digital');

-- Attribute templates. Keys are stable identifiers used in products.specs; the labels are
-- what the admin form and the product page display in each language.
update public.categories set attribute_schema = '[
  {"key":"format","fr":"Format","en":"Format","type":"select","options":["PDF","EPUB","MOBI","DOCX"]},
  {"key":"pages","fr":"Nombre de pages","en":"Pages","type":"number"},
  {"key":"language","fr":"Langue du fichier","en":"File language","type":"text"},
  {"key":"isbn","fr":"ISBN","en":"ISBN","type":"text"},
  {"key":"drm","fr":"Protection (DRM)","en":"Protection (DRM)","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('livres-numeriques', 'livres-numeriques-ebooks', 'livres-numeriques-pdf', 'livres-numeriques-epub',
               'livres-numeriques-guides', 'livres-numeriques-manuels', 'livres-numeriques-rapports');

update public.categories set attribute_schema = '[
  {"key":"platform","fr":"Plateforme","en":"Platform","type":"text"},
  {"key":"licence","fr":"Type de licence","en":"Licence type","type":"text"},
  {"key":"seats","fr":"Postes inclus","en":"Included seats","type":"number"},
  {"key":"activation","fr":"Mode d activation","en":"Activation method","type":"text"},
  {"key":"updates","fr":"Mises à jour incluses","en":"Updates included","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('logiciels', 'logiciels-licences', 'logiciels-applications', 'logiciels-plugins',
               'logiciels-extensions', 'logiciels-outils-professionnels', 'logiciels-saas', 'logiciels-cles-activation');

update public.categories set attribute_schema = '[
  {"key":"duration","fr":"Durée","en":"Duration","type":"text"},
  {"key":"level","fr":"Niveau","en":"Level","type":"select","options":["Débutant","Intermédiaire","Avancé"]},
  {"key":"format","fr":"Format","en":"Format","type":"text"},
  {"key":"certificate","fr":"Attestation délivrée","en":"Certificate provided","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('formations', 'formations-cours', 'formations-masterclass', 'formations-formations-professionnelles',
               'formations-certifications', 'formations-tutoriels', 'formations-formations-video');

update public.categories set attribute_schema = '[
  {"key":"formats","fr":"Formats livrés","en":"Delivered formats","type":"text"},
  {"key":"software","fr":"Logiciels compatibles","en":"Compatible software","type":"text"},
  {"key":"licence","fr":"Licence d utilisation","en":"Usage licence","type":"text"},
  {"key":"files","fr":"Nombre de fichiers","en":"Number of files","type":"number"}
]'::jsonb, updated_at = now()
where slug in ('design');

update public.categories set attribute_schema = '[
  {"key":"duration","fr":"Durée","en":"Duration","type":"text"},
  {"key":"format","fr":"Format du fichier","en":"File format","type":"text"},
  {"key":"resolution","fr":"Résolution","en":"Resolution","type":"text"},
  {"key":"size","fr":"Poids du fichier","en":"File size","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('audio-video');

update public.categories set attribute_schema = '[
  {"key":"deliverables","fr":"Livrables","en":"Deliverables","type":"text"},
  {"key":"delay","fr":"Délai annoncé","en":"Announced lead time","type":"text"},
  {"key":"revisions","fr":"Révisions incluses","en":"Included revisions","type":"number"},
  {"key":"start","fr":"Démarrage après","en":"Starts after","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('web-services');

-- A few physical families where the generic weight/dimensions are not enough.
update public.categories set attribute_schema = '[
  {"key":"material","fr":"Matière","en":"Material","type":"text"},
  {"key":"care","fr":"Entretien","en":"Care","type":"text"},
  {"key":"origin","fr":"Origine","en":"Origin","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('mode', 'mode-vetements', 'mode-chaussures', 'mode-sacs');

update public.categories set attribute_schema = '[
  {"key":"material","fr":"Matériau","en":"Material","type":"text"},
  {"key":"finish","fr":"Finition","en":"Finish","type":"text"},
  {"key":"assembly","fr":"Montage","en":"Assembly","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('maison', 'maison-meubles', 'maison-decoration', 'maison-eclairage');

-- Electronics: the technical sheet a buyer actually checks.
update public.categories set attribute_schema = '[
  {"key":"screen","fr":"Écran","en":"Screen","type":"text"},
  {"key":"storage","fr":"Stockage","en":"Storage","type":"text"},
  {"key":"battery","fr":"Batterie","en":"Battery","type":"text"},
  {"key":"connectivity","fr":"Connectivité","en":"Connectivity","type":"text"},
  {"key":"warranty","fr":"Garantie","en":"Warranty","type":"text"}
]'::jsonb, updated_at = now()
where slug in ('electronique', 'electronique-smartphones', 'electronique-tablettes', 'electronique-ordinateurs',
               'electronique-laptops', 'electronique-televisions', 'electronique-appareils-photo',
               'electronique-audio', 'electronique-casques', 'electronique-ecouteurs', 'electronique-objets-connectes');

-- Selling units: a download is sold per download, a licence per licence, a mission per mission.
update public.categories set unit_label = 'téléchargement', updated_at = now() where slug = 'digital';
update public.categories set unit_label = 'unité', updated_at = now() where slug in ('physical-goods', 'curated-finds');
update public.categories set unit_label = 'licence', updated_at = now() where slug = 'logiciels';
update public.categories set unit_label = 'prestation', updated_at = now() where slug = 'web-services';
update public.categories set unit_label = 'formation', updated_at = now() where slug = 'formations';

-- A published digital listing without a delivery file cannot be honoured: park it back to draft.
update public.products p
set status = 'draft', active = false, updated_at = now()
where p.status = 'published'
  and p.product_type::text like 'digital%'
  and not exists (select 1 from public.product_files f where f.product_id = p.id and f.active);

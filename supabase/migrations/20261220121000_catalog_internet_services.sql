-- Assaheb catalogue → Assavendo storefront.
--
-- The Assaheb catalogue (http://github.com/assavendo/assaheb) sells internet services:
-- domain names, web hosting and SSL certificates. Its public price list is in euros; the
-- storefront accounts in US dollars, and the pricing engine refuses a cart that mixes
-- accounting currencies, so every amount below is the euro list price converted at the
-- EUR→USD rate captured on 2026-12-18 (1.07139, ExchangeRate-API) and rounded **up** to the
-- next ,90 so the shop never sells below the published euro price. The euro figures are kept
-- in products.metadata for traceability.
--
-- Everything lands in `web_service`, the family the storefront already renders as services:
-- activation is handled by the team, there is no automated registrar behind it yet.

-- ---------------------------------------------------------------------------
-- Categories — one family, three shelves
-- ---------------------------------------------------------------------------
insert into public.categories (slug, name_en, name_fr, active, sort_order, product_type, unit_label, attribute_schema)
values
  ('services-internet', 'Internet services', 'Services Internet', true, 30, 'web_service', 'service', '[]'::jsonb)
on conflict (slug) do update
  set name_en = excluded.name_en, name_fr = excluded.name_fr, active = true,
      sort_order = excluded.sort_order, product_type = excluded.product_type,
      unit_label = excluded.unit_label, updated_at = now();

insert into public.categories (parent_id, slug, name_en, name_fr, active, sort_order, product_type, unit_label, attribute_schema)
values
  ((select id from public.categories where slug = 'services-internet'),
   'services-internet-domaines', 'Domain names', 'Noms de domaine', true, 1, 'web_service', 'year',
   '[{"key":"period","fr":"Facturation","en":"Billing","type":"text"},
     {"key":"renewal","fr":"Renouvellement","en":"Renewal","type":"text"},
     {"key":"provider","fr":"Prestataire","en":"Provider","type":"text"},
     {"key":"activation","fr":"Mise en service","en":"Activation","type":"text"}]'::jsonb),
  ((select id from public.categories where slug = 'services-internet'),
   'services-internet-hebergement', 'Web hosting', 'Hébergement web', false, 2, 'web_service', 'month',
   '[{"key":"sites","fr":"Sites web","en":"Websites","type":"text"},
     {"key":"storage","fr":"Stockage NVMe","en":"NVMe storage","type":"text"},
     {"key":"email","fr":"Boîtes e-mail","en":"Mailboxes","type":"text"},
     {"key":"renewal","fr":"Renouvellement","en":"Renewal","type":"text"},
     {"key":"activation","fr":"Mise en service","en":"Activation","type":"text"}]'::jsonb),
  ((select id from public.categories where slug = 'services-internet'),
   'services-internet-ssl', 'SSL certificates', 'Certificats SSL', false, 3, 'web_service', 'year',
   '[{"key":"validation","fr":"Validation","en":"Validation","type":"text"},
     {"key":"period","fr":"Facturation","en":"Billing","type":"text"},
     {"key":"provider","fr":"Prestataire","en":"Provider","type":"text"},
     {"key":"activation","fr":"Mise en service","en":"Activation","type":"text"}]'::jsonb)
on conflict (slug) do update
  set parent_id = excluded.parent_id, name_en = excluded.name_en, name_fr = excluded.name_fr,
      active = excluded.active, sort_order = excluded.sort_order, product_type = excluded.product_type,
      unit_label = excluded.unit_label, attribute_schema = excluded.attribute_schema, updated_at = now();

-- Règle de publication : on ne met en vente que ce qui peut être livré avec le compte
-- revendeur DomainNameAPI. Les noms de domaine le sont. L'hébergement et les certificats
-- SSL restent en brouillon (status = 'draft', visible = false, catégorie inactive) tant
-- qu'aucun fournisseur n'est branché pour les honorer : mieux vaut une catégorie vide
-- qu'une offre payée que personne ne peut livrer.
--
-- ---------------------------------------------------------------------------
-- Domain names — one listing, one variant per TLD
-- ---------------------------------------------------------------------------
insert into public.products (
  slug, category_id, title_en, title_fr, short_description_en, short_description_fr,
  description_en, description_fr, kind, product_type, status, active, visible,
  base_price_minor, base_currency, unit_label, min_order_quantity, order_multiple, max_order_quantity,
  customer_input_kind, customer_input_label_fr, customer_input_label_en,
  customer_input_help_fr, customer_input_help_en, specs, metadata, tags
)
values (
  'nom-de-domaine',
  (select id from public.categories where slug = 'services-internet-domaines'),
  'Domain name — registration for one year',
  'Nom de domaine — enregistrement pour un an',
  'Pick your extension and type the name you want: we register it within one business day.',
  'Choisissez votre extension et indiquez le nom voulu : nous l''enregistrons sous un jour ouvré.',
  'Un nom de domaine se réserve pour un an, renouvelable. Indiquez l''adresse exacte que vous voulez (sans http:// ni www) : nous vérifions sa disponibilité, l''enregistrons auprès du registre et vous transmettons la confirmation ainsi que les accès de gestion sous un jour ouvré.

Le prix affiché couvre la première année. Le tarif de renouvellement, indiqué sur chaque extension, s''applique à partir de la deuxième année ; nous vous prévenons 30 jours avant l''échéance. Si le domaine est déjà pris, la commande est annulée et remboursée intégralement.',
  'A domain name is reserved for one year and renewable. Give the exact address you want (no http://, no www): we check availability, register it with the registry and send the confirmation and management access within one business day.

The price shown covers the first year. The renewal price, listed for each extension, applies from the second year; we remind you 30 days before the expiry date. If the domain is already taken, the order is cancelled and fully refunded.',
  'service', 'web_service', 'published', true, true,
  1090, 'USD', 'year', 1, 1, 1,
  'domain', 'Nom de domaine souhaité', 'Domain name you want',
  'Sans http:// ni www. Exemple : monprojet.com', 'No http:// or www. Example: myproject.com',
  '{"period": "1 an", "provider": "Registraire partenaire", "activation": "Sous 1 jour ouvré", "renewal": "Voir le tarif par extension"}'::jsonb,
  '{"catalog": "assaheb", "eur_currency": "EUR", "provisioning": "manual", "support": "domaines@assavendo.store"}'::jsonb,
  array['domaine', 'domain', 'internet']
)
on conflict (slug) do update
  set category_id = excluded.category_id, title_en = excluded.title_en, title_fr = excluded.title_fr,
      short_description_en = excluded.short_description_en, short_description_fr = excluded.short_description_fr,
      description_en = excluded.description_en, description_fr = excluded.description_fr,
      kind = excluded.kind, product_type = excluded.product_type,
      status = excluded.status, active = excluded.active, visible = excluded.visible,
      base_price_minor = excluded.base_price_minor, base_currency = excluded.base_currency,
      unit_label = excluded.unit_label, min_order_quantity = excluded.min_order_quantity,
      order_multiple = excluded.order_multiple, max_order_quantity = excluded.max_order_quantity,
      customer_input_kind = excluded.customer_input_kind,
      customer_input_label_fr = excluded.customer_input_label_fr, customer_input_label_en = excluded.customer_input_label_en,
      customer_input_help_fr = excluded.customer_input_help_fr, customer_input_help_en = excluded.customer_input_help_en,
      specs = excluded.specs, metadata = excluded.metadata, tags = excluded.tags, updated_at = now();

-- Variants are the TLD grid. Re-running the migration refreshes the grid; a cart holding one
-- of these lines is rebuilt from the catalogue, so the product is seeded before it is sold.
delete from public.product_variants
 where product_id = (select id from public.products where slug = 'nom-de-domaine');

insert into public.product_variants (product_id, name_en, name_fr, sku, price_override_minor, active, position, attributes)
select p.id, v.name_en, v.name_fr, v.sku, v.price_minor, true, v.position, v.attributes
  from public.products p,
  (values
    ('.fr', '.fr', 'DOM-FR', 1090, 1, '{"tld":".fr","register_eur_minor":990,"renewal_eur_minor":1290,"renewal_minor":1390}'::jsonb),
    ('.africa', '.africa', 'DOM-AFRICA', 1390, 2, '{"tld":".africa","register_eur_minor":1290,"renewal_eur_minor":1690,"renewal_minor":1890}'::jsonb),
    ('.org', '.org', 'DOM-ORG', 1490, 3, '{"tld":".org","register_eur_minor":1390,"renewal_eur_minor":1790,"renewal_minor":1990}'::jsonb),
    ('.com', '.com', 'DOM-COM', 1690, 4, '{"tld":".com","register_eur_minor":1490,"renewal_eur_minor":1890,"renewal_minor":2090}'::jsonb),
    ('.net', '.net', 'DOM-NET', 1790, 5, '{"tld":".net","register_eur_minor":1650,"renewal_eur_minor":1950,"renewal_minor":2090}'::jsonb),
    ('.dev', '.dev', 'DOM-DEV', 1990, 6, '{"tld":".dev","register_eur_minor":1790,"renewal_eur_minor":2090,"renewal_minor":2290}'::jsonb),
    ('.co', '.co', 'DOM-CO', 3290, 7, '{"tld":".co","register_eur_minor":2990,"renewal_eur_minor":3490,"renewal_minor":3790}'::jsonb),
    ('.io', '.io', 'DOM-IO', 4290, 8, '{"tld":".io","register_eur_minor":3990,"renewal_eur_minor":4490,"renewal_minor":4890}'::jsonb)
  ) as v(name_en, name_fr, sku, price_minor, position, attributes)
 where p.slug = 'nom-de-domaine';

-- ---------------------------------------------------------------------------
-- Web hosting — three plans, billed 12 months at a time
-- ---------------------------------------------------------------------------
insert into public.products (
  slug, category_id, title_en, title_fr, short_description_en, short_description_fr,
  description_en, description_fr, kind, product_type, status, active, visible,
  base_price_minor, base_currency, unit_label, min_order_quantity, order_multiple,
  specs, metadata, tags
)
values
  ('hebergement-web-essentiel',
   (select id from public.categories where slug = 'services-internet-hebergement'),
   'Essentiel hosting — 12 months', 'Hébergement Essentiel — 12 mois',
   'One site, 25 GB NVMe and 10 mailboxes, SSL included.',
   'Un site, 25 Go NVMe et 10 boîtes e-mail, SSL inclus.',
   'Pour lancer un premier projet : un site, 25 Go d''espace NVMe, 10 boîtes e-mail, certificat SSL et sauvegarde hebdomadaire. Le prix affiché est mensuel ; la commande couvre 12 mois payés d''avance, puis se renouvelle librement au tarif indiqué sans engagement.

Mise en service sous un jour ouvré : nous créons le compte, vous recevez les accès panneau de contrôle et FTP. Les fichiers sont hébergés en Europe, sauvegardés chaque semaine et migrables à tout moment.',
   'For a first project: one site, 25 GB of NVMe space, 10 mailboxes, an SSL certificate and weekly backups. The price shown is monthly; the order covers 12 months paid upfront, then renews freely at the listed price with no commitment.

Activated within one business day: we create the account and you receive the control panel and FTP access. Files are hosted in Europe, backed up weekly and portable at any time.',
   'service', 'web_service', 'draft', true, false,
   590, 'USD', 'month', 12, 1,
   '{"sites": "1 site", "storage": "25 Go NVMe", "email": "10 boîtes", "renewal": "8,90 $/mois la 2e année", "activation": "Sous 1 jour ouvré"}'::jsonb,
   '{"catalog": "assaheb", "eur_price_minor": 490, "eur_currency": "EUR", "eur_renewal_minor": 790, "billing_months": 12, "provisioning": "manual"}'::jsonb,
   array['hébergement', 'hosting', 'site web']),
  ('hebergement-web-business',
   (select id from public.categories where slug = 'services-internet-hebergement'),
   'Business hosting — 12 months', 'Hébergement Business — 12 mois',
   'Up to 50 sites, 100 GB NVMe, unlimited mailboxes and daily backups.',
   'Jusqu''à 50 sites, 100 Go NVMe, e-mails illimités et sauvegardes quotidiennes.',
   'Le plan le plus demandé : jusqu''à 50 sites, 100 Go NVMe, boîtes e-mail illimitées, sauvegardes quotidiennes et certificat SSL inclus. Le prix affiché est mensuel ; la commande couvre 12 mois payés d''avance, puis se renouvelle au tarif indiqué sans engagement.

Mise en service sous un jour ouvré, ressources prioritaires et support par e-mail sous un jour ouvré.',
   'The most popular plan: up to 50 sites, 100 GB NVMe, unlimited mailboxes, daily backups and an SSL certificate included. The price shown is monthly; the order covers 12 months paid upfront, then renews at the listed price with no commitment.

Activated within one business day, with priority resources and e-mail support within one business day.',
   'service', 'web_service', 'draft', true, false,
   1090, 'USD', 'month', 12, 1,
   '{"sites": "50 sites", "storage": "100 Go NVMe", "email": "Illimitées", "renewal": "16,90 $/mois la 2e année", "activation": "Sous 1 jour ouvré"}'::jsonb,
   '{"catalog": "assaheb", "eur_price_minor": 990, "eur_currency": "EUR", "eur_renewal_minor": 1490, "billing_months": 12, "provisioning": "manual"}'::jsonb,
   array['hébergement', 'hosting', 'site web']),
  ('hebergement-web-performance',
   (select id from public.categories where slug = 'services-internet-hebergement'),
   'Performance hosting — 12 months', 'Hébergement Performance — 12 mois',
   'Unlimited sites, 300 GB NVMe, priority resources and expert support.',
   'Sites illimités, 300 Go NVMe, ressources prioritaires et support expert.',
   'Pour les projets qui voient grand : sites illimités, 300 Go NVMe, ressources processeur prioritaires, sauvegardes quotidiennes et support expert. Le prix affiché est mensuel ; la commande couvre 12 mois payés d''avance, puis se renouvelle au tarif indiqué sans engagement.

Mise en service sous un jour ouvré, avec un interlocuteur technique dédié pour la migration et les réglages serveur.',
   'For projects that grow: unlimited sites, 300 GB NVMe, priority CPU resources, daily backups and expert support. The price shown is monthly; the order covers 12 months paid upfront, then renews at the listed price with no commitment.

Activated within one business day, with a dedicated technical contact for migration and server tuning.',
   'service', 'web_service', 'draft', true, false,
   2190, 'USD', 'month', 12, 1,
   '{"sites": "Illimités", "storage": "300 Go NVMe", "email": "Illimitées", "renewal": "32,90 $/mois la 2e année", "activation": "Sous 1 jour ouvré"}'::jsonb,
   '{"catalog": "assaheb", "eur_price_minor": 1990, "eur_currency": "EUR", "eur_renewal_minor": 2990, "billing_months": 12, "provisioning": "manual"}'::jsonb,
   array['hébergement', 'hosting', 'site web'])
on conflict (slug) do update
  set category_id = excluded.category_id, title_en = excluded.title_en, title_fr = excluded.title_fr,
      short_description_en = excluded.short_description_en, short_description_fr = excluded.short_description_fr,
      description_en = excluded.description_en, description_fr = excluded.description_fr,
      kind = excluded.kind, product_type = excluded.product_type,
      status = excluded.status, active = excluded.active, visible = excluded.visible,
      base_price_minor = excluded.base_price_minor, base_currency = excluded.base_currency,
      unit_label = excluded.unit_label, min_order_quantity = excluded.min_order_quantity,
      order_multiple = excluded.order_multiple, specs = excluded.specs, metadata = excluded.metadata,
      tags = excluded.tags, updated_at = now();

-- ---------------------------------------------------------------------------
-- SSL certificates — DV, OV and wildcard
-- ---------------------------------------------------------------------------
insert into public.products (
  slug, category_id, title_en, title_fr, short_description_en, short_description_fr,
  description_en, description_fr, kind, product_type, status, active, visible,
  base_price_minor, base_currency, unit_label, min_order_quantity, order_multiple, max_order_quantity,
  customer_input_kind, customer_input_label_fr, customer_input_label_en,
  customer_input_help_fr, customer_input_help_en, specs, metadata, tags
)
values
  ('certificat-ssl-dv',
   (select id from public.categories where slug = 'services-internet-ssl'),
   'SSL certificate DV — one year', 'Certificat SSL DV — un an',
   'Domain validation: the essential padlock for a site or a blog.',
   'Validation de domaine : le cadenas essentiel pour un site ou un blog.',
   'Certificat à validation de domaine (DV) : le navigateur affiche le cadenas et les données échangées sont chiffrées. Délivré en quelques minutes après validation de l''enregistrement DNS, valable un an, renouvelable.

Indiquez le domaine à sécuriser (sans http:// ni www). Installation comprise sur un hébergement Assavendo ; sur un autre hébergeur, nous vous envoyons le certificat et la procédure.',
   'Domain-validated certificate (DV): the browser shows the padlock and the exchanged data is encrypted. Issued within minutes once the DNS record is validated, valid for one year and renewable.

Give the domain to secure (no http:// or www). Installation is included on Assavendo hosting; on another host we send you the certificate and the procedure.',
   'service', 'web_service', 'draft', true, false,
   2090, 'USD', 'year', 1, 1, 1,
   'domain', 'Domaine à sécuriser', 'Domain to secure',
   'Sans http:// ni www. Exemple : monprojet.com', 'No http:// or www. Example: myproject.com',
   '{"validation": "Domaine (DV)", "period": "1 an", "provider": "Autorité partenaire", "activation": "Quelques minutes"}'::jsonb,
   '{"catalog": "assaheb", "eur_price_minor": 1890, "eur_currency": "EUR", "provisioning": "manual"}'::jsonb,
   array['ssl', 'certificat', 'https']),
  ('certificat-ssl-ov',
   (select id from public.categories where slug = 'services-internet-ssl'),
   'SSL certificate OV — one year', 'Certificat SSL OV — un an',
   'Organisation validation: a verified identity for your business.',
   'Validation d''organisation : une identité vérifiée pour votre entreprise.',
   'Certificat à validation d''organisation (OV) : l''autorité vérifie l''existence et l''identité de l''entreprise avant de délivrer le certificat, qui affiche alors les informations de la société. Recommandé pour une boutique ou un site qui reçoit des paiements.

Indiquez le domaine à sécuriser (sans http:// ni www). La validation demande la transmission d''un justificatif d''immatriculation et prend un à trois jours ouvrés.',
   'Organisation-validated certificate (OV): the authority checks the company exists and who it is before issuing the certificate, which then displays the business details. Recommended for a shop or a site that takes payments.

Give the domain to secure (no http:// or www). Validation requires a company registration document and takes one to three business days.',
   'service', 'web_service', 'draft', true, false,
   6490, 'USD', 'year', 1, 1, 1,
   'domain', 'Domaine à sécuriser', 'Domain to secure',
   'Sans http:// ni www. Exemple : monprojet.com', 'No http:// or www. Example: myproject.com',
   '{"validation": "Organisation (OV)", "period": "1 an", "provider": "Autorité partenaire", "activation": "1 à 3 jours ouvrés"}'::jsonb,
   '{"catalog": "assaheb", "eur_price_minor": 5990, "eur_currency": "EUR", "provisioning": "manual"}'::jsonb,
   array['ssl', 'certificat', 'https']),
  ('certificat-ssl-wildcard',
   (select id from public.categories where slug = 'services-internet-ssl'),
   'SSL certificate Wildcard — one year', 'Certificat SSL Wildcard — un an',
   'One certificate for your domain and all its subdomains.',
   'Un certificat pour votre domaine et tous ses sous-domaines.',
   'Certificat Wildcard : il couvre le domaine indiqué et tous ses sous-domaines (boutique.mondomaine.com, api.mondomaine.com…) avec un seul certificat. Utile dès qu''un site utilise plusieurs sous-domaines.

Indiquez le domaine principal (sans http:// ni www). La validation est de type domaine et prend quelques minutes ; le renouvellement se fait dans les mêmes conditions.',
   'Wildcard certificate: it covers the domain you enter and all its subdomains (shop.mydomain.com, api.mydomain.com…) with a single certificate. Useful as soon as a site uses several subdomains.

Give the main domain (no http:// or www). Validation is domain-based and takes a few minutes; renewal follows the same conditions.',
   'service', 'web_service', 'draft', true, false,
   10790, 'USD', 'year', 1, 1, 1,
   'domain', 'Domaine principal à couvrir', 'Main domain to cover',
   'Sans http:// ni www. Exemple : monprojet.com', 'No http:// or www. Example: myproject.com',
   '{"validation": "Domaine, sous-domaines inclus (Wildcard)", "period": "1 an", "provider": "Autorité partenaire", "activation": "Quelques minutes"}'::jsonb,
   '{"catalog": "assaheb", "eur_price_minor": 9990, "eur_currency": "EUR", "provisioning": "manual"}'::jsonb,
   array['ssl', 'certificat', 'https', 'wildcard'])
on conflict (slug) do update
  set category_id = excluded.category_id, title_en = excluded.title_en, title_fr = excluded.title_fr,
      short_description_en = excluded.short_description_en, short_description_fr = excluded.short_description_fr,
      description_en = excluded.description_en, description_fr = excluded.description_fr,
      kind = excluded.kind, product_type = excluded.product_type,
      status = excluded.status, active = excluded.active, visible = excluded.visible,
      base_price_minor = excluded.base_price_minor, base_currency = excluded.base_currency,
      unit_label = excluded.unit_label, min_order_quantity = excluded.min_order_quantity,
      order_multiple = excluded.order_multiple, max_order_quantity = excluded.max_order_quantity,
      customer_input_kind = excluded.customer_input_kind,
      customer_input_label_fr = excluded.customer_input_label_fr, customer_input_label_en = excluded.customer_input_label_en,
      customer_input_help_fr = excluded.customer_input_help_fr, customer_input_help_en = excluded.customer_input_help_en,
      specs = excluded.specs, metadata = excluded.metadata, tags = excluded.tags, updated_at = now();

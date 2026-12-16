/**
 * French legal documents (source of truth), derived from the four policy documents
 * provided by the store operator and completed for publication.
 *
 * Tokens resolved at render time by app/[locale]/legal/[doc]/page.tsx:
 *   [[IDENTITY]]  -> seller identity list (legal name, form, registry, address, ...)
 *   [[EMAIL]]     -> public contact email from store settings
 *   [[LEGAL_NAME]] / [[ADDRESS]] / [[SITE]]
 *   [[LINK:privacy|terms|shipping|returns|track]] -> locale-aware internal link
 */
import type { LegalDocId } from './meta';

export type { LegalDocId };

export interface LegalDocumentFr {
  title: string;
  eyebrow: string;
  summary: string;
  body: string;
}

export const LEGAL_FR: Record<LegalDocId, LegalDocumentFr> = {
  terms: {
    title: "Conditions générales de vente",
    eyebrow: 'Informations légales',
    summary: "Les règles applicables aux achats sur Assavendo : commande, prix, paiement, livraison, produits numériques, prestations web, rétractation, retours et garanties.",
    body: `## 1. IDENTITÉ DU VENDEUR ET CHAMP D'APPLICATION

### 1.1. Exploitant de la boutique

La boutique en ligne Assavendo (ci-après « Assavendo », « nous », « notre » ou le « Vendeur ») est exploitée par :

[[IDENTITY]]

Ces informations sont également accessibles à tout moment sur le Site, sur la présente page, avant la validation de toute commande.

### 1.2. Objet des CGV

Les présentes Conditions générales de vente définissent les droits et obligations d'Assavendo et de toute personne passant commande par l'intermédiaire de la boutique, notamment pour :

- les produits physiques vendus à l'unité, au détail, en lots ou en gros ;
- les produits numériques, fichiers, modèles, ressources téléchargeables, licences et contenus fournis sous forme électronique ;
- les prestations de création, conception, développement, maintenance, conseil ou accompagnement web ;
- les abonnements ou services récurrents, uniquement lorsqu'ils sont expressément proposés sur le site.

Elles régissent les commandes passées depuis le site Assavendo ainsi que, si cela est expressément indiqué dans le devis ou la confirmation, les commandes conclues par échange électronique avec Assavendo.

### 1.3. Acceptation

Le client doit prendre connaissance des présentes CGV avant de confirmer sa commande. La validation de la case d'acceptation, lorsqu'elle est présentée, et le paiement de la commande valent acceptation des CGV applicables à cette commande. Le client peut consulter, enregistrer et imprimer les CGV avant la validation.

La version applicable est celle présentée au client au moment de la commande. Une modification ultérieure ne modifie pas rétroactivement une commande déjà conclue, sauf accord exprès des parties ou application d'une règle impérative.

### 1.4. Clients consommateurs et clients professionnels

Les CGV s'appliquent aux consommateurs et aux professionnels, sous réserve des dispositions particulières prévues pour chaque catégorie.

Un « Consommateur » désigne une personne physique agissant à des fins étrangères, en tout ou principalement étrangères, à son activité commerciale, industrielle, artisanale ou professionnelle, selon la législation applicable.

Un « Client professionnel » ou « Client B2B » désigne une personne physique ou morale qui commande principalement pour les besoins de son entreprise, de son activité professionnelle ou de son commerce. Le client doit fournir des informations exactes permettant d'établir son statut professionnel lorsqu'il demande un compte grossiste ou des conditions B2B.

Le simple fait de sélectionner l'option « professionnel » ne prive pas une personne des droits légaux dont elle bénéficie réellement en qualité de consommateur. La qualification dépend de la finalité réelle de l'achat et des règles applicables.

### 1.5. Territoire et règles impératives

Assavendo peut proposer ses produits et services dans plusieurs pays. Les territoires desservis, restrictions de livraison et éventuelles exclusions sont indiqués sur le site ou au moment de la commande.

Les présentes CGV sont rédigées en tenant compte du droit du Royaume-Uni, notamment du Consumer Rights Act 2015 et du Consumer Contracts (Information, Cancellation and Additional Charges) Regulations 2013, tels que modifiés et dans la mesure où ils s'appliquent. Elles ne limitent jamais les droits impératifs accordés au consommateur par la loi applicable à sa situation, notamment lorsque les règles de droit international privé ou la législation locale rendent ces protections applicables.

Pour les clients professionnels, les conditions B2B prévues dans les présentes CGV s'appliquent dans la mesure où elles sont valides et opposables au regard de la loi applicable.

## 2. DÉFINITIONS

Aux fins des présentes CGV :

- « Site » : le site internet Assavendo, ses pages boutique, espace client, tunnel de commande et interfaces associées.
- « Produit physique » : tout bien matériel vendu sur le Site.
- « Produit numérique » : tout contenu fourni sous forme numérique, notamment fichier, document, modèle, visuel, logiciel, ressource ou accès numérique.
- « Prestation web » : tout service de conception, développement, intégration, paramétrage, maintenance, conseil ou accompagnement numérique commandé auprès d'Assavendo.
- « Fournisseur partenaire » : fabricant, distributeur, grossiste, entrepôt, prestataire logistique ou partenaire chargé de fabriquer, préparer, stocker ou expédier un Produit physique.
- « Commande » : demande d'achat formulée par le client sur le Site ou validée par devis.
- « Devis » : proposition commerciale décrivant les produits ou prestations, quantités, prix, devise, taxes, livraison, calendrier, livrables et conditions particulières.
- « Prix de détail » : prix applicable à l'achat d'une quantité destinée à un achat individuel ou non éligible au tarif professionnel.
- « Prix de gros » : prix réduit soumis à des quantités minimales, paliers, conditions d'accès ou autres critères clairement affichés ou indiqués dans un devis.
- « SKU / référence » : identifiant permettant de distinguer un produit ou une variante donnée.
- « Jour ouvrable » : jour autre qu'un samedi, dimanche ou jour férié légal dans le territoire où l'obligation concernée doit être exécutée, sauf indication contraire.

## 3. INFORMATIONS SUR LES PRODUITS ET SERVICES

### 3.1. Présentation des offres

Assavendo s'efforce de présenter chaque produit ou prestation de façon exacte, compréhensible et suffisamment détaillée. Les fiches peuvent notamment indiquer les caractéristiques essentielles, dimensions, matériaux, tailles, couleurs, variantes, contenu du lot, quantité, compatibilité, fonctionnalités, conditions d'utilisation, disponibilité, prix, délais estimés et restrictions éventuelles.

Le client doit lire attentivement la fiche descriptive, les options sélectionnées et les conditions particulières affichées avant de commander. Pour les produits numériques, il doit vérifier les formats, logiciels, systèmes, versions et prérequis techniques mentionnés. Pour les prestations web, il doit examiner le périmètre, les livrables, les exclusions, le calendrier et les éléments restant à fournir.

### 3.2. Photographies et visuels

Les photographies, rendus, illustrations, maquettes et visuels sont fournis à titre de présentation. De légères différences de teinte, de luminosité, de cadrage ou de rendu peuvent résulter de l'écran utilisé, de l'éclairage, du procédé de fabrication ou de la présentation graphique.

Une différence mineure qui ne modifie pas les caractéristiques essentielles annoncées ne constitue pas nécessairement un défaut. En revanche, cette disposition ne réduit pas les droits du consommateur lorsque le produit livré n'est pas conforme à la description, au modèle ou à l'échantillon convenu.

### 3.3. Disponibilité et erreurs manifestes

Les offres sont proposées dans la limite des stocks, capacités de production, droits de distribution et disponibilités des fournisseurs partenaires. Une indication de disponibilité ne constitue pas une garantie absolue tant que la commande n'a pas été acceptée.

Si un produit devient indisponible après la commande, Assavendo en informe le client et lui propose, selon le cas, un délai révisé, une solution équivalente avec son accord exprès, ou l'annulation de la ligne concernée avec remboursement des sommes correspondantes. Aucune substitution substantielle ne sera imposée sans accord du client.

En cas d'erreur manifeste portant sur le prix, la description ou une caractéristique essentielle, Assavendo contactera le client avant l'exécution de la commande afin de lui proposer la confirmation de la commande corrigée ou son annulation avec remboursement intégral des sommes encaissées au titre de la ligne annulée. Cette clause ne permet pas de modifier unilatéralement un contrat déjà conclu en dehors des cas autorisés par la loi.

### 3.4. Modifications de catalogue

Assavendo peut ajouter, modifier ou retirer des produits et services du catalogue pour les commandes futures. Ces changements n'affectent pas les commandes déjà acceptées, sauf indisponibilité ou nécessité légale, et sous réserve des droits du client.

## 4. CRÉATION DU COMPTE CLIENT ET EXACTITUDE DES INFORMATIONS

### 4.1. Compte client

Certaines fonctions peuvent nécessiter la création d'un compte. Le client s'engage à fournir des renseignements exacts, à jour et complets, notamment son identité, son adresse électronique, son adresse de facturation, son adresse de livraison et, pour les professionnels, les informations de l'entreprise.

Le client doit conserver la confidentialité de ses identifiants et ne pas permettre à un tiers non autorisé d'utiliser son compte. Il doit informer Assavendo sans délai de toute utilisation suspecte ou non autorisée.

### 4.2. Utilisation du compte

Le client est responsable des opérations effectuées depuis son compte, sous réserve des dispositions impératives applicables et des cas où l'accès non autorisé résulte d'une faute imputable à Assavendo ou à un prestataire dont Assavendo répond.

Assavendo peut demander des informations complémentaires raisonnablement nécessaires à la vérification d'une commande, d'un paiement, d'une adresse de livraison ou d'une demande de compte professionnel.

### 4.3. Suspension ou fermeture

Assavendo peut suspendre temporairement l'accès à un compte en présence d'un risque de fraude, d'une atteinte à la sécurité, d'une utilisation manifestement abusive ou d'une violation substantielle des CGV. Dans la mesure du possible, le client sera informé du motif et des mesures nécessaires à la réactivation.

La suspension d'un compte ne prive pas le client de ses droits concernant une commande payée, une réclamation légitime ou les droits que la loi lui reconnaît.

## 5. PROCESSUS DE COMMANDE ET CONCLUSION DU CONTRAT

### 5.1. Étapes de commande

Le parcours de commande peut notamment comprendre les étapes suivantes :

1. sélection des produits, variantes ou prestations ;
2. choix des quantités et, le cas échéant, du niveau de vente au détail ou en gros ;
3. ajout au panier ;
4. vérification du panier, des quantités, des prix et des remises ;
5. saisie des informations de facturation et de livraison ;
6. choix du mode de livraison et du moyen de paiement ;
7. affichage du récapitulatif final incluant les taxes et frais connus ;
8. acceptation des CGV et validation de la commande ;
9. paiement et envoi de la confirmation de commande.

Le client doit vérifier l'ensemble des informations et corriger toute erreur avant de confirmer le paiement. Le récapitulatif final doit permettre de visualiser clairement le prix total à payer, la devise, les frais de livraison, les taxes connues et les éventuels frais supplémentaires annoncés.

### 5.2. Offre du client et acceptation par Assavendo

La validation du panier constitue une proposition de commande du client. L'accusé de réception automatique confirme uniquement que la demande a été reçue ; il ne vaut pas nécessairement acceptation définitive.

Sauf indication contraire clairement affichée, le contrat est conclu lorsque le paiement a été autorisé ou reçu et qu'Assavendo adresse au client une confirmation de commande indiquant que celle-ci est acceptée. Si Assavendo refuse la commande après encaissement, les sommes encaissées pour les articles ou prestations refusés sont remboursées sans retard injustifié.

Pour les prestations web ou commandes particulières, le contrat peut être conclu par l'acceptation écrite d'un devis et le paiement de l'acompte prévu. Le devis accepté et ses annexes font alors partie du contrat.

### 5.3. Confirmation sur support durable

Assavendo transmet au client une confirmation de commande par courrier électronique ou sur un autre support durable, dans le délai prévu par la loi applicable. Cette confirmation récapitule notamment la référence de commande, les produits ou prestations, les quantités, les prix, la devise, les taxes, les frais, l'adresse de livraison, les modalités essentielles d'exécution et, lorsqu'elles s'appliquent, les informations relatives au droit de rétractation.

Pour un contenu numérique fourni immédiatement, la confirmation indique également, lorsque la loi l'exige, le consentement exprès du client au commencement immédiat de la fourniture et sa reconnaissance de la perte du droit de rétractation.

### 5.4. Refus ou annulation avant acceptation

Assavendo peut refuser ou suspendre une commande avant son acceptation notamment en cas d'indisponibilité, d'informations insuffisantes, d'erreur manifeste, de suspicion raisonnable de fraude, de refus du paiement ou de restriction légale ou logistique. Le client sera informé dans la mesure du possible et tout paiement déjà reçu au titre de la commande non acceptée sera remboursé.

### 5.5. Archivage

Le client doit conserver les confirmations, factures, devis, courriels et documents contractuels reçus. Assavendo conserve les éléments de commande dans les conditions prévues par la loi et sa politique de confidentialité.

## 6. PRIX, DEVISES, TAXES ET FACTURATION

### 6.1. Prix affichés

Les prix sont affichés dans la devise sélectionnée par le client parmi celles proposées sur le Site. Le prix exact de la commande est celui figurant dans le récapitulatif final ou dans le devis accepté immédiatement avant le paiement.

Les prix sont présentés toutes taxes comprises lorsque la législation applicable et le statut fiscal d'Assavendo l'exigent. Lorsqu'une taxe n'est pas incluse ou ne peut pas être déterminée avant la saisie de l'adresse ou la confirmation du pays de destination, le Site doit l'indiquer clairement et l'afficher avant le paiement dans la mesure requise par la loi.

### 6.2. Prix confirmé et conversion de devise

Le montant total et la devise sont figés dans le récapitulatif de commande avant paiement, sous réserve d'une éventuelle conversion ou commission facturée séparément par la banque, l'émetteur de carte ou le prestataire de paiement du client. Ces frais externes ne sont pas fixés par Assavendo.

Lorsque le Site affiche un prix converti à titre indicatif, le montant exigible est celui indiqué dans la devise de paiement au dernier écran de validation. Le client doit vérifier ce montant avant de confirmer le paiement.

### 6.3. Frais supplémentaires

Les frais de livraison, d'emballage particulier, de traitement, de personnalisation, de douane ou autres frais applicables sont annoncés avant le paiement, dans la mesure où ils sont connus et doivent être communiqués à ce stade.

Aucun supplément facultatif ne sera ajouté sans le consentement exprès du client. Les options payantes doivent être clairement présentées et ne doivent pas être présélectionnées lorsque la loi interdit cette pratique.

### 6.4. Taxes et formalités d'importation

Pour les livraisons internationales, des droits de douane, taxes d'importation, frais de dédouanement ou autres prélèvements peuvent être exigibles dans le pays de destination. Le Site ou le devis indiquera, avant le paiement lorsque cela est déterminable, si ces montants sont inclus, pris en charge par Assavendo ou susceptibles d'être réclamés au destinataire.

Lorsque ces sommes sont légalement dues par le client en qualité d'importateur, celui-ci est responsable de leur paiement et des formalités qui lui incombent. Cette disposition ne s'applique pas lorsqu'Assavendo a expressément vendu avec livraison droits acquittés ou pris contractuellement en charge ces sommes.

### 6.5. Factures

Une facture ou un justificatif de paiement est émis selon les règles fiscales applicables. Pour les clients professionnels, les informations de facturation et de TVA doivent être communiquées correctement avant l'émission de la facture. Toute demande de correction doit être adressée au service client avec la référence de commande.

## 7. MODES DE PAIEMENT ET SÉCURISATION

### 7.1. Moyens de paiement

Les moyens de paiement proposés sont ceux affichés sur le Site au moment de la commande. Ils peuvent inclure les cartes bancaires, portefeuilles électroniques, virements ou autres prestataires de paiement, selon le pays, la devise et le type de commande.

La disponibilité d'un moyen de paiement peut varier selon la destination, le montant de la commande, le type de produit ou le contrôle du prestataire.

### 7.2. Autorisation et encaissement

La commande peut être soumise à une autorisation de paiement, une vérification de sécurité ou une validation manuelle. La préparation ou la livraison commence après confirmation du paiement, sauf accord écrit de paiement différé ou d'acompte.

Pour les professionnels, un paiement sur facture ou à échéance n'est possible que si Assavendo l'a expressément accepté par écrit. L'envoi d'un bon de commande professionnel ne vaut pas acceptation automatique d'un paiement à crédit.

### 7.3. Sécurité et fraude

Les paiements par carte sont traités par Stripe, lorsque ce prestataire est proposé au moment du paiement, au moyen de l'intégration sécurisée configurée sur le Site. Assavendo ne demande jamais au client de transmettre son numéro complet de carte ou son cryptogramme par courrier électronique ou messagerie ordinaire. Assavendo ne conserve pas les données complètes de carte dans ses propres systèmes ; elle peut recevoir de Stripe des références de transaction, le statut du paiement et des informations limitées nécessaires au suivi, au remboursement, à la comptabilité ou à la gestion d'une contestation.

L'intégration de paiement utilisée sur le Site repose sur Stripe Checkout, la page de paiement hébergée par Stripe : les données complètes de carte sont saisies et traitées directement par Stripe et ne sont ni captées ni conservées par Assavendo dans ses formulaires, journaux ou bases de données. Stripe peut agir comme sous-traitant pour certaines opérations et comme responsable de traitement indépendant pour d'autres, conformément à sa propre documentation de confidentialité.

Assavendo peut demander des informations proportionnées pour vérifier une transaction lorsqu'un risque raisonnable de fraude existe. En cas d'échec de vérification ou de refus du paiement, la commande peut être suspendue ou annulée, sous réserve des droits impératifs du client.

### 7.4. Paiement refusé ou contesté

En cas de paiement refusé, le client peut être invité à choisir un autre moyen de paiement. Une contestation bancaire ou une demande de rétrofacturation ne supprime pas les droits légaux du client, mais le client est invité à contacter d'abord Assavendo afin de permettre une résolution rapide, sans renoncer à ses recours.

### 7.5. Retard de paiement professionnel

Lorsqu'un délai de paiement a été accepté pour une commande B2B, toute somme échue et non réglée peut produire les intérêts et indemnités de recouvrement prévus par le contrat et, le cas échéant, par la législation applicable, notamment le Late Payment of Commercial Debts (Interest) Act 1998 dans la mesure où il s'applique. Assavendo peut suspendre les nouvelles livraisons ou prestations non encore exécutées après notification raisonnable, sous réserve des obligations légales et contractuelles.

## 8. VENTE AU DÉTAIL ET VENTE EN GROS – RÈGLES DU PANIER

### 8.1. Deux modes de vente

Assavendo peut proposer, pour certains produits, un tarif de détail et un tarif de gros. Le tarif applicable dépend du produit, de la quantité, du statut du compte, des minima de commande et des paliers affichés sur la fiche produit ou dans le devis.

Tous les produits ne sont pas nécessairement disponibles en gros. Les conditions grossistes peuvent varier selon la référence, la variante, le fournisseur, le pays de livraison ou la disponibilité.

### 8.2. Accès aux tarifs de gros

L'accès au tarif de gros peut nécessiter la création d'un compte professionnel et la validation des informations de l'entreprise par Assavendo. Assavendo peut demander notamment la dénomination de l'entreprise, son adresse, son numéro d'immatriculation, son numéro de TVA lorsqu'il existe, la nature de l'activité et les coordonnées d'un représentant autorisé.

La validation du compte professionnel ne garantit pas l'acceptation de toutes les commandes ni l'octroi d'un crédit commercial. Les prix et conditions de gros restent ceux indiqués pour chaque commande acceptée.

### 8.3. Quantités minimales et paliers

Chaque fiche produit ou devis indique, lorsqu'ils existent :

- la quantité minimale de commande ;
- le conditionnement obligatoire ou le multiple de commande ;
- les paliers de quantité ;
- le prix unitaire correspondant à chaque palier ;
- les éventuelles limites de quantité ;
- les délais particuliers de préparation ou de production.

Le client doit respecter les minima et multiples indiqués. Le système de panier peut refuser une quantité inférieure au minimum ou proposer automatiquement l'ajustement nécessaire. Aucun minimum général ne s'applique à l'ensemble de la boutique sauf indication expresse sur le Site ou dans le devis.

### 8.4. Calcul des remises par référence

Sauf mention expresse d'une promotion multi-produits, les seuils de gros se calculent séparément pour chaque référence/SKU et chaque variante. Les quantités de références différentes ne s'additionnent donc pas pour atteindre un palier de gros.

Exemple de principe : si un palier de prix est défini à partir de 20 unités d'une référence donnée, le client doit commander 20 unités de cette même référence pour bénéficier de ce palier. Commander 10 unités de cette référence et 10 unités d'une autre référence ne donne pas automatiquement droit au tarif de 20 unités.

Les produits vendus en assortiments, packs ou lots peuvent faire l'objet d'une règle spécifique indiquée dans leur fiche. Les tailles ou variantes ne sont regroupées pour le calcul d'un palier que si le Site l'indique clairement.

### 8.5. Calcul automatique du panier

Le panier recalcule les prix à chaque modification de quantité, de variante, de code promotionnel ou de mode de livraison. Le prix unitaire de gros applicable est celui du palier atteint au moment de la validation finale.

Si le client réduit ensuite la quantité et passe sous le seuil du palier, le système recalcule le prix selon le palier réellement atteint. Le client doit vérifier le nouveau total avant de payer.

Les remises de gros et les codes promotionnels ne sont pas cumulables sauf mention explicite. Le panier affiche la remise effectivement appliquée et son mode de calcul.

### 8.6. Commandes mixtes détail/gros

Un panier peut contenir des produits vendus au détail et des produits vendus en gros lorsque le Site l'autorise. Chaque ligne conserve son propre mode de tarification, son minimum, ses conditions de conditionnement et ses éventuels délais.

L'achat en gros d'une ligne ne transforme pas automatiquement les autres lignes en achats de gros. Des frais de livraison distincts peuvent s'appliquer si les produits proviennent de fournisseurs, entrepôts ou pays différents.

### 8.7. Fractionnement et modification des commandes

Sauf autorisation indiquée dans la fiche produit ou le devis, un conditionnement obligatoire ne peut pas être fractionné. Une commande en gros peut être expédiée en plusieurs colis ou à plusieurs dates si cela est nécessaire à son exécution ; les conséquences sur les frais et le calendrier sont communiquées au client.

Toute demande de modification après validation est soumise à l'accord d'Assavendo et à la faisabilité auprès du fournisseur. Une modification peut entraîner un ajustement du prix, du délai ou des frais de transport. Aucune modification payante ne sera effectuée sans information préalable et accord du client.

### 8.8. Devis de gros et commandes sur mesure

Pour les commandes volumineuses, récurrentes, personnalisées ou nécessitant un transport particulier, Assavendo peut établir un devis distinct. Le devis précise sa durée de validité, les quantités, les prix, les taxes, les frais de livraison, les modalités de paiement, les éventuels acomptes et les délais estimés.

Un devis n'est accepté que lorsque le client manifeste son accord par le moyen indiqué et satisfait aux conditions de paiement qui y figurent. Toute modification du devis doit faire l'objet d'un accord écrit.

### 8.9. Absence de droit de rétractation professionnel

Un client professionnel ne bénéficie pas automatiquement du droit de rétractation de 14 jours réservé aux consommateurs dans certains contrats à distance. Les annulations, retours et modifications de commandes B2B sont régis par le devis, les présentes CGV et les règles légales applicables aux professionnels.

Cette règle ne prive pas une personne qui est juridiquement un consommateur des protections impératives dont elle bénéficie.

## 9. LIVRAISON DES PRODUITS PHYSIQUES

### 9.1. Préparation et expédition

Les produits physiques peuvent être stockés, préparés ou expédiés directement par Assavendo ou par un Fournisseur partenaire. Le nom du fournisseur ou de l'entrepôt n'est pas nécessairement celui qui apparaît sur le colis ou le relevé de transport.

Sauf indication claire contraire au moment de l'achat, Assavendo reste l'interlocuteur contractuel du client et demeure responsable envers celui-ci des obligations de vente qu'elle a acceptées. Le recours à un fournisseur partenaire ou à un transporteur ne réduit pas les droits légaux du client. Les modalités opérationnelles de préparation, de suivi, de livraison internationale et de traitement des colis sont détaillées dans la [Politique de livraison]([[LINK:shipping]]).

### 9.2. Adresse de livraison

Le client doit fournir une adresse complète, exacte et accessible, avec les indications nécessaires à la livraison. Il est responsable des conséquences d'une adresse erronée ou incomplète qu'il a fournie, sous réserve de la responsabilité d'Assavendo ou du transporteur lorsqu'elle est engagée.

Toute demande de changement d'adresse après expédition dépend de l'accord du transporteur et peut entraîner des frais supplémentaires annoncés au client avant leur mise à sa charge.

### 9.3. Délais de livraison

Les délais indiqués sur les fiches produits, dans le panier, le devis ou la confirmation sont des estimations lorsqu'ils sont expressément présentés comme tels. Ils dépendent notamment de la disponibilité, du fournisseur, de la préparation, du transporteur, des formalités douanières, des conditions météorologiques et de la destination.

Lorsqu'un délai ferme est expressément accepté, il fait partie du contrat. Pour les consommateurs auxquels le Consumer Rights Act 2015 s'applique, les produits doivent être livrés sans retard injustifié et, sauf accord différent, au plus tard dans les 30 jours suivant la conclusion du contrat. Les droits du consommateur en cas de non-livraison ou de retard important restent applicables.

Si un retard devient prévisible, Assavendo informe le client dès que raisonnablement possible et lui indique les options disponibles, sans préjudice de ses droits légaux.

### 9.4. Livraison fractionnée

Une commande peut être expédiée en plusieurs colis, notamment lorsque les articles proviennent de partenaires ou d'entrepôts différents. Dans la mesure du possible, le client en est informé. Les livraisons fractionnées n'entraînent pas de supplément non annoncé au client.

Pour le calcul d'un délai légal de rétractation d'une commande consommateur comprenant plusieurs biens livrés séparément, le point de départ est déterminé par la législation applicable, notamment la réception du dernier bien ou du dernier lot lorsque cette règle s'applique.

### 9.5. Transfert des risques pour les consommateurs

Pour une vente à un consommateur relevant du Consumer Rights Act 2015, du droit de l'Union européenne applicable ou d'une législation nationale équivalente, les risques de perte ou d'endommagement du produit ne passent pas au consommateur avant que celui-ci, ou une personne désignée par lui autre que le transporteur, prenne physiquement possession du bien. Les exceptions légales, notamment lorsque le consommateur charge lui-même un transporteur indépendant qui n'a pas été proposé par Assavendo, demeurent applicables.

### 9.6. Transfert des risques pour les professionnels

Pour une vente B2B, sauf condition de livraison différente convenue dans le devis ou dans un accord de transport, les risques sont transférés au client professionnel lorsque les marchandises sont livrées à l'adresse convenue et mises à sa disposition. Si les parties conviennent d'un Incoterm, celui-ci prévaut pour les questions qu'il régit. Les règles impératives applicables restent réservées.

### 9.7. Réception et vérification

Le client est invité à vérifier l'état apparent du colis au moment de la livraison et à signaler au transporteur, lorsque cela est possible, les dommages manifestes. Il doit également contacter Assavendo dès que possible en joignant des photographies et la référence de commande.

L'absence de réserve auprès du transporteur ne supprime pas les droits légaux du consommateur en cas de produit défectueux ou non conforme.

### 9.8. Colis non remis, adresse incorrecte ou absence du destinataire

En cas d'absence, de point relais, d'adresse inaccessible ou de défaut de retrait, le client doit suivre les instructions du transporteur. Les frais de réexpédition imputables à une adresse erronée ou à une absence répétée peuvent être facturés lorsque la loi le permet et après information du client.

Si un colis est déclaré perdu ou non livré, Assavendo ouvre une enquête auprès du transporteur ou du fournisseur et informe le client de la procédure. Les droits du consommateur en matière de livraison et de remboursement demeurent applicables.

### 9.9. Retrait, livraison spéciale ou installation

Lorsqu'un retrait, une livraison sur rendez-vous, une installation ou un service supplémentaire est proposé, les conditions, frais et obligations du client sont précisés avant le paiement. Le client doit rendre possible l'accès au lieu de livraison lorsque cette condition a été annoncée.

## 10. PRODUITS NUMÉRIQUES ET LIVRAISON ÉLECTRONIQUE

### 10.1. Modes de livraison numérique

Les produits numériques sont livrés après confirmation du paiement, généralement par lien de téléchargement, espace client, courrier électronique, code d'accès ou activation sur une plateforme indiquée. Le mode de livraison applicable est précisé sur la fiche du produit ou dans la confirmation. Lorsque le client est un consommateur et que la fourniture immédiate intervient avant l'expiration du délai légal de rétractation, elle est subordonnée au recueil préalable du consentement exprès et de la reconnaissance de perte du droit de rétractation lorsque la loi l'exige. À défaut, la fourniture commence à l'expiration du délai applicable, sauf exception légale.

### 10.2. Délais et accès

Sauf indication particulière, la mise à disposition intervient après validation du paiement. Certains produits peuvent nécessiter un traitement manuel, une activation ou une vérification ; le délai estimé est alors indiqué au client.

Le client doit vérifier sa boîte de réception, ses courriers indésirables et l'adresse électronique associée à sa commande. Il doit contacter Assavendo si le lien est inaccessible ou si le contenu annoncé n'est pas disponible.

### 10.3. Compatibilité et prérequis

Le client est responsable de vérifier, avant achat, que son équipement, système, logiciel, connexion et version sont compatibles avec les prérequis publiés. Assavendo communique les informations de compatibilité dont elle dispose.

Cette obligation de vérification ne dégage pas Assavendo de ses obligations légales lorsque le contenu numérique n'est pas conforme à la description, aux fonctionnalités promises ou aux exigences légales applicables.

### 10.4. Licence d'utilisation

Sauf indication contraire dans la fiche produit ou dans une licence distincte, l'achat d'un produit numérique accorde au client une licence personnelle, non exclusive, non transférable et limitée à l'usage prévu par la description du produit.

Le client ne peut pas revendre, redistribuer, publier, partager, mettre à disposition du public, sous-licencier ou exploiter commercialement le fichier ou ses éléments lorsque cette utilisation n'est pas expressément autorisée par la licence. Les licences multi-utilisateurs, commerciales, étendues ou destinées à la revente doivent être indiquées expressément et peuvent donner lieu à un prix différent.

### 10.5. Sauvegarde et conservation

Le client est invité à télécharger et sauvegarder ses fichiers dès leur mise à disposition. Sauf indication de durée d'accès, le lien de téléchargement peut être soumis à une limite de validité technique ou de sécurité annoncée sur la fiche. Une telle limite ne peut pas priver le consommateur de ses droits légaux ni rendre illusoire l'accès au produit payé.

### 10.6. Perte, corruption ou défaut du fichier

En cas de lien défectueux, fichier corrompu, accès impossible ou contenu différent de ce qui a été vendu, le client doit contacter Assavendo. Assavendo examine la demande et met en œuvre, selon le cas et les droits applicables, la correction, le remplacement, le rétablissement de l'accès, la réduction de prix ou le remboursement.

### 10.7. Absence de renonciation automatique aux droits

Le fait qu'un produit soit téléchargeable ou livré instantanément ne supprime pas, à lui seul, les droits légaux du consommateur en cas de défaut de conformité. La perte éventuelle du droit de rétractation concerne uniquement le droit de changer d'avis dans les conditions prévues par la loi et par la clause 13.3 ci-dessous.

## 11. PRESTATIONS WEB ET SERVICES NUMÉRIQUES

### 11.1. Périmètre contractuel

Toute prestation web doit faire l'objet, avant paiement ou commencement des travaux, d'une description écrite suffisamment précise. Selon le projet, le devis ou cahier des charges doit indiquer notamment :

- la nature de la prestation et les objectifs convenus ;
- les livrables et fonctionnalités inclus ;
- les pages, écrans, intégrations ou modules concernés ;
- les technologies, plateformes ou outils envisagés lorsqu'ils sont déterminés ;
- les contenus, accès et éléments à fournir par le client ;
- le calendrier, les étapes et les délais estimés ;
- le nombre de cycles de retours ou révisions inclus ;
- le prix, la devise, les taxes et l'échéancier de paiement ;
- les éléments exclus, options et prestations récurrentes éventuelles ;
- les modalités de livraison, validation et mise en production.

Le devis accepté, son cahier des charges et ses annexes prévalent pour les éléments spécifiques du projet en cas de différence avec une disposition générale des présentes CGV, sauf disposition impérative contraire.

### 11.2. Obligations du client

Le client s'engage à transmettre en temps utile des informations exactes, textes, images, logos, accès, validations et instructions nécessaires à l'exécution de la prestation. Il garantit disposer des droits ou autorisations nécessaires sur les éléments qu'il fournit.

Les retards de transmission, validations tardives, changements répétés de direction ou informations inexactes peuvent entraîner un décalage du calendrier et, lorsque le périmètre est modifié, un devis complémentaire.

### 11.3. Révisions et demandes de modification

Le nombre de révisions incluses est celui indiqué dans le devis. Une révision consiste à ajuster un livrable dans le périmètre initialement accepté. Une nouvelle fonctionnalité, un changement majeur de direction, une page supplémentaire ou une demande qui modifie le périmètre constitue une demande de changement et peut faire l'objet d'un prix et d'un délai supplémentaires.

Assavendo soumet le coût ou l'incidence d'une modification au client avant de l'exécuter. Aucune modification payante n'est réputée acceptée par le seul silence du client.

### 11.4. Validation et réception des livrables

Les modalités de présentation, test et validation des livrables sont celles du devis. Le client doit examiner les livrables dans le délai convenu et communiquer des observations précises. L'absence de retour peut entraîner la suspension du calendrier ou la clôture administrative d'une étape lorsque le devis le prévoit clairement, mais ne prive pas le consommateur de ses droits légaux en cas de défaut de conformité.

### 11.5. Hébergement, noms de domaine et services tiers

Sauf mention dans le devis, l'hébergement, le nom de domaine, les licences de logiciels tiers, les abonnements à des plateformes, les frais d'API, la maintenance récurrente, les campagnes publicitaires, le référencement continu et les services externes ne sont pas inclus dans le prix de création.

Lorsqu'un service tiers est nécessaire, le client peut être tenu de souscrire directement auprès de ce prestataire et d'accepter ses conditions. Les tarifs, disponibilités et conditions de ces prestataires peuvent évoluer indépendamment d'Assavendo.

### 11.6. Délais et dépendances

Les délais de réalisation sont ceux indiqués dans le devis et peuvent dépendre de la réception des contenus, accès, validations, paiements et prestations de tiers. Assavendo informe le client lorsqu'un événement susceptible de modifier sensiblement le calendrier est identifié.

### 11.7. Résultats et limites

Sauf engagement exprès et mesurable inscrit au devis, Assavendo ne garantit pas un positionnement particulier sur les moteurs de recherche, un volume de ventes, un niveau de trafic, un taux de conversion, une disponibilité permanente d'une plateforme tierce ou un résultat commercial déterminé.

Assavendo s'engage à fournir la prestation avec le soin et la compétence requis par le contrat et la loi applicable. Cette clause ne limite pas les garanties légales du consommateur.

### 11.8. Maintenance et assistance

La maintenance, l'assistance, les mises à jour et la surveillance ne sont incluses que si elles sont expressément prévues au devis ou souscrites séparément. Le devis indique alors la durée, le périmètre, les horaires ou délais de réponse, les exclusions et le prix.

### 11.9. Propriété intellectuelle des livrables

Les droits accordés au client sur les livrables spécifiques sont déterminés dans le devis. Sauf stipulation contraire, la cession ou licence des droits prévue au devis ne prend effet qu'après paiement intégral des sommes dues pour les livrables concernés.

Assavendo conserve ses outils, méthodes, bibliothèques, composants préexistants, modèles génériques, savoir-faire et éléments réutilisables. Les composants tiers restent soumis à leurs propres licences. Le client conserve les droits sur les contenus qu'il a fournis.

## 12. ABONNEMENTS, RENOUVELLEMENTS ET PAIEMENTS RÉCURRENTS

### 12.1. Disponibilité

La présente clause s'applique uniquement si Assavendo propose effectivement un abonnement, une adhésion ou un service récurrent sur le Site. Les conditions propres à l'offre doivent être affichées avant la souscription.

### 12.2. Informations précontractuelles

Avant de souscrire, le client doit pouvoir consulter clairement la nature de l'abonnement, son contenu, son prix total ou périodique, la fréquence des prélèvements, la durée minimale éventuelle, la période d'essai ou tarif promotionnel, les conditions de renouvellement, les modalités de résiliation et les conditions d'évolution du prix.

### 12.3. Renouvellement et prélèvements

Lorsque le contrat prévoit un renouvellement automatique, le client en est informé avant de souscrire. Le montant, la périodicité et la date prévisible du prochain prélèvement sont indiqués dans l'offre et, lorsque cela est requis, rappelés au client.

Aucun renouvellement payant ne doit résulter d'une période d'essai ou d'une offre gratuite sans que cette conséquence ait été clairement annoncée et acceptée conformément à la loi.

### 12.4. Résiliation

Le client peut résilier son abonnement selon les modalités affichées dans son espace client ou sur le Site. Les modalités de résiliation doivent être accessibles, compréhensibles et conformes aux règles impératives applicables. La résiliation empêche les renouvellements futurs à compter de la date effective prévue au contrat et par la loi ; elle n'entraîne pas automatiquement le remboursement d'une période déjà commencée, sauf droit légal, engagement spécifique ou défaut de conformité.

### 12.5. Règles britanniques applicables à partir du 1er janvier 2027

À compter du 1er janvier 2027, les règles relatives aux contrats d'abonnement prévues par le Digital Markets, Competition and Consumers Act 2024, notamment son chapitre 2 de la partie 4, et par le Consumer Subscription Contracts (Cancellation and Information) Regulations 2026 s'appliquent aux contrats B2C entrant dans leur champ et conclus à partir de cette date, sous réserve des exclusions et conditions prévues par ces textes.

Pour ces contrats, Assavendo met en place les informations précontractuelles requises, les notifications ou rappels légalement exigés, les modalités de résiliation appropriées et les périodes de rétractation spécifiques prévues par les textes. Les périodes et modalités légales prévalent sur toute disposition contraire des présentes CGV. Les obligations applicables aux contrats conclus avant la date d'entrée en vigueur sont déterminées par les règles transitoires pertinentes.

La présente clause ne remplace pas les informations détaillées à fournir dans le parcours de souscription ni les notifications individuelles obligatoires. Si Assavendo propose des abonnements, les écrans de souscription, les paramètres de renouvellement et le mécanisme de résiliation sont configurés conformément à ces règles avant leur mise en vente.

## 13. DROIT DE RÉTRACTATION DES CONSOMMATEURS

### 13.1. Principe général

Lorsqu'un consommateur conclut à distance un contrat auquel le Consumer Contracts (Information, Cancellation and Additional Charges) Regulations 2013 s'applique, notamment au Royaume-Uni, il dispose en principe d'un délai de 14 jours pour exercer son droit de rétractation, sans avoir à justifier sa décision, sous réserve des exceptions et conditions prévues par la loi.

Pour les consommateurs résidant dans un État membre de l'Union européenne, le droit de rétractation résulte notamment de la législation nationale mettant en œuvre la Directive 2011/83/UE, ainsi que de toute règle nationale plus protectrice applicable. Pour les autres pays, les droits impératifs de rétractation et d'annulation prévus par la loi locale sont réservés.

Le droit de rétractation ne s'applique pas automatiquement aux achats effectués par un client professionnel. Il ne s'applique pas non plus aux catégories de contrats ou de biens exclues par la loi.

### 13.2. Produits physiques

Pour une vente de produits physiques, le délai de rétractation de 14 jours commence en principe le lendemain du jour où le consommateur, ou la personne qu'il a désignée autre que le transporteur, prend physiquement possession du produit.

Lorsque plusieurs produits commandés dans une même commande sont livrés séparément, le délai commence en principe le lendemain de la réception du dernier produit. Des règles spécifiques peuvent s'appliquer aux livraisons par lots ou aux livraisons régulières.

Le consommateur doit notifier sa décision de se rétracter avant la fin du délai. Il dispose ensuite d'un délai supplémentaire de 14 jours à compter de cette notification pour renvoyer le produit, sauf si Assavendo propose de le récupérer ou si une autre règle légale s'applique.

Le produit doit être manipulé avec le soin nécessaire pour en établir la nature, les caractéristiques et le fonctionnement. Le consommateur peut être responsable de la dépréciation résultant de manipulations allant au-delà de ce qui serait raisonnablement nécessaire pour examiner le produit dans un magasin, dans les limites prévues par la loi.

### 13.3. Produits numériques non fournis sur support matériel

Pour un produit numérique fourni sans support matériel, le délai légal de rétractation est en principe de 14 jours à compter de la conclusion du contrat.

Si le consommateur souhaite accéder au contenu immédiatement, avant l'expiration du délai, Assavendo ne commence la fourniture anticipée que si le consommateur :

- donne son consentement exprès à ce que la fourniture commence avant la fin du délai de rétractation ; et
- reconnaît expressément qu'il perdra son droit de rétractation lorsque la fourniture du contenu numérique commencera ; et
- reçoit la confirmation de ce consentement et de cette reconnaissance sur un support durable lorsque la loi l'exige.

Le seul paiement, l'ouverture d'un compte ou le fait de cliquer sur un bouton de téléchargement ne remplace pas nécessairement le consentement et la reconnaissance exprès requis. Assavendo doit conserver une preuve du consentement recueilli.

Si les conditions légales ne sont pas réunies, le client conserve les droits de rétractation et de remboursement que la loi lui reconnaît. Dans tous les cas, la perte du droit de rétractation ne supprime pas les recours légaux en cas de contenu numérique défectueux ou non conforme.

### 13.4. Prestations de services et prestations web

Pour un contrat de service conclu à distance, le délai de rétractation est en principe de 14 jours à compter de la conclusion du contrat.

Assavendo ne commence normalement l'exécution avant la fin de ce délai que si le consommateur en fait une demande expresse. Lorsque le consommateur se rétracte après avoir demandé le commencement anticipé, il peut devoir payer la part proportionnelle du service déjà exécutée jusqu'à la communication de sa décision, à condition que les informations et demandes requises par la loi aient été correctement recueillies.

Le consommateur perd le droit de rétractation lorsque le service a été entièrement exécuté pendant le délai, uniquement si son exécution a commencé après sa demande expresse et s'il a reconnu qu'il perdrait son droit une fois le contrat entièrement exécuté, conformément à la loi. La réception d'un brief, de fichiers ou d'instructions ne constitue pas, à elle seule, une demande expresse de commencement anticipé ni une renonciation au droit de rétractation.

### 13.5. Exceptions légales

Le droit de rétractation peut être exclu ou limité dans les cas prévus par la loi, notamment, sous réserve des conditions précises applicables :

- les produits confectionnés selon les spécifications du consommateur ou clairement personnalisés ;
- les biens susceptibles de se détériorer ou de se périmer rapidement ;
- certains biens scellés qui ne peuvent être renvoyés pour des raisons de santé ou d'hygiène lorsque leur sceau a été retiré après la livraison ;
- certains enregistrements audio ou vidéo ou logiciels informatiques fournis sous emballage scellé lorsque le sceau a été retiré ;
- certains journaux, périodiques ou magazines, sauf abonnement ;
- certains services ou contenus numériques lorsque les conditions légales de perte du droit sont réunies.

L'exception applicable doit être interprétée strictement et ne peut pas être invoquée de façon générale pour refuser une réclamation liée à un défaut, une erreur de livraison ou une non-conformité.

### 13.6. Comment exercer le droit de rétractation

Le consommateur peut notifier sa décision par une déclaration claire envoyée à :

- **E-mail :** [[EMAIL]]
- **Courrier :** [[LEGAL_NAME]], [[ADDRESS]]


La notification doit comprendre, dans la mesure du possible, le nom du client, la référence de commande, le produit ou service concerné et la décision non équivoque de se rétracter. Un formulaire type peut être proposé sur le Site, mais son utilisation n'est pas obligatoire si la loi autorise toute déclaration claire.

### 13.7. Frais de retour en cas de rétractation simple

Lorsque le consommateur exerce son droit de rétractation pour changer d'avis, les frais directs de retour sont à sa charge uniquement si cette information lui a été communiquée avant la conclusion du contrat et dans les limites autorisées par la loi. Si Assavendo a accepté de prendre ces frais en charge ou n'a pas correctement informé le consommateur, les règles légales correspondantes s'appliquent.

Les frais de retour d'un produit défectueux, non conforme ou expédié par erreur sont pris en charge conformément à la loi applicable et à la clause relative aux garanties légales.

### 13.8. Remboursement après rétractation

En cas de rétractation valable, Assavendo rembourse les paiements dus, y compris le coût de la livraison standard lorsque la loi l'impose. Si le consommateur a choisi un mode de livraison plus coûteux que le mode standard le moins cher proposé, le supplément de livraison n'a pas à être remboursé dans la mesure autorisée par la loi.

Pour une vente de biens, lorsque Assavendo n'a pas proposé de récupérer les biens, le remboursement peut être différé jusqu'à réception des biens ou jusqu'à ce que le consommateur fournisse une preuve de leur renvoi, selon l'événement qui survient en premier, dans les conditions légales. Le remboursement intervient sans retard injustifié et au plus tard dans le délai légal applicable, en principe 14 jours.

Le remboursement est effectué par le même moyen de paiement que celui utilisé lors de la transaction initiale, sauf accord exprès du consommateur pour un autre moyen. Aucun frais de remboursement ne lui est facturé.

### 13.9. Retours de courtoisie

En dehors du droit légal de rétractation et des garanties légales, un retour commercial ou échange peut être accepté à titre de geste commercial si Assavendo l'annonce ou l'accorde par écrit. Les conditions d'un tel geste commercial ne réduisent pas les droits légaux du client.

## 14. RETOURS, PRODUITS DÉFECTUEUX ET NON-CONFORMITÉ

### 14.1. Procédure de signalement

Pour toute demande relative à un produit manquant, endommagé, défectueux, incorrect ou non conforme, le client doit contacter [[EMAIL]], en indiquant la référence de commande, le produit concerné, une description du problème et, si possible, des photographies ou tout autre élément utile. Les étapes pratiques de notification, de retour, de remboursement et de suivi de la demande sont également décrites dans la [Politique de retours et remboursements]([[LINK:returns]]).

Assavendo peut demander des informations raisonnablement nécessaires pour comprendre le défaut et organiser un retour, une inspection, une réparation ou un remplacement. Cette procédure ne doit pas retarder ou empêcher l'exercice des droits légaux.

### 14.2. Produits physiques vendus aux consommateurs au Royaume-Uni

Lorsque le Consumer Rights Act 2015 s'applique, les produits doivent notamment être de qualité satisfaisante, adaptés à l'usage particulier porté à la connaissance du vendeur lorsque celui-ci a été accepté, et conformes à leur description, à l'échantillon ou au modèle pertinent.

Le consommateur peut bénéficier notamment :

- du droit de rejet à court terme, en principe pendant 30 jours à compter du point de départ légal, pour un produit non conforme ;
- du droit à la réparation ou au remplacement dans les conditions prévues par la loi ;
- du droit à une réduction de prix ou au rejet final lorsque les conditions légales sont réunies, notamment après une réparation ou un remplacement infructueux ou impossible.

Le délai de 30 jours correspond au droit de rejet à court terme prévu par le droit britannique ; il ne constitue pas une limite générale à tous les recours pour défaut de conformité. Les recours et délais après cette période demeurent ceux prévus par la loi.

Les frais nécessaires à la réparation ou au remplacement d'un produit non conforme sont pris en charge par Assavendo dans les conditions prévues par la loi. Les droits du consommateur ne peuvent pas être exclus ou restreints par les présentes CGV.

### 14.2 bis. Produits physiques vendus aux consommateurs dans l'Union européenne

Pour les consommateurs relevant du droit de l'Union européenne, les règles nationales mettant en œuvre la Directive (UE) 2019/771 prévoient en principe une garantie légale de conformité d'au moins deux ans à compter de la livraison des biens. Certains États membres peuvent accorder une protection plus longue ou des modalités plus favorables.

En cas de défaut de conformité, le consommateur bénéficie des recours prévus par la loi nationale applicable, qui comprennent généralement une mise en conformité gratuite par réparation ou remplacement, puis, lorsque les conditions légales sont réunies, une réduction de prix ou la résolution du contrat et le remboursement. L'ordre des recours, les présomptions de preuve, les délais et les exceptions dépendent de la législation nationale applicable.

Les garanties légales nationales plus favorables et les autres droits impératifs du consommateur restent pleinement réservés.

### 14.3. Produits numériques

Les contenus numériques doivent présenter la qualité, les fonctionnalités, la compatibilité et les autres caractéristiques prévues par le contrat et par la loi. En cas de non-conformité, le consommateur peut bénéficier, selon le cas, de la réparation ou du remplacement du contenu, d'une réduction de prix ou d'un remboursement conformément au Consumer Rights Act 2015.

### 14.4. Prestations de services

Les prestations de services doivent être exécutées avec le soin et la compétence requis et conformément aux informations contractuelles pertinentes. En cas de manquement, le consommateur peut notamment demander une nouvelle exécution lorsque cela est possible et raisonnable, ou une réduction de prix dans les situations prévues par la loi.

### 14.5. Garanties commerciales et garanties fabricant

Une garantie commerciale ou une garantie fabricant est distincte des droits légaux du client. Ses conditions, sa durée, son garant et sa procédure sont ceux figurant dans le document de garantie applicable. L'existence ou l'expiration d'une garantie commerciale ne supprime pas les droits légaux dont le client bénéficie contre le vendeur.

### 14.6. Retours professionnels

Pour les clients professionnels, les demandes de retour, remplacement ou remboursement sont traitées conformément au devis, aux conditions B2B et à la loi applicable. Le client professionnel doit inspecter les marchandises dans un délai raisonnable après livraison et signaler rapidement les défauts apparents, sans que cela ne supprime les droits relatifs aux défauts non apparents ou aux garanties légales applicables.

Un retour B2B pour simple convenance n'est accepté que si Assavendo l'autorise par écrit. Les produits personnalisés, fabriqués sur commande, ouverts, utilisés ou commandés spécialement pour le client professionnel peuvent être exclus des retours commerciaux, sous réserve des droits qui ne peuvent légalement être exclus.

### 14.7. Produits manquants ou erreur de préparation

Si un produit manque dans un colis ou si un article différent a été livré, le client doit le signaler dès que possible. Après vérification, Assavendo organise, selon le cas, l'envoi de l'article manquant, le remplacement de l'article incorrect, un avoir accepté par le client ou un remboursement conforme à ses droits.

## 15. ANNULATION PAR ASSAVENDO OU INDISPONIBILITÉ

### 15.1. Impossibilité d'exécution

Si Assavendo ne peut pas exécuter tout ou partie d'une commande pour une raison légitime, notamment une indisponibilité définitive, une interruption de production, une restriction d'exportation ou une impossibilité logistique, Assavendo en informe le client et propose, selon les circonstances, un nouveau délai, une solution alternative acceptée par le client ou l'annulation de la partie concernée.

### 15.2. Remboursement

Lorsque la commande ou une ligne est annulée sans faute du client et qu'un paiement a été reçu, les sommes correspondant à la partie non exécutée sont remboursées sans retard injustifié. Le remboursement est effectué par le moyen de paiement initial, sauf accord différent ou règle légale contraire.

### 15.3. Absence de substitution forcée

Assavendo ne remplace pas un produit par un produit substantiellement différent sans l'accord exprès du client. Un article présenté comme équivalent peut être proposé, mais le client reste libre de refuser et de demander les solutions prévues par la loi ou par le contrat.

## 16. PROPRIÉTÉ INTELLECTUELLE ET CONTENU DU CLIENT

### 16.1. Éléments appartenant à Assavendo

Les marques, noms commerciaux, logos, textes, descriptions, photographies, illustrations, éléments graphiques, modèles, interfaces, logiciels, bases de données et contenus du Site sont protégés par les droits de propriété intellectuelle applicables. Sauf autorisation écrite, le client ne peut pas les reproduire, modifier, distribuer, commercialiser ou exploiter au-delà de ce qui est nécessaire pour utiliser le Site et les produits achetés conformément à leur licence.

### 16.2. Contenus fournis par le client

Le client garantit qu'il possède les droits, licences et autorisations nécessaires sur les textes, images, vidéos, marques, données et autres contenus transmis à Assavendo. Il autorise Assavendo à les utiliser uniquement dans la mesure nécessaire à l'exécution de la commande, à la livraison, au support et aux obligations légales.

Le client s'engage à ne pas transmettre de contenu illicite, contrefaisant, diffamatoire, portant atteinte aux droits de tiers ou contraire aux règles applicables.

### 16.3. Livrables sur mesure

Les droits d'utilisation ou de propriété intellectuelle relatifs aux livrables créés spécialement pour le client sont définis dans le devis ou le contrat de prestation. À défaut de stipulation claire, aucune cession générale de droits n'est présumée au-delà des droits expressément accordés par la loi et du droit d'utiliser le livrable aux fins pour lesquelles il a été commandé et payé.

### 16.4. Références commerciales

Assavendo ne peut utiliser le nom, le logo, le projet ou les résultats identifiables d'un client comme référence commerciale, étude de cas ou publication promotionnelle qu'avec l'autorisation du client, sauf si le client a expressément accepté cette utilisation dans le devis ou un accord distinct.

## 17. UTILISATION DU SITE ET COMPORTEMENTS INTERDITS

Le client s'engage à utiliser le Site de manière licite, loyale et conforme aux présentes CGV. Il s'interdit notamment :

- d'utiliser le Site pour une activité frauduleuse ou contraire à la loi ;
- de porter atteinte à la sécurité, à l'intégrité ou au fonctionnement du Site ;
- d'accéder sans autorisation à un compte, système, serveur ou espace réservé ;
- d'introduire un logiciel malveillant ou tout code nuisible ;
- d'extraire ou de réutiliser de manière illicite les contenus, bases de données ou éléments protégés ;
- de publier ou transmettre un contenu portant atteinte aux droits de tiers.

Assavendo peut prendre les mesures proportionnées nécessaires à la sécurité et à la protection du Site, notamment restreindre un accès, bloquer une transaction suspecte ou préserver les éléments utiles à une enquête, sous réserve des droits du client et de la législation applicable.

## 18. FOURNISSEURS PARTENAIRES ET PRESTATAIRES TIERS

### 18.1. Exécution par des partenaires

Assavendo peut confier à des fournisseurs, fabricants, entrepôts, transporteurs ou prestataires spécialisés certaines opérations de fabrication, de stockage, de préparation, de livraison, d'hébergement, de paiement ou de support. Lorsque ces opérations nécessitent la communication de données personnelles, Assavendo limite les informations transmises à ce qui est raisonnablement nécessaire à la mission confiée, par exemple les coordonnées de livraison et les références de commande au transporteur ou au fournisseur chargé de l'expédition.

Sauf indication claire que le client conclut directement un contrat avec un tiers, ces partenaires interviennent pour l'exécution des engagements d'Assavendo. Leur intervention ne supprime pas les obligations contractuelles d'Assavendo envers le client. Les rôles et obligations de protection des données de chaque prestataire sont décrits dans la Politique de confidentialité, selon les traitements concernés.

### 18.2. Contrats directs avec des tiers

Si le Site ou le devis indique expressément que le client souscrit directement à un service tiers, ce service est soumis aux conditions du prestataire concerné. Assavendo précise, dans la mesure où elle en dispose, l'identité ou la nature du prestataire et les éléments essentiels de cette relation.

### 18.3. Liens externes

Le Site peut contenir des liens vers des plateformes ou sites externes. Assavendo ne contrôle pas nécessairement ces contenus et ne répond pas des pratiques de tiers indépendants, sous réserve de toute responsabilité prévue par la loi.

## 19. DONNÉES PERSONNELLES ET COOKIES

Les données personnelles sont traitées conformément à la [Politique de confidentialité]([[LINK:privacy]]) d'Assavendo. Selon les fonctions utilisées, les traitements peuvent concerner la gestion des comptes, des commandes au détail ou en gros, des paiements, des livraisons, des retours, des prestations web, du service client, de la sécurité du Site et des obligations légales. La Politique de confidentialité décrit les catégories de données traitées, les finalités, les bases juridiques, les destinataires, les transferts internationaux, les durées de conservation, les droits des personnes et les moyens de les exercer.

Les paiements par carte sont traités par Stripe au moyen de la page de paiement hébergée Stripe Checkout. Assavendo ne reçoit ni ne conserve les données complètes de carte dans ses propres systèmes. Les rôles et traitements propres de Stripe sont détaillés dans la Politique de confidentialité et dans la documentation de Stripe.

L'utilisation des cookies et technologies similaires est décrite à la section 9 de la [Politique de confidentialité]([[LINK:privacy]]). Le Site n'utilise que des cookies et stockages locaux strictement nécessaires à son fonctionnement (panier, session, langue et thème) ; aucun cookie de mesure d'audience, de publicité ou de suivi intersites n'est déposé. Les technologies strictement nécessaires peuvent être utilisées sans consentement ; vous pouvez à tout moment les supprimer ou les bloquer dans les réglages de votre navigateur.

Les présentes CGV ne remplacent pas la Politique de confidentialité. Le consentement aux communications commerciales ou aux cookies facultatifs n'est pas une condition de la commande. Pour toute question ou réclamation relative aux données personnelles ou pour exercer un droit, le client peut écrire à : [[EMAIL]].

## 20. RESPONSABILITÉ

### 20.1. Principes généraux

Assavendo répond de ses obligations contractuelles dans les limites prévues par la loi applicable. Aucune disposition des présentes CGV n'exclut ou ne limite une responsabilité qui ne peut légalement être exclue ou limitée.

### 20.2. Responsabilités qui ne peuvent être exclues

Rien dans les CGV n'exclut ni ne limite la responsabilité d'une partie en cas de décès ou de dommage corporel causé par sa négligence, de fraude ou de déclaration frauduleuse, ni toute autre responsabilité dont l'exclusion est interdite par la loi. Les droits impératifs des consommateurs, les garanties légales de conformité et les recours qui ne peuvent faire l'objet d'une renonciation restent pleinement applicables.

### 20.3. Consommateurs

À l'égard d'un consommateur, Assavendo n'est responsable que dans les limites autorisées par la loi, notamment pour les pertes qui étaient prévisibles au moment de la conclusion du contrat et qui résultent d'un manquement imputable à Assavendo, sous réserve des règles impératives. Aucune stipulation ne prive le consommateur d'un recours légal.

### 20.4. Clients professionnels

Dans la mesure permise par la loi et sous réserve des responsabilités qui ne peuvent être exclues, Assavendo n'est pas responsable envers un Client professionnel des pertes indirectes ou consécutives, de la perte de bénéfices, de chiffre d'affaires, d'opportunités commerciales, de clientèle, d'économies escomptées ou de données résultant d'un usage professionnel, sauf lorsque ces pertes résultent d'une responsabilité qui ne peut être exclue.

Pour les contrats B2B, toute limitation financière de responsabilité doit être expressément prévue dans le devis lorsqu'elle est nécessaire. À défaut, la responsabilité est appréciée selon la loi et le contrat applicables. Toute exclusion ou restriction est soumise aux règles de validité et de caractère raisonnable, notamment à l'Unfair Contract Terms Act 1977 lorsqu'il s'applique.

### 20.5. Événements extérieurs

Assavendo n'est pas responsable d'un retard ou d'une inexécution causé par un événement extérieur échappant raisonnablement à son contrôle, sous réserve des droits impératifs du consommateur et des obligations qui demeurent applicables. Les conséquences et mesures de mitigation sont précisées à la clause 21.

### 20.6. Sauvegardes et équipements du client

Le client est responsable de la sauvegarde régulière de ses propres données et de la sécurité de ses équipements, sauf lorsque le contrat prévoit expressément une prestation de sauvegarde ou lorsqu'une obligation légale incombe à Assavendo.

## 21. FORCE MAJEURE ET ÉVÉNEMENTS EXCEPTIONNELS

### 21.1. Définition

Un événement de force majeure ou un événement échappant raisonnablement au contrôle d'Assavendo peut inclure notamment une catastrophe naturelle, un incendie majeur, une guerre, un acte terroriste, une émeute, une épidémie, une interruption majeure des réseaux de transport ou de télécommunication, une panne générale d'énergie, une cyberattaque d'ampleur, une décision gouvernementale, un embargo, une grève générale ou une défaillance majeure d'un fournisseur indispensable, lorsqu'un tel événement empêche ou retarde réellement l'exécution et ne pouvait raisonnablement être évité.

### 21.2. Information et limitation des effets

La partie affectée informe l'autre partie dans un délai raisonnable, décrit l'effet prévisible sur l'exécution et prend des mesures raisonnables pour limiter les conséquences. Les délais sont prolongés pendant la durée de l'empêchement dans la mesure permise par la loi et le contrat.

### 21.3. Impossibilité prolongée

Si l'événement rend définitivement impossible l'exécution d'une commande ou se prolonge au-delà d'une période raisonnable, les parties recherchent une solution appropriée. Lorsque le contrat est annulé et qu'un paiement a été reçu pour une prestation ou un produit non fourni, les sommes correspondantes sont traitées conformément à la loi et au contrat. Cette clause ne peut pas supprimer un droit légal de remboursement.

## 22. RÉCLAMATIONS ET SERVICE CLIENT

### 22.1. Contact

Pour toute question, demande d'information, réclamation ou difficulté relative à une commande, le client peut contacter Assavendo :


- **E-mail :** [[EMAIL]]
- **Adresse postale :** [[LEGAL_NAME]], [[ADDRESS]]
- **Délai de réponse :** nous répondons généralement sous 1 jour ouvré (du lundi au vendredi, hors jours fériés).
- **Site internet :** [[SITE]]


### 22.2. Informations à fournir

Afin de faciliter le traitement, le client est invité à communiquer son nom, sa référence de commande, l'adresse électronique utilisée lors de l'achat, le produit ou service concerné, une description précise de la difficulté et les documents utiles.

### 22.3. Traitement

Assavendo accuse réception de la réclamation dans un délai raisonnable et s'efforce d'y répondre de manière claire et complète. Si une enquête auprès d'un fournisseur, d'un transporteur ou d'un prestataire de paiement est nécessaire, le client est informé lorsque cela est utile.

Le traitement interne d'une réclamation ne suspend pas les délais légaux et ne prive pas le client de la possibilité d'exercer ses droits auprès d'une autorité, d'un organisme de règlement des litiges ou d'une juridiction compétente.

### 22.4. Règlement extrajudiciaire

Lorsque la loi applicable ou un organisme compétent prévoit un mécanisme de règlement extrajudiciaire des litiges, le client peut y recourir dans les conditions prévues par ce mécanisme. Assavendo communiquera les informations pertinentes lorsqu'une telle obligation lui incombe.

## 23. DURÉE, RÉSILIATION ET EFFETS

### 23.1. Contrats ponctuels

Pour les ventes ponctuelles de produits physiques ou numériques, le contrat prend fin lorsque les obligations principales des parties ont été exécutées, sous réserve des garanties, licences, obligations de paiement, droits de propriété intellectuelle, réclamations et autres clauses qui, par leur nature, survivent à son exécution.

### 23.2. Prestations continues

Pour une prestation récurrente, une maintenance ou un abonnement, la durée et les modalités de résiliation sont celles du devis ou de l'offre souscrite et des dispositions impératives applicables.

### 23.3. Résiliation pour manquement

En cas de manquement substantiel d'une partie à ses obligations, l'autre partie peut demander la régularisation dans un délai raisonnable et, si le manquement n'est pas corrigé ou s'il est impossible à corriger, exercer les recours prévus par le contrat et la loi. Les droits du consommateur ne sont pas restreints par cette clause.

## 24. MODIFICATION DES CGV

Assavendo peut mettre à jour les présentes CGV pour tenir compte de l'évolution de ses produits, services, pratiques commerciales ou obligations légales. La version mise à jour est publiée sur le Site avec une nouvelle date de mise à jour.

La version applicable à une commande est celle acceptée lors de la conclusion de cette commande. Pour les contrats à exécution continue ou les abonnements, toute modification substantielle est notifiée au client lorsque la loi ou le contrat l'exige ; le client dispose alors des droits de résiliation ou autres recours prévus par la loi et le contrat.

## 25. DROIT APPLICABLE ET JURIDICTION COMPÉTENTE

### 25.1. Droit applicable

Sous réserve des règles impératives qui s'appliquent au consommateur en raison de son pays de résidence ou des circonstances du contrat, les présentes CGV sont soumises au droit de l'Angleterre et du pays de Galles.

Le choix du droit applicable ne prive pas un consommateur des protections impératives dont il bénéficie en vertu de la législation applicable à sa situation.

### 25.2. Juridiction

Pour les clients professionnels, tout litige relatif à une commande relève des tribunaux compétents du territoire indiqué à la clause 25.1, sauf règle impérative, convention valable différente ou condition particulière du devis.

Pour les consommateurs, les juridictions compétentes sont déterminées par les règles de compétence applicables. Aucune stipulation des présentes CGV n'oblige un consommateur à saisir un tribunal qui ne serait pas compétent en vertu des règles impératives qui lui sont applicables.

### 25.3. Langue

Les présentes CGV sont rédigées en français. Une traduction anglaise est publiée sur le Site à titre informatif ; en cas de divergence d'interprétation, la version française prévaut, sous réserve des protections linguistiques impératives dont bénéficie le consommateur dans le pays où il réside. Cette clause ne peut pas être utilisée pour écarter une telle protection.

## 26. DISPOSITIONS FINALES

### 26.1. Intégralité

Les présentes CGV, les fiches produits, le récapitulatif de commande, les devis acceptés et les politiques expressément incorporées constituent l'ensemble des documents contractuels applicables à la commande, sous réserve des droits impératifs et des documents particuliers valablement acceptés.

### 26.2. Hiérarchie des documents

En cas de contradiction, les dispositions impératives de la loi prévalent. Pour une prestation ou une commande sur devis, les conditions particulières du devis prévalent sur les dispositions générales des présentes CGV pour les seuls éléments qu'elles règlent expressément. Les fiches produits et le récapitulatif final complètent les présentes CGV pour les caractéristiques et prix de l'offre commandée.

### 26.3. Nullité partielle

Si une disposition des présentes CGV est déclarée invalide, illégale ou inapplicable, les autres dispositions restent en vigueur dans la mesure permise par la loi. La disposition concernée sera interprétée ou remplacée dans la mesure nécessaire pour respecter au mieux son objectif licite, sans porter atteinte aux droits impératifs du client.

### 26.4. Absence de renonciation

Le fait pour Assavendo de ne pas exercer immédiatement un droit ou un recours ne constitue pas une renonciation à ce droit ou à ce recours.

### 26.5. Cession

Le client ne peut céder un contrat ou transférer ses droits et obligations sans l'accord écrit d'Assavendo, sauf lorsque la loi autorise une telle cession ou lorsque la clause serait inopposable au consommateur. Assavendo peut transférer ses droits et obligations à un successeur ou à une société du même groupe dans le cadre d'une réorganisation ou d'une cession d'activité, à condition de ne pas réduire les droits du client et de respecter les obligations légales d'information.

### 26.6. Communications électroniques

Le client accepte de recevoir les communications nécessaires à la commande par voie électronique, notamment par courrier électronique ou dans son espace client, lorsque la loi le permet. Ces messages peuvent concerner la confirmation, le paiement, l'expédition, l'accès à un produit numérique, une demande de vérification, une facture, la sécurité du compte ou le traitement d'une réclamation.

Les communications publicitaires ou de prospection commerciale ne sont pas une condition de l'achat. Elles sont envoyées conformément aux règles applicables, notamment aux règles de consentement, aux exceptions légalement admises pour les clients existants (« soft opt-in ») lorsque toutes leurs conditions sont réunies, et aux droits d'opposition et de désinscription. Le fait de passer une commande ne vaut pas, à lui seul, inscription à une newsletter.

## 27. RÉFÉRENCES LÉGALES PRINCIPALES

Les présentes CGV ont notamment été structurées en tenant compte des textes suivants, dans la mesure où ils sont applicables et dans leur version en vigueur :

- Consumer Rights Act 2015 (Royaume-Uni), relatif notamment aux droits concernant les biens, contenus numériques et services, à la conformité, aux recours et aux clauses abusives ;
- Consumer Contracts (Information, Cancellation and Additional Charges) Regulations 2013 (SI 2013/3134), notamment les informations précontractuelles, la confirmation du contrat, le droit de rétractation, la fourniture anticipée de services et de contenus numériques, les retours et remboursements ;
- Digital Markets, Competition and Consumers Act 2024, notamment les dispositions relatives aux contrats d'abonnement ;
- Consumer Subscription Contracts (Cancellation and Information) Regulations 2026 (SI 2026/1275), entrées en vigueur le 1er janvier 2027 ;
- Sale of Goods Act 1979, Unfair Contract Terms Act 1977 et Late Payment of Commercial Debts (Interest) Act 1998, dans la mesure où ils s'appliquent aux contrats professionnels ;
- UK General Data Protection Regulation (UK GDPR), Data Protection Act 2018 tel que modifié notamment par le Data (Use and Access) Act 2025, et Privacy and Electronic Communications Regulations 2003 (PECR), pour les traitements et communications relevant du droit britannique ;
- Règlement général sur la protection des données (UE) 2016/679 et législations locales de protection des données, lorsque leur champ d'application concerne le traitement ;
- règles fiscales, douanières, de commerce électronique et de protection des consommateurs applicables dans les territoires desservis.

Cette liste est indicative et ne remplace pas l'application de toute autre règle impérative pertinente.
`,
  },
  privacy: {
    title: "Politique de confidentialité",
    eyebrow: 'Informations légales',
    summary: "Comment Assavendo collecte, utilise, conserve et protège vos données personnelles, et comment exercer vos droits (UK GDPR, RGPD, PECR).",
    body: `## 1. OBJET, PORTÉE ET PRINCIPES

La présente Politique de confidentialité explique comment Assavendo collecte, utilise, conserve, protège et, lorsque cela est nécessaire, communique des données à caractère personnel lorsque vous consultez le site, créez un compte, effectuez un achat au détail ou en gros, demandez un devis, utilisez un produit numérique, commandez une prestation web, contactez le service client ou interagissez avec nos communications.

Elle s’applique aux visiteurs, prospects, clients consommateurs, clients professionnels, représentants d’entreprises, bénéficiaires d’une commande et autres personnes dont les données sont traitées dans le cadre des activités d’Assavendo.

Assavendo applique les principes de licéité, loyauté, transparence, limitation des finalités, minimisation des données, exactitude, limitation de conservation, sécurité et responsabilité. Nous collectons les informations nécessaires à la gestion des commandes et de la relation client ; selon les fonctionnalités réellement utilisées, certains traitements peuvent aussi concerner la création et la sécurisation d’un compte, la vérification d’un compte grossiste, la prévention de la fraude, le support, les prestations web, les obligations comptables et fiscales, ainsi que le fonctionnement et la sécurité du site.

Nous ne demandons pas de données sensibles pour effectuer un achat ordinaire. Merci de ne pas nous transmettre de données relatives à votre santé, vos opinions politiques, votre religion, votre vie sexuelle, vos données biométriques ou d’autres catégories particulières, sauf si cela est strictement nécessaire à une demande spécifique et qu’un cadre légal approprié a été préalablement défini.

## 2. IDENTITÉ DU RESPONSABLE DU TRAITEMENT

Le responsable du traitement est l’entité juridique qui exploite la boutique Assavendo et détermine les finalités et moyens essentiels des traitements décrits dans cette politique :

[[IDENTITY]]

Dans cette politique, « Assavendo », « nous », « notre » et « nos » désignent cette entité juridique. Le nom commercial Assavendo ne remplace pas l’identification de la société exploitante.

Délégué à la protection des données (DPO) : Assavendo n’a pas désigné de délégué à la protection des données. Les demandes relatives aux données personnelles sont traitées par l’équipe en charge de la confidentialité, joignable à l’adresse [[EMAIL]].

Représentant dans l’Espace économique européen (EEE) : à la date de la présente politique, Assavendo n’a pas désigné de représentant au titre de l’article 27 du RGPD de l’EEE. Toute demande relative à vos données personnelles peut être adressée directement à l’adresse [[EMAIL]].

## 3. CATÉGORIES DE DONNÉES QUE NOUS POUVONS TRAITER

Les données effectivement traitées dépendent des fonctions que vous utilisez et de la nature de votre relation avec Assavendo. Nous ne collectons pas nécessairement toutes les catégories ci-dessous pour chaque personne.

### 3.1. Données d’identification et de contact

- nom et prénom ;
- adresse e-mail ;
- numéro de téléphone, si vous le fournissez ou si nécessaire à la livraison ;
- adresses de facturation et de livraison ;
- pays, région, ville, code postal et autres informations nécessaires à l’acheminement ;
- langue et préférences de communication, si elles sont enregistrées.

### 3.2. Données de compte et d’authentification

Lorsque vous créez un compte : identifiant de compte, adresse e-mail de connexion, informations de profil, préférences, état du compte, historique de connexion et éléments techniques nécessaires à l’authentification et à la sécurité. Les mots de passe sont stockés sous une forme cryptographiquement protégée (hachage adapté) par la plateforme d’authentification utilisée (Supabase Auth) ; ils ne sont jamais conservés en clair.

### 3.3. Données de commande, de paiement et de facturation

- produits, variantes, quantités, prix, devise, remises, frais et taxes ;
- références de commande, dates, statuts, historique d’achat, événements et numéros de suivi de livraison ou de retour, preuves de remise ou de non-réception, retours et remboursements ;
- informations nécessaires à l’établissement des factures et justificatifs ;
- informations de paiement limitées transmises par le prestataire de paiement, telles que référence de transaction, statut, montant, devise, moyen de paiement, marque de carte ou derniers chiffres lorsqu’ils sont communiqués au commerçant ;
- informations nécessaires au traitement d’une contestation, d’un remboursement ou d’une demande de vérification.

Les données complètes de carte, notamment le numéro complet et le cryptogramme de sécurité, sont saisies et traitées directement par Stripe sur sa page de paiement hébergée (Stripe Checkout). Assavendo ne reçoit ni ne conserve ces données dans ses propres systèmes. Stripe communique à Assavendo des références et informations limitées nécessaires au suivi du paiement, aux remboursements, à la comptabilité ou au traitement d’une contestation.

### 3.4. Données professionnelles et commandes en gros

Pour l’ouverture ou la vérification d’un compte grossiste, l’établissement d’un devis ou une commande B2B, nous pouvons traiter : dénomination de l’entreprise, forme juridique, adresse professionnelle, numéro d’immatriculation, numéro de TVA lorsqu’il existe, secteur d’activité, coordonnées du représentant, fonction, preuve de son habilitation, historique des demandes de gros, volumes, références et conditions tarifaires. Nous ne devons demander que les éléments proportionnés à la vérification et à la relation commerciale envisagée.

### 3.5. Données liées aux produits numériques et prestations web

Pour fournir un fichier ou une licence numérique, nous pouvons traiter les informations nécessaires à la livraison, à l’accès, à l’assistance, à la gestion des licences et à la preuve du consentement au commencement immédiat lorsque la loi l’exige.

Pour une prestation web, nous pouvons traiter les briefs, textes, images, logos, contenus, instructions, validations, fichiers, demandes de modification, échanges de support, informations techniques et éléments de projet transmis par le client. Lorsque le client transmet des données personnelles appartenant à des tiers dans le cadre de son projet, il lui appartient de vérifier qu’il dispose d’une base légale et des autorisations nécessaires. Les rôles respectifs d’Assavendo et du client (responsable de traitement, responsables conjoints ou sous-traitant) sont précisés dans le devis ou un accord de traitement lorsque la prestation implique un traitement de données personnelles pour le compte du client.

Les mots de passe, clés secrètes, jetons d’accès ou identifiants sensibles ne doivent pas être envoyés par e-mail ordinaire. Lorsqu’un accès technique est indispensable, un canal sécurisé et une méthode de révocation doivent être convenus.

### 3.6. Échanges et service client

Nous pouvons traiter le contenu des messages adressés au service client, les pièces jointes pertinentes, les réclamations, les demandes de remboursement, les réponses, les historiques d’assistance et les informations nécessaires pour vérifier l’identité du demandeur et résoudre sa demande.

### 3.7. Données techniques, de navigation et de sécurité

Selon la configuration du site, du serveur et des outils de sécurité, nous pouvons traiter : adresse IP, date et heure d’accès, pages consultées, URL de provenance, type et version du navigateur, système d’exploitation, langue, identifiants de session, données de l’appareil, journaux d’erreurs, événements techniques, paramètres de sécurité et informations de détection d’activités inhabituelles. Une localisation approximative peut parfois être déduite de l’adresse IP ; nous ne prétendons pas recueillir votre position GPS précise à moins qu’une fonction ne la demande séparément.

### 3.8. Préférences marketing et consentements

Nous pouvons conserver votre choix concernant les newsletters, offres commerciales, alertes, cookies, communications et préférences de confidentialité, ainsi que la date, l’heure, la source et la version du texte ayant servi à recueillir un consentement ou une opposition.

### 3.9. Données reçues de tiers

Dans certains cas, nous pouvons recevoir des données de Stripe ou d’un autre prestataire de paiement, d’un fournisseur partenaire, d’un transporteur, d’un prestataire technique, d’un outil de prévention de la fraude ou d’une source publique professionnelle, dans la mesure nécessaire à la commande, à la vérification d’une entreprise, à la livraison, à la sécurité ou à la conformité légale. Lorsque la loi l’exige, nous vous informerons de la source et des catégories de données concernées.

## 4. FINALITÉS ET BASES JURIDIQUES DES TRAITEMENTS

Nous ne traitons les données que pour des finalités déterminées et sur une base juridique appropriée. La base juridique dépend du traitement concret. Une même donnée peut être utilisée pour plusieurs finalités compatibles, mais chaque finalité doit être justifiée.

### 4.1. Création et gestion du compte

**Finalités :** créer et administrer le compte, permettre la connexion, mémoriser les préférences, présenter l’historique et fournir les fonctions demandées.

**Base juridique :** exécution du contrat ou mesures précontractuelles prises à votre demande ; intérêt légitime pour assurer la sécurité et prévenir les usages abusifs.

### 4.2. Traitement, paiement et exécution des commandes

**Finalités :** enregistrer les commandes, confirmer les achats, traiter les paiements, établir les factures, préparer et expédier les produits, suivre les événements de livraison, vérifier les remises ou non-réceptions, fournir les produits numériques, coordonner les fournisseurs, organiser les retours et collectes, gérer les étiquettes et suivis de retour, les remboursements, les garanties et les demandes après-vente.

**Base juridique :** exécution du contrat ; respect des obligations légales applicables, notamment comptables, fiscales et de conservation de justificatifs.

### 4.3. Vente en gros et relation B2B

**Finalités :** examiner les demandes de compte professionnel, vérifier les renseignements d’entreprise, établir les devis, appliquer les paliers de prix, gérer les volumes, la facturation et le suivi commercial.

**Base juridique :** mesures précontractuelles et exécution du contrat ; obligation légale lorsque les informations sont nécessaires à la fiscalité ou à la comptabilité ; intérêt légitime à prévenir les demandes frauduleuses et à gérer les relations professionnelles.

### 4.4. Prestations web et projets personnalisés

**Finalités :** analyser le besoin, préparer le devis, organiser le projet, recevoir les contenus et validations, livrer les travaux, assurer l’assistance et gérer les modifications.

**Base juridique :** mesures précontractuelles et exécution du contrat. Lorsque des données sont traitées pour le compte d’un client, les rôles et instructions sont formalisés dans le document contractuel approprié.

### 4.5. Service client, réclamations et litiges

**Finalités :** répondre aux demandes, identifier une commande, résoudre les problèmes, documenter les réclamations et défendre ou exercer des droits en justice.

**Base juridique :** exécution du contrat, obligation légale et intérêt légitime à assurer un service client efficace et à gérer les réclamations et litiges.

### 4.6. Sécurité, prévention de la fraude et protection du site

**Finalités :** authentifier les utilisateurs, vérifier des paiements ou commandes à risque, prévenir les abus, protéger les comptes, détecter les attaques, conserver des journaux de sécurité et assurer la continuité du service.

**Base juridique :** intérêt légitime à protéger Assavendo, ses clients, ses prestataires et ses systèmes ; obligation légale lorsqu’une mesure est imposée par un texte. Les contrôles doivent être proportionnés et ne pas aller au-delà de ce qui est nécessaire.

### 4.7. Obligations légales et demandes des autorités

**Finalités :** tenir les documents comptables et fiscaux, satisfaire aux obligations applicables, répondre à une demande légale valide et coopérer avec les autorités compétentes.

**Base juridique :** respect d’une obligation légale ; intérêt légitime à établir, exercer ou défendre des droits lorsque cela est applicable.

### 4.8. Amélioration du site et statistiques

**Finalités :** assurer le fonctionnement, la sécurité et la disponibilité du site, diagnostiquer les erreurs techniques et améliorer les parcours.
**Base juridique :** intérêt légitime à exploiter et sécuriser le site ; consentement lorsque l’utilisation de cookies ou technologies similaires l’exige. À la date de la présente politique, aucun outil de mesure d’audience ou de publicité soumis à consentement n’est déployé ; si un tel outil était ajouté, il ne serait activé qu’après obtention du consentement requis.

### 4.9. Marketing et communications commerciales

**Finalités :** adresser, lorsque cela est légalement permis, des nouveautés, offres, promotions et informations sur les produits ou services d’Assavendo.
**Base juridique :** consentement lorsque celui-ci est requis ; ou exception de type « soft opt-in » pour les clients existants lorsque toutes les conditions légales sont respectées. À la date de la présente politique, Assavendo n’adresse pas de newsletter ni de prospection commerciale par voie électronique en dehors des messages nécessaires à la commande. Chaque message commercial proposerait un moyen simple de se désinscrire ; le fait de passer une commande n’entraîne pas automatiquement l’inscription à une newsletter.

Vous pouvez retirer votre consentement ou vous opposer à la prospection à tout moment, notamment en écrivant à [[EMAIL]]. Le retrait n’affecte pas la licéité des traitements effectués avant ce retrait.

### 4.10. Cookies et technologies similaires

**Finalités :** maintenir le panier et la session, sécuriser la connexion, mémoriser les préférences (langue, devise, pays, thème) et permettre le fonctionnement des fonctions demandées. Les technologies utilisées sont décrites en détail à la section 9.
**Base juridique :** intérêt légitime à assurer le fonctionnement et la sécurité du site ; consentement lorsque l’utilisation de cookies ou technologies similaires l’exige. Aucune technologie soumise à consentement n’est activée à la date de la présente politique.

## 5. CARACTÈRE OBLIGATOIRE OU FACULTATIF DES DONNÉES

Certaines informations sont nécessaires pour conclure ou exécuter une commande : par exemple les coordonnées requises pour confirmer une commande, facturer, livrer ou fournir un service numérique. Si vous ne fournissez pas ces informations, nous pouvons ne pas être en mesure de traiter la commande ou la demande concernée.

D’autres informations sont facultatives, notamment certaines données de profil, préférences ou réponses à des enquêtes. Le refus de fournir une donnée facultative ne doit pas vous empêcher d’acheter, sauf si cette donnée devient nécessaire pour une fonction que vous avez expressément demandée.

Le consentement à recevoir des communications marketing ou à utiliser des cookies soumis à consentement est facultatif et n’est pas une condition de la vente. Les champs obligatoires sont signalés clairement dans les formulaires.

## 6. DESTINATAIRES ET COMMUNICATION DES DONNÉES

Nous ne vendons pas vos données personnelles. Nous ne les communiquons pas à des tiers pour qu’ils vous adressent leur propre publicité indépendante, sauf information claire et base légale distincte, notamment votre consentement lorsque celui-ci est requis.

Selon les besoins de votre commande et les outils effectivement activés, les catégories de destinataires peuvent comprendre :

### 6.1. Stripe et prestataires de paiement

Stripe traite les paiements et les informations associées. Selon le service et l’opération, Stripe peut agir comme sous-traitant pour certains traitements et comme responsable de traitement indépendant pour d’autres, par exemple pour ses propres obligations, la prévention de la fraude ou la conformité réglementaire. Les traitements propres de Stripe sont décrits dans sa politique de confidentialité : https://stripe.com/privacy et son centre de confidentialité : https://stripe.com/legal/privacy-center. D’autres prestataires de paiement ne sont utilisés que s’ils sont présentés au moment du paiement.

### 6.2. Fournisseurs, fabricants, entrepôts et transporteurs

Pour livrer une commande physique, nous transmettons au fournisseur, à l’entrepôt ou au transporteur uniquement les informations nécessaires à la préparation, à l’expédition, au suivi et à la remise du colis, par exemple nom, adresse de livraison, téléphone si nécessaire, contenu ou référence de colis et instructions de livraison utiles. En cas de retour, de remplacement ou de réclamation, nous pouvons également transmettre les données strictement nécessaires à l'émission d'une étiquette de retour, à l'organisation d'une collecte, au suivi du colis retourné ou à la vérification d'une perte ou d'un dommage. Nous pouvons recevoir du transporteur des informations de suivi, des événements de remise, une preuve de livraison ou les éléments d'une enquête de non-réception. Les fournisseurs ne peuvent utiliser ces données que dans le cadre de l’opération confiée et conformément aux obligations contractuelles et légales applicables.

### 6.3. Prestataires techniques et d’exploitation

Les principaux prestataires techniques utilisés par Assavendo à la date de la présente politique sont :

- **Stripe** – traitement des paiements (Stripe Checkout) : https://stripe.com/privacy ;
- **Vercel** – hébergement et diffusion du site : https://vercel.com/legal/privacy-policy ;
- **Supabase** – base de données, authentification des comptes et stockage des fichiers, hébergés dans l’Union européenne (région eu-central-1) : https://supabase.com/privacy ;
- **Google Fonts** – chargement des polices de caractères du site : https://policies.google.com/privacy ;
- **ExchangeRate-API (open.er-api.com)** – taux de change indicatifs utilisés pour l’affichage des prix dans la devise choisie.

Seuls les prestataires réellement utilisés figurent dans cette liste.

### 6.4. Conseillers et autorités

Nous pouvons communiquer les informations pertinentes à nos comptables, auditeurs, assureurs, avocats et conseillers professionnels lorsqu’ils en ont besoin pour leur mission, ainsi qu’aux administrations, autorités réglementaires, juridictions ou services chargés de l’application de la loi lorsque la loi l’impose ou l’autorise.

### 6.5. Opérations sur l’entreprise

En cas de fusion, acquisition, restructuration, vente d’actifs ou transfert d’activité, des données limitées peuvent être communiquées aux parties concernées et à leurs conseillers, sous réserve de mesures de confidentialité et des obligations de protection des données applicables. Les personnes concernées seront informées lorsque la loi l’exige.

### 6.6. Responsabilités des prestataires

Lorsqu’un prestataire traite les données uniquement sur nos instructions, il intervient en principe comme sous-traitant et est lié par un contrat conforme aux exigences applicables. Certains prestataires, notamment Stripe pour certaines opérations, peuvent agir comme responsables de traitement indépendants. Le rôle exact dépend de chaque traitement et de la documentation contractuelle concernée.

## 7. TRANSFERTS INTERNATIONAUX DE DONNÉES

Assavendo est exploitée par une entité immatriculée au Royaume-Uni et peut servir des clients situés dans plusieurs pays. Les données peuvent être traitées dans le pays où Assavendo est établie ainsi que dans les pays où se trouvent ses prestataires, leurs infrastructures ou leurs sous-traitants ultérieurs. Le lieu d’établissement d’un prestataire ne suffit pas toujours à déterminer le lieu effectif de traitement.

Lorsqu’un transfert soumis aux règles britanniques de transfert international est effectué vers un pays ne bénéficiant pas d’un règlement d’adéquation britannique applicable, nous devons mettre en place un mécanisme autorisé, par exemple des garanties appropriées et, lorsque nécessaire, une évaluation du risque du transfert. Pour les données soumises au RGPD de l’EEE, des mécanismes conformes au RGPD de l’EEE doivent également être utilisés lorsque cela est requis.

Les mécanismes possibles comprennent notamment une décision d’adéquation applicable, l’International Data Transfer Agreement britannique, l’Addendum britannique aux clauses contractuelles types de l’Union européenne ou les clauses contractuelles types de l’Union européenne, selon la loi applicable et les circonstances du transfert. Une exception légale ne sera utilisée que si ses conditions sont réunies.

Principaux transferts et garanties :

- **Stripe** – Irlande et États-Unis – données de paiement et de facturation, informations de transaction – traitement des paiements, prévention de la fraude et obligations réglementaires – garanties : clauses contractuelles types et engagements contractuels publiés par Stripe.
- **Vercel** – États-Unis et réseau mondial de diffusion – données techniques, journaux d’accès, contenu des pages – hébergement et diffusion du site – garanties : clauses contractuelles types.
- **Supabase** – Union européenne (région eu-central-1, Francfort) – données de compte, de commande, de catalogue et de contact – base de données, authentification et stockage – hébergement au sein de l’Espace économique européen.
- **Google Fonts** – États-Unis – adresse IP et données techniques du navigateur – chargement des polices de caractères – garanties : clauses contractuelles types.

Pour obtenir une copie des garanties applicables ou des informations sur le lieu de traitement des données, écrivez à [[EMAIL]].

Les données sont hébergées et traitées dans les pays et régions décrits ci-dessus. Le lieu d’établissement d’un prestataire ne détermine pas à lui seul le lieu effectif de traitement.

## 8. DURÉES DE CONSERVATION

Nous conservons les données pendant une durée limitée, proportionnée à la finalité du traitement, puis nous les supprimons, les anonymisons ou les archivons de manière sécurisée lorsque la loi l’autorise ou l’exige. La durée dépend du type de donnée, du statut du client, du délai de prescription applicable, des obligations comptables et fiscales et de l’existence d’un litige.

Les repères suivants constituent notre calendrier de conservation :

- Données de compte : pendant la durée d’activité du compte. Après clôture ou demande valable de suppression, les données non nécessaires sont supprimées ou anonymisées dans un délai opérationnel de 30 jours, sous réserve des éléments devant être conservés pour une obligation légale, la prévention de la fraude ou la défense de droits.
- Données de commande, factures et pièces comptables/fiscales : pendant la période exigée par les lois fiscales et comptables applicables. Pour une société britannique, les documents nécessaires aux obligations de Corporation Tax doivent généralement être conservés pendant six ans à compter de la fin de l’exercice financier auquel ils se rapportent, avec des cas où une conservation plus longue est requise. Le délai applicable peut varier selon la nature du document.
- Données de livraison, retours, garanties et réclamations : pendant le temps nécessaire à l’exécution de la commande, au traitement des retours et garanties, et à l’expiration des délais de réclamation ou de prescription applicables.
- Données de comptes grossistes et dossiers B2B : pendant la relation commerciale puis le temps nécessaire aux obligations comptables, fiscales, contractuelles et à la gestion des litiges.
- Données relatives aux projets web : pendant la durée du projet et de l’assistance prévue, puis selon les obligations contractuelles, les délais de prescription et les besoins de preuve. Les fichiers de travail non nécessaires sont supprimés selon une procédure interne documentée.
- Messages du service client : pendant le traitement de la demande et la période nécessaire à la gestion d’éventuelles contestations, selon leur nature.
- Journaux techniques et de sécurité : pendant une durée proportionnée au risque et aux exigences opérationnelles, définie dans la configuration des systèmes : 12 mois.
- Données de prospection : jusqu’au retrait du consentement ou à l’opposition, ou jusqu’à ce que les données ne soient plus nécessaires. Une liste minimale d’opposition peut être conservée pour respecter durablement votre choix et éviter de vous recontacter.
- Données et préférences locales de cookies : pendant les durées indiquées à la section 9 (cookie de panier : 60 jours ; cookie de langue : 12 mois ; préférences locales : jusqu’à leur suppression par l’utilisateur).

En cas de litige, d’enquête, de contrôle ou d’obligation légale, certaines données peuvent être conservées au-delà de la durée habituelle, uniquement pour la période nécessaire à cette situation. Les données conservées pour une obligation ou un litige ne sont pas utilisées pour une prospection commerciale.

## 9. COOKIES ET TECHNOLOGIES SIMILAIRES

Le site utilise des cookies et un stockage local limités à ce qui est nécessaire à son fonctionnement. Aucun cookie publicitaire, de mesure d’audience ou de suivi intersites n’est déposé, et aucun consentement n’est donc requis pour ces catégories.

Les technologies utilisées à la date de la présente politique sont :

- **Cookie av_cart** (Assavendo) – strictement nécessaire : identifiant aléatoire du panier et de la session ; cookie HTTP-only, SameSite=Lax, durée de 60 jours ;
- **Cookies d’authentification Supabase** (Assavendo / Supabase) – strictement nécessaires lorsque vous vous connectez à votre compte ou à l’administration : jeton de session, durée de la session ;
- **Cookie av_locale** (Assavendo) – mémorisation de la langue choisie (français ou anglais) ; durée de 12 mois ;
- **Stockage local du navigateur** (Assavendo) – préférences d’affichage : thème (av_theme), devise (av_currency) et pays de livraison (av_country) ; conservés sur votre appareil jusqu’à leur suppression ;
- **Stripe** – lors du paiement, la page de paiement hébergée Stripe Checkout peut déposer ses propres cookies de sécurité et de détection de fraude ; ces traitements relèvent de la politique de confidentialité et de la politique cookies de Stripe ;
- **Google Fonts** – le chargement des polices de caractères du site envoie une requête à Google (fonts.googleapis.com et fonts.gstatic.com), qui reçoit votre adresse IP et des données techniques de votre navigateur ; ce service ne dépose pas de cookie du fait de son utilisation sur le Site.

Aucun bandeau de consentement n’est affiché car le Site n’utilise que des technologies strictement nécessaires ou exemptées. Vous pouvez à tout moment supprimer ou bloquer les cookies et le stockage local au moyen des réglages de votre navigateur ; la désactivation des technologies strictement nécessaires peut empêcher le fonctionnement de fonctions telles que le panier ou la connexion.

Pour toute question sur les cookies : [[EMAIL]].

## 10. COMMUNICATIONS COMMERCIALES

Les messages indispensables à l’exécution d’une commande (confirmation, paiement, expédition, accès à un produit numérique, facture, sécurité du compte ou réponse à une demande) ne constituent pas, par leur seule nature, une inscription à une newsletter.

Les communications publicitaires par e-mail, SMS ou autre message électronique sont envoyées conformément aux règles applicables, notamment PECR au Royaume-Uni lorsque ces règles s’appliquent. En règle générale, le consentement préalable est nécessaire pour les particuliers ; une exception limitée pour les clients existants (« soft opt-in ») peut être utilisée uniquement lorsque toutes ses conditions sont réunies. Les règles relatives aux abonnés professionnels diffèrent, et les données personnelles des contacts professionnels restent protégées par les lois sur les données.

Vous pouvez vous désinscrire à tout moment au moyen du lien présent dans le message ou en nous écrivant à [[EMAIL]]. Le retrait de votre consentement n’affecte pas les messages strictement nécessaires à une commande ou à la sécurité du compte.

## 11. SÉCURITÉ ET GESTION DES INCIDENTS

Nous mettons en œuvre des mesures techniques et organisationnelles raisonnables et adaptées aux risques, par exemple : contrôle des accès, authentification, gestion des habilitations, chiffrement lorsque approprié, sauvegardes protégées, mises à jour, surveillance des événements de sécurité, sélection des prestataires et procédures internes de gestion des incidents.

Aucun système de transmission ou de stockage ne peut être garanti comme absolument sûr. Nous ne pouvons promettre une sécurité parfaite, mais nous nous engageons à prendre des mesures proportionnées, à limiter l’accès aux personnes qui en ont besoin et à examiner les incidents.

En cas de violation de données personnelles, nous évaluons le risque et prenons les mesures requises par la loi, y compris, lorsque les conditions légales sont remplies, la notification à l’autorité compétente et l’information des personnes concernées. Toutes les violations ne déclenchent pas automatiquement une notification individuelle ; la décision dépend des exigences légales et du risque pour les personnes.

Vous devez protéger vos identifiants, utiliser un mot de passe robuste, éviter de communiquer des données de paiement ou mots de passe par e-mail et nous signaler rapidement toute utilisation suspecte de votre compte.

## 12. VOS DROITS EN MATIÈRE DE DONNÉES PERSONNELLES

Sous réserve des conditions, exceptions et limites prévues par la loi applicable, vous pouvez disposer des droits suivants :

- Droit d’accès : obtenir la confirmation qu’un traitement existe et accéder à vos données ainsi qu’aux informations légalement communicables.
- Droit de rectification : faire corriger des données inexactes ou compléter des données incomplètes.
- Droit à l’effacement : demander la suppression de données lorsque les conditions légales sont réunies. Ce droit n’est pas absolu ; certaines données doivent parfois être conservées pour respecter une obligation légale ou établir, exercer ou défendre des droits.
- Droit à la limitation : demander la limitation temporaire de certains traitements dans les situations prévues par la loi.
- Droit à la portabilité : recevoir certaines données dans un format structuré, couramment utilisé et lisible par machine, et demander leur transmission à un autre responsable lorsque les conditions légales sont réunies.
- Droit d’opposition : vous opposer à un traitement fondé sur l’intérêt légitime pour des raisons tenant à votre situation particulière, lorsque la loi le prévoit.
- Droit de vous opposer à tout moment au traitement de vos données à des fins de marketing direct. Après opposition, vos données ne doivent plus être traitées à cette fin.
- Droit de retirer votre consentement à tout moment lorsque le traitement repose sur celui-ci. Le retrait n’affecte pas les traitements effectués légalement avant sa réception.
- Droits relatifs à certaines décisions automatisées ou au profilage, lorsque les conditions prévues par le droit applicable sont réunies.

Ces droits ne sont pas tous applicables à chaque traitement. Par exemple, la portabilité concerne uniquement certaines données et certains traitements fondés sur le consentement ou l’exécution d’un contrat et effectués par des moyens automatisés.

Pour exercer un droit, écrivez à [[EMAIL]] ou utilisez la fonction prévue dans votre compte lorsqu’elle est disponible. Indiquez votre nom, l’adresse e-mail utilisée pour votre relation avec Assavendo, votre demande et les précisions utiles. Nous pouvons demander des informations raisonnables pour vérifier votre identité ou l’autorité d’un représentant, sans recueillir plus d’informations que nécessaire.

Nous répondrons sans retard injustifié et dans les délais légaux. Au titre du UK GDPR, le délai est généralement d’un mois à compter de la réception d’une demande valide ; il peut être prolongé dans les situations complexes ou lorsque plusieurs demandes sont reçues, dans les conditions prévues par la loi, et vous en serez informé dans le délai applicable.

Les demandes sont gratuites en principe. Des frais ou un refus ne peuvent intervenir que dans les circonstances limitées prévues par la loi, notamment en cas de demande manifestement infondée ou excessive.

## 13. RÉCLAMATIONS RELATIVES AUX DONNÉES

Vous pouvez nous adresser une réclamation si vous estimez que vos données personnelles ont été traitées de manière non conforme ou que vos droits n’ont pas été respectés :


- **E-mail :** [[EMAIL]]
- **Adresse postale :** [[LEGAL_NAME]], [[ADDRESS]]
- **Objet conseillé :** « Réclamation – protection des données personnelles ».


Nous disposons d’une procédure interne de traitement des réclamations relatives à la protection des données. Nous accusons réception dans le délai légal applicable (au Royaume-Uni, au plus tard dans les 30 jours selon le cadre actuellement en vigueur), effectuons les vérifications nécessaires sans retard injustifié, vous tenons informé lorsque cela est approprié et vous communiquons le résultat de notre examen sans retard injustifié.

Vous pouvez également déposer une plainte auprès de l’autorité de contrôle compétente :

- Royaume-Uni : Information Commission, qui continue à utiliser le nom public « Information Commissioner’s Office (ICO) ». Site officiel : https://ico.org.uk/ ; portail de plainte : https://ico.org.uk/make-a-complaint/.
- EEE : l’autorité de protection des données de votre pays de résidence habituelle, de votre lieu de travail ou du lieu où vous estimez que l’atteinte a été commise, selon les règles applicables.
- Autre pays : l’autorité de protection des données compétente lorsque la législation locale vous accorde un droit de réclamation.

Nous vous encourageons à nous contacter en premier lieu afin que nous puissions examiner votre demande, sans que cela limite votre droit de saisir une autorité compétente.

## 14. DÉCISIONS AUTOMATISÉES ET PROFILAGE

Assavendo peut utiliser des outils automatisés de sécurité ou des indicateurs de risque pour signaler des transactions inhabituelles, prévenir les abus et protéger les comptes. Ces outils peuvent contribuer à une vérification ou à une suspension temporaire, mais les mesures doivent être proportionnées et réexaminables.

Les prestataires de paiement, notamment Stripe, peuvent effectuer leurs propres contrôles automatisés de risque, d’identité ou de fraude en qualité de responsables de traitement indépendants pour certaines opérations. Leurs décisions et leurs traitements sont également soumis à leurs propres informations de confidentialité.

Assavendo ne prend pas de décision produisant des effets juridiques ou des effets significatifs similaires à votre égard sur la seule base d’un traitement automatisé. Des contrôles automatisés de sécurité ou de risque (par exemple la détection de transactions inhabituelles ou la limitation des tentatives de connexion) peuvent conduire à une vérification manuelle ; vous pouvez en tout état de cause écrire à [[EMAIL]] pour obtenir des explications et contester une mesure.

## 15. LIENS ET SERVICES DE TIERS

Le site peut contenir des liens vers des sites, réseaux sociaux, moyens de paiement ou services exploités par des tiers. Lorsque vous quittez le site Assavendo, le traitement de vos données par ces tiers relève de leurs propres politiques et conditions. Nous vous invitons à les consulter avant de leur communiquer des données.

La présente politique ne couvre pas les traitements dont un tiers détermine seul les finalités et moyens, sauf lorsque ce tiers intervient également pour le compte d’Assavendo dans le cadre d’un traitement décrit ici.

## 16. DONNÉES RELATIVES AUX MINEURS

Les services de vente d’Assavendo ne sont pas conçus pour recueillir délibérément des données personnelles de mineurs sans l’intervention ou l’autorisation requise d’un parent ou représentant légal. Les personnes qui n’ont pas l’âge légal pour conclure seules le contrat dans leur pays doivent faire intervenir leur parent ou représentant légal pour une commande.

Si vous pensez qu’un mineur nous a transmis des données personnelles sans l’autorisation nécessaire, contactez-nous à [[EMAIL]] afin que nous examinions la situation et supprimions les données lorsque la loi l’exige.

## 17. MODIFICATIONS DE LA POLITIQUE

Nous pouvons mettre à jour cette politique pour refléter une évolution de nos services, de nos prestataires, de nos pratiques, de la loi ou de la réglementation. La date de dernière mise à jour figure en tête du document.

En cas de changement important, nous prendrons les mesures raisonnables pour vous en informer, notamment par une notification sur le site, dans votre compte ou par e-mail lorsque cela est approprié ou exigé. Une modification de la politique ne rend pas rétroactivement licite un traitement qui ne l’était pas et ne remplace pas un consentement lorsque la loi en exige un.

## 18. CONTACT

Pour toute question concernant cette politique, la collecte ou l’utilisation de vos données, ou pour exercer vos droits :

- **Responsable du traitement :** [[LEGAL_NAME]]
- **Adresse :** [[ADDRESS]]
- **E-mail (confidentialité, données personnelles et service client) :** [[EMAIL]]
- **Site internet :** [[SITE]]


## 19. TEXTES ET CADRE JURIDIQUE

Cette politique est conçue notamment au regard des textes suivants, dans leur version applicable à la date de mise à jour :

- UK General Data Protection Regulation (UK GDPR) ;
- Data Protection Act 2018, tel que modifié notamment par le Data (Use and Access) Act 2025 ;
- Privacy and Electronic Communications Regulations 2003 (PECR), telles que modifiées, notamment pour les communications électroniques et les technologies de stockage et d’accès ;
- Règlement général sur la protection des données (UE) 2016/679 (RGPD de l’EEE), lorsque son champ d’application territorial concerne le traitement ;
- législations locales de protection des données et de la vie privée lorsqu’elles s’appliquent aux personnes concernées ou aux activités d’Assavendo.

Les références légales ci-dessus ne signifient pas que toutes les dispositions de chaque texte s’appliquent à chaque client ou à chaque traitement. Leur application dépend notamment du lieu, de la nature du traitement et du statut des personnes concernées.
`,
  },
  shipping: {
    title: "Politique de livraison",
    eyebrow: 'Informations légales',
    summary: "Territoires desservis, frais et délais, suivi, colis endommagés ou manquants, produits numériques, prestations web et formalités douanières.",
    body: `## 1. OBJET ET CHAMP D'APPLICATION

La présente Politique de livraison explique comment Assavendo met à disposition ou expédie les produits et services commandés sur sa boutique en ligne.

Elle concerne :

- les produits physiques vendus à l'unité, au détail, en lots ou en gros ;
- les produits numériques, fichiers, modèles, licences et contenus téléchargeables ou accessibles en ligne ;
- les prestations web, de conception, de développement, de configuration, de maintenance et autres services numériques commandés auprès d'Assavendo.

Les règles particulières affichées sur une fiche produit, dans le panier, au checkout, dans un devis accepté ou dans la confirmation de commande complètent la présente politique. En cas de contradiction apparente, les dispositions impératives de la loi applicable prévalent. Pour les éléments commerciaux propres à une commande (quantités, adresse, mode de livraison, prix, calendrier et livrables), le récapitulatif final ou le devis accepté prévaut dans la mesure où il ne déroge pas à une protection légale impérative.

La présente politique doit être lue avec les CGV, la page Retours & remboursements et la Politique de confidentialité d'Assavendo.

## 2. TERRITOIRES DESSERVIS

Assavendo expédie les produits physiques uniquement vers les pays, régions ou codes postaux pour lesquels une option de livraison active est proposée au moment de la commande.

La disponibilité dépend notamment du type de produit, du fournisseur partenaire, de l'entrepôt d'expédition, des restrictions du transporteur, des règles d'importation ou d'exportation et des contraintes propres au pays de destination. Certains produits peuvent ne pas être expédiables vers toutes les destinations, même lorsqu'une autre catégorie de produits l'est.

La liste des destinations effectivement desservies est celle que le Site accepte au checkout au moment de la commande. Une destination absente du checkout n'est pas disponible. Assavendo peut suspendre ou restreindre une destination lorsque la loi, une sanction, une restriction douanière, une indisponibilité logistique ou une impossibilité opérationnelle l'exige.

Pour une commande professionnelle ou volumineuse, la livraison peut être soumise à une validation préalable ou à un devis séparé. La destination, le mode de transport et les éventuelles conditions Incoterms doivent alors être précisés dans le devis accepté.

## 3. FRAIS ET MODES DE LIVRAISON

### 3.1. Affichage des frais

Les frais de livraison applicables sont calculés ou indiqués avant la validation définitive du paiement, à partir des informations disponibles : destination, poids, dimensions, quantité, catégorie de produit, fournisseur, entrepôt, niveau de service et éventuelles options supplémentaires.

Le montant présenté dans le récapitulatif final constitue le montant facturé par Assavendo pour le mode de livraison sélectionné. Les frais externes susceptibles d'être réclamés par une autorité douanière, un transporteur ou un prestataire de dédouanement sont traités séparément conformément à l'article 11 ci-dessous et aux informations affichées avant paiement.

Aucun service supplémentaire payant (livraison express, livraison sur rendez-vous, assurance optionnelle, installation, emballage particulier ou autre option) ne sera ajouté sans choix ou accord du client lorsque la loi l'exige.

### 3.2. Options proposées

Selon le pays, le produit et la disponibilité, les options peuvent comprendre une livraison standard, suivie, express, économique, en point relais, sur rendez-vous ou toute autre modalité présentée au checkout.

Les options réellement disponibles sont celles proposées sur la page de commande. Les noms des transporteurs peuvent être affichés lorsqu'ils sont connus et confirmés. Si un fournisseur partenaire choisit le transporteur après la commande, Assavendo peut indiquer une catégorie de service plutôt qu'un nom de transporteur avant l'expédition.

### 3.3. Commandes contenant plusieurs produits

Une commande peut être expédiée en plusieurs colis ou depuis plusieurs fournisseurs, entrepôts ou pays. Cela peut arriver lorsque les produits sont stockés à différents endroits, relèvent de catégories distinctes ou nécessitent des préparations particulières.

Lorsque cela est raisonnablement possible, Assavendo indique les livraisons fractionnées et les frais correspondants avant le paiement. Une livraison fractionnée ne doit pas entraîner un supplément non annoncé ou non accepté. Le client peut recevoir plusieurs numéros de suivi et plusieurs notifications pour une même commande.

Sauf accord distinct, une livraison fractionnée ne signifie pas que chaque colis constitue une commande juridiquement indépendante. Les droits de rétractation d'une commande comprenant plusieurs biens livrés séparément sont calculés selon les règles applicables, notamment à partir de la réception du dernier bien lorsque la loi le prévoit.

## 4. PRÉPARATION, EXPÉDITION ET DÉLAIS

### 4.1. Confirmation du paiement

La préparation d'un produit physique commence normalement après confirmation du paiement et acceptation de la commande, sous réserve d'un contrôle raisonnable de disponibilité, de sécurité ou de conformité. Pour un client professionnel bénéficiant d'un paiement différé ou d'un acompte, les modalités du devis accepté s'appliquent.

La confirmation de commande, l'autorisation bancaire ou la confirmation du paiement ne signifient pas nécessairement que le colis a déjà été préparé ou remis au transporteur.

### 4.2. Délai de préparation et délai de transport

Le délai total annoncé peut comprendre un délai de préparation ou de traitement, puis un délai d'acheminement. Les estimations peuvent varier selon le produit, le fournisseur, les stocks, les périodes de forte activité, les jours fériés, les contrôles douaniers, les conditions météorologiques et la destination.

Lorsqu'un délai est expressément présenté comme une estimation, il ne constitue pas une date garantie. Lorsqu'une date ou un délai ferme est expressément accepté dans le devis ou la confirmation de commande, il fait partie des engagements contractuels, sous réserve des événements légalement excusables.

Les dates ou délais estimés sont fournis à titre indicatif et ne peuvent pas supprimer les droits légaux en cas de retard ou de non-livraison. Pour les consommateurs au Royaume-Uni et dans les territoires de l'Union européenne où les règles correspondantes s'appliquent, les biens doivent en principe être livrés sans retard injustifié et au plus tard dans les 30 jours suivant la conclusion du contrat, sauf délai différent expressément convenu ou autre règle impérative applicable.

### 4.3. Retards prévisibles

Si Assavendo ou son fournisseur est informé d'un retard important ou d'un risque de non-livraison, Assavendo s'efforce d'en informer le client dans un délai raisonnable et de lui communiquer les informations disponibles.

Lorsque le délai convenu ou le délai légal est dépassé, le client consommateur conserve les recours prévus par la loi. Selon le cas, il peut demander une livraison dans un délai supplémentaire approprié ou mettre fin au contrat et obtenir le remboursement des sommes dues. Une prolongation ne peut pas être imposée unilatéralement lorsque le client dispose légalement du droit de mettre fin au contrat.

### 4.4. Rupture de stock ou impossibilité d'expédition

Si un produit devient indisponible après la commande, ou si un fournisseur ne peut plus l'expédier, Assavendo informe le client et propose, selon la situation, un nouveau délai, une solution alternative avec l'accord exprès du client, ou l'annulation de la ligne concernée avec remboursement des sommes correspondantes.

Aucun produit substantiellement différent ne sera expédié à la place du produit commandé sans accord exprès du client.

## 5. ADRESSE ET INSTRUCTIONS DE LIVRAISON

Le client doit vérifier l'exactitude et l'exhaustivité de l'adresse avant de confirmer la commande : nom du destinataire, société le cas échéant, numéro et nom de rue, appartement ou bâtiment, ville, région, code postal, pays et numéro de téléphone lorsque celui-ci est requis par le transporteur ou les autorités douanières.

Le client doit également fournir toute instruction utile et licite permettant l'accès au lieu de livraison. Les instructions d'accès, de dépôt en lieu sûr ou de remise à une personne déterminée doivent être compatibles avec les options réellement proposées par le transporteur.

Une demande de modification d'adresse après validation ou après expédition n'est pas garantie. Elle dépend de la possibilité technique du fournisseur et du transporteur. Si des frais supplémentaires sont nécessaires, ils sont communiqués au client avant d'être mis à sa charge, dans la mesure permise par la loi.

Si le client fournit une adresse inexacte ou incomplète, refuse de fournir une information légalement nécessaire ou rend la livraison impossible, Assavendo cherchera, lorsque cela est raisonnablement possible, à obtenir une correction ou une solution. Les coûts supplémentaires directement imputables au client ne peuvent lui être facturés que s'ils sont justifiés, annoncés et légalement récupérables. Cette clause ne s'applique pas lorsque l'échec de livraison résulte d'une erreur d'Assavendo, du fournisseur ou du transporteur dont Assavendo répond envers le client.

## 6. SUIVI, REMISE ET PREUVE DE LIVRAISON

Lorsqu'un service de suivi est disponible, le numéro ou le lien de suivi est communiqué par e-mail, dans le compte client ou par tout autre moyen raisonnable. Les événements de suivi proviennent généralement du transporteur ou du fournisseur logistique et peuvent être actualisés avec un décalage.

Un statut de suivi tel que « expédié », « en cours d'acheminement », « arrivé dans le pays de destination » ou « en cours de dédouanement » ne signifie pas à lui seul que le colis a été remis au client.

Un statut « livré » ou une preuve de livraison peut servir à l'examen d'une réclamation, mais ne prive pas le client de la possibilité de contester une remise qui n'a pas réellement eu lieu ou qui n'a pas été faite à une personne autorisée. Si le colis est indiqué comme livré mais que le client ne l'a pas reçu, il doit contacter Assavendo dès que possible afin qu'une vérification soit ouverte.

Lorsqu'une signature, un code de remise, une pièce d'identité ou une vérification équivalente est exigée par la modalité choisie, le destinataire doit se conformer aux instructions communiquées, sous réserve de la loi applicable.

## 7. LIVRAISONS FRACTIONNÉES, POINTS RELAIS ET ABSENCE

### 7.1. Colis fractionnés

Les produits d'une commande peuvent arriver à des dates différentes. Le client doit consulter les notifications et suivre chaque numéro de colis. Si un colis manque après la livraison des autres, il doit le signaler à Assavendo afin que le statut soit vérifié.

### 7.2. Point relais ou point de collecte

Lorsque la livraison en point relais est proposée, le client reçoit les informations disponibles sur le lieu de retrait, les horaires, le délai de garde et les documents éventuellement nécessaires. Le client doit retirer le colis dans le délai indiqué par le transporteur.

Si le colis est retourné à l'expéditeur parce qu'il n'a pas été retiré, Assavendo examine la situation. Les frais de nouvelle expédition peuvent être demandés au client seulement s'ils résultent de son manquement, sont raisonnables, ont été annoncés et peuvent légalement lui être imputés. Les droits légaux en cas de non-livraison demeurent réservés.

### 7.3. Absence du destinataire

Si le destinataire est absent, le transporteur peut effectuer une nouvelle tentative, déposer le colis dans un point de collecte ou demander de nouvelles instructions, selon les options disponibles. Le client doit suivre les instructions de suivi.

Un dépôt en lieu sûr ou auprès d'un voisin ne vaut livraison au client que si ce mode de remise est autorisé par le destinataire ou conforme aux instructions valablement données, et sous réserve de la loi applicable.

## 8. COLIS ENDOMMAGÉ, INCOMPLET OU NON REÇU

### 8.1. Colis visiblement endommagé

À la réception, le client est invité à vérifier l'état extérieur du colis et, si possible, à signaler tout dommage apparent au transporteur ou sur son terminal de livraison. Il est utile de conserver l'emballage, les étiquettes et de prendre des photographies.

Le client doit ensuite contacter Assavendo à [[EMAIL]] ou depuis son espace de commande, en indiquant le numéro de commande, le colis concerné et la nature du dommage.

L'absence de réserve auprès du transporteur ou l'absence de photographie immédiate ne supprime pas les droits légaux du consommateur. Assavendo peut demander les éléments raisonnablement nécessaires pour comprendre la situation, sans retarder ou entraver l'exercice d'un droit légal.

### 8.2. Colis déclaré livré mais non reçu

Si le suivi indique « livré » mais que le colis n'a pas été reçu, le client doit vérifier les informations de remise disponibles, les éventuelles consignes qu'il a données et les personnes qu'il a autorisées à réceptionner le colis, puis contacter Assavendo.

Assavendo peut ouvrir une enquête auprès du transporteur ou du fournisseur et peut demander une déclaration de non-réception ou des précisions raisonnables. Cette vérification interne ne doit pas transférer au client le risque légal d'une perte qui demeure à la charge d'Assavendo.

Pour les ventes aux consommateurs, sauf exception légale, le risque de perte ou d'endommagement demeure à la charge du vendeur jusqu'à la prise de possession physique par le consommateur ou une personne qu'il a désignée, autre que le transporteur. Une exception peut s'appliquer lorsqu'un consommateur mandate lui-même un transporteur indépendant qu'Assavendo ne lui a pas proposé comme option.

### 8.3. Produit manquant, mauvais article ou quantité erronée

Si le colis contient moins d'articles que prévu, un article différent ou une quantité incorrecte, le client doit contacter Assavendo. Après vérification, Assavendo organise, selon le cas et les droits du client, l'expédition de l'article manquant, la reprise ou le remplacement de l'article incorrect, ou le remboursement approprié.

### 8.4. Perte ou détérioration pendant le transport

Lorsqu'un produit est perdu ou endommagé avant que le risque soit légalement transféré au client, Assavendo prend en charge la résolution du problème et ne renvoie pas le client exclusivement vers le transporteur ou le fournisseur. Selon la situation et les droits applicables, Assavendo propose un nouvel envoi, une réparation, un remplacement, une réduction de prix ou un remboursement. Un remplacement ou un remboursement n'est pas conditionné à l'issue d'une procédure interne contre le transporteur lorsque la loi impose à Assavendo d'agir envers le consommateur.

## 9. TRANSFERT DES RISQUES

### 9.1. Clients consommateurs

Pour les ventes aux consommateurs soumises au Consumer Rights Act 2015, au droit de l'Union européenne applicable ou à une législation nationale équivalente, le risque de perte ou d'endommagement d'un produit physique reste en principe à la charge du vendeur jusqu'à ce que le consommateur ou une personne qu'il a désignée prenne physiquement possession du produit.

Le fait que le produit soit remis à un fournisseur, à un entrepôt ou au transporteur choisi par Assavendo ne transfère pas le risque au consommateur. L'exception légale relative au transporteur indépendant choisi et mandaté directement par le consommateur demeure applicable lorsqu'elle est effectivement réunie.

### 9.2. Clients professionnels

Pour les commandes B2B, le transfert des risques est régi par les CGV, le devis accepté et, le cas échéant, l'Incoterm expressément indiqué. À défaut de clause particulière, le principe prévu à la clause 9.6 des CGV s'applique. Le client professionnel doit vérifier le mode de transport, l'assurance éventuelle et les obligations d'importation précisées dans son devis.

## 10. PRODUITS NUMÉRIQUES ET LIVRAISON ÉLECTRONIQUE

Les produits numériques ne sont pas expédiés par voie postale. Après confirmation du paiement, ils sont mis à disposition selon le mode indiqué dans la fiche produit ou la confirmation de commande : lien de téléchargement, espace client, e-mail, code d'accès, licence, activation ou accès à une plateforme.

La mise à disposition immédiate d'un contenu numérique destiné à un consommateur avant l'expiration du délai légal de rétractation n'intervient que si le consommateur a donné le consentement exprès requis pour commencer immédiatement la fourniture et reconnu expressément la perte de son droit de rétractation lorsque la loi le prévoit. Ces choix doivent être recueillis distinctement et leur preuve conservée. Le paiement seul ou l'ouverture d'un compte ne remplace pas ces consentements.

Si aucun consentement valable n'est recueilli alors que la loi exige de l'obtenir, Assavendo attend l'expiration du délai applicable avant de commencer la fourniture, sauf autre situation légalement autorisée.

Le client doit vérifier ses courriers indésirables, l'adresse e-mail associée à la commande, son espace client et les éventuelles consignes d'activation. Si le lien ne fonctionne pas, si le fichier est corrompu ou si l'accès n'est pas disponible, il doit contacter [[EMAIL]]. Assavendo vérifie alors la livraison et, selon le cas, rétablit le lien, fournit un fichier de remplacement ou applique les recours prévus par la loi et les CGV.

Les délais d'accès, la durée de disponibilité du lien, le nombre de téléchargements et les conditions de licence sont précisés sur la fiche produit ou dans la licence applicable. Une durée d'accès limitée ne doit pas être présentée comme permanente.

La perte éventuelle du droit de rétractation pour changement d'avis ne supprime pas les droits du client en cas de contenu numérique défectueux ou non conforme.

## 11. PRESTATIONS WEB ET SERVICES NUMÉRIQUES

Les prestations web ne font pas l'objet d'une expédition physique. Leur calendrier, leur périmètre, leurs livrables, les prérequis, les étapes de validation et les éventuelles dates de remise sont précisés dans la fiche de service ou le devis accepté.

En règle générale, le démarrage opérationnel intervient après confirmation du paiement ou de l'acompte prévu, acceptation du devis et réception du brief, des contenus, des accès et des instructions nécessaires. Si le client souhaite que les travaux commencent pendant son délai légal de rétractation, Assavendo recueille au préalable la demande expresse et les reconnaissances exigées par la loi. La simple transmission d'un brief ne vaut pas, à elle seule, renonciation au droit de rétractation.

Si le client consommateur se rétracte après avoir demandé le commencement anticipé, un montant proportionnel à la partie du service effectivement fournie peut être dû uniquement dans les conditions prévues par la législation applicable et si les informations et consentements requis ont été valablement recueillis. Lorsque le service a été entièrement exécuté et que les conditions légales de reconnaissance de la perte du droit sont réunies, le droit de rétractation peut prendre fin.

Le client doit fournir les éléments nécessaires dans les délais convenus. Tout retard imputable au client peut décaler le planning, sans supprimer les obligations légales d'Assavendo ni les délais expressément garantis.

## 12. DROITS DE DOUANE, TAXES ET FORMALITÉS D'IMPORTATION

Une commande expédiée vers un pays autre que le pays d'expédition peut être soumise à des droits de douane, taxes à l'importation, TVA ou taxe locale à l'importation, frais de dossier, frais de dédouanement ou autres prélèvements.

Avant paiement, Assavendo indique les frais et taxes dont le montant peut être déterminé de manière fiable. Lorsque le montant dépend de l'évaluation des autorités du pays de destination, de la classification tarifaire, de l'origine du produit ou d'autres éléments non connus, le Site indique clairement que des sommes supplémentaires peuvent être dues à l'arrivée, dans la mesure où la loi l'exige.

Le récapitulatif de commande doit préciser, lorsque cela est applicable et connu, si la vente est effectuée avec droits acquittés (par exemple DDP) ou si le destinataire peut devoir payer les droits et taxes à l'importation (par exemple une organisation de livraison où ces montants restent à la charge du destinataire). Aucun Incoterm ne doit être considéré comme convenu s'il n'est pas expressément indiqué dans le devis ou les documents de commande pertinents.

Lorsque le client est légalement responsable des droits et taxes à l'importation, il lui appartient de les régler aux autorités ou au prestataire habilité. Il peut également devoir fournir des informations ou documents raisonnablement nécessaires au dédouanement. Assavendo ne peut toutefois pas transférer au client une taxe, un frais ou une obligation qui incombe légalement à Assavendo ou qu'Assavendo a expressément accepté de prendre en charge.

Si le client refuse de payer les droits ou taxes qui lui incombent légalement, le colis peut être retenu, retourné ou abandonné selon les règles du pays et du transporteur. Les conséquences financières sont examinées au cas par cas, conformément à la loi applicable. Un refus de payer des frais qui n'ont pas été correctement annoncés ou qui ne sont pas légalement dus ne peut pas être automatiquement assimilé à une faute du client.

Les règles d'importation, les seuils d'exonération, les taux de taxe et les formalités varient selon le pays et peuvent évoluer. Il appartient au client professionnel de vérifier les exigences applicables à son activité d'importateur, sous réserve des obligations d'information qui incombent à Assavendo.

## 13. COMMANDES EN GROS ET LIVRAISONS PROFESSIONNELLES

Les commandes en gros peuvent nécessiter une préparation, un emballage, une palette, un transporteur, une assurance ou une livraison sur rendez-vous spécifique. Les quantités minimales, les frais, le délai estimé, les éventuelles livraisons partielles et les conditions de déchargement sont indiqués dans le panier ou le devis.

Pour une commande B2B, le devis peut notamment définir :

- le lieu et les conditions exactes de livraison ;
- la personne ou l'entité chargée de réserver le transport ;
- les obligations d'emballage, de déchargement et d'inspection ;
- l'Incoterm applicable et sa version, le cas échéant ;
- le transfert des risques et la répartition des frais ;
- les documents d'expédition et d'importation nécessaires.

Un client qui achète en quantité importante pour un usage personnel reste susceptible d'être un consommateur selon la finalité réelle de l'achat et la loi applicable. Les droits impératifs du consommateur ne peuvent être écartés par la seule sélection d'un tarif de gros.

## 14. DONNÉES PERSONNELLES LIÉES À LA LIVRAISON

Pour préparer, expédier, suivre et remettre les commandes physiques, Assavendo peut transmettre au fournisseur, à l'entrepôt, au transporteur ou au prestataire de dédouanement les informations nécessaires, notamment le nom, l'adresse, le numéro de téléphone lorsqu'il est nécessaire, la référence de commande, les caractéristiques du colis et les instructions de livraison utiles.

En cas de réclamation, de retour, de perte ou de dommage, des données supplémentaires peuvent être traitées ou communiquées dans la mesure nécessaire, par exemple le numéro de suivi, les événements de livraison, la preuve de remise, les photographies du colis, les échanges avec le transporteur et les informations de retour.

Ces traitements sont décrits plus en détail dans la Politique de confidentialité d'Assavendo. Les données sont communiquées uniquement aux destinataires nécessaires à l'exécution, au suivi ou à la résolution de la commande, sous réserve des obligations légales applicables.

## 15. CONTACT ET RÉCLAMATIONS

Pour toute question relative à une expédition, un retard, un colis endommagé, un colis manquant, un suivi ou une livraison numérique, le client peut utiliser le suivi de commande depuis son compte ou contacter :


- **E-mail (service client, retours et remboursements) :** [[EMAIL]]
- **Adresse postale :** [[LEGAL_NAME]], [[ADDRESS]]
- **Site internet :** [[SITE]]


Le client est invité à indiquer la référence de commande, le nom utilisé lors de l'achat, le produit concerné et une description du problème. Assavendo peut demander les informations proportionnées nécessaires à l'identification de la commande et à la résolution de la demande.

Toute réclamation est examinée sans retard injustifié. Les délais d'enquête du transporteur ou du fournisseur ne réduisent pas les droits légaux du client et ne doivent pas constituer un obstacle à leur exercice.

## 16. LIENS AVEC LES AUTRES DOCUMENTS

La présente politique complète les documents suivants :

- Conditions générales de vente : [Conditions générales de vente]([[LINK:terms]]) ;
- Retours & remboursements : [Retours et remboursements]([[LINK:returns]]) ;
- Politique de confidentialité : [Politique de confidentialité]([[LINK:privacy]]) ;
- Cookies et technologies similaires : section 9 de la [Politique de confidentialité]([[LINK:privacy]]).

En cas de différence entre un résumé de livraison présenté sur une fiche produit et le récapitulatif final de commande, le client doit pouvoir identifier avant paiement le mode de livraison retenu, le prix, les délais estimés et les éventuels frais supplémentaires connus. Les protections légales impératives prévalent toujours.

## 17. CADRE JURIDIQUE

La présente politique est établie notamment au regard du Consumer Rights Act 2015, du Consumer Contracts (Information, Cancellation and Additional Charges) Regulations 2013, de la Directive 2011/83/UE relative aux droits des consommateurs et des textes nationaux qui la mettent en œuvre, ainsi que des législations locales applicables dans les pays desservis.

Ces références sont mentionnées à titre de cadre général. Le texte applicable dépend notamment du pays de résidence habituelle du consommateur, du territoire ciblé par Assavendo, du lieu d'exécution, du statut B2C ou B2B et des règles de droit international privé. Rien dans la présente politique ne limite les droits impératifs dont le client bénéficie légalement.
`,
  },
  returns: {
    title: "Politique de retours et remboursements",
    eyebrow: 'Informations légales',
    summary: "Droit de rétractation de 14 jours, produits défectueux ou non conformes, produits numériques, prestations web et remboursements.",
    body: `## 1. OBJET ET CHAMP D'APPLICATION

La présente politique s'applique aux commandes passées sur Assavendo et distingue :

- les produits physiques vendus au détail ou en gros ;
- les produits numériques fournis sans support matériel ;
- les prestations web et autres services numériques ;
- les clients consommateurs (B2C) et les clients professionnels (B2B).

Elle complète les Conditions générales de vente (CGV) et la Politique de livraison. Elle distingue le droit légal de rétractation pour simple changement d'avis, les recours pour produit ou service défectueux ou non conforme, et les retours commerciaux éventuellement accordés à titre de geste commercial.

Les règles peuvent varier selon le pays de résidence du consommateur. Les références britanniques de cette politique concernent les ventes auxquelles le droit du Royaume-Uni s'applique. Pour les consommateurs résidant dans l'Union européenne ou dans un autre territoire, les dispositions nationales impératives applicables sont également respectées.

## 2. COMMENT FAIRE UNE DEMANDE

Toute demande de rétractation, retour, remboursement, remplacement ou réparation peut être adressée :


- **Depuis votre compte client :** rubrique « Commandes » ;
- **Depuis le suivi de commande :** [Suivi de commande]([[LINK:track]]) ;
- **E-mail (retours et service client) :** [[EMAIL]]
- **Adresse postale :** [[LEGAL_NAME]], [[ADDRESS]]


Le client est invité à communiquer :

- son nom et l'adresse e-mail utilisés lors de la commande ;
- le numéro de commande ;
- le produit ou service concerné ;
- le type de demande (rétractation, produit défectueux, erreur, colis non reçu, etc.) ;
- une brève description du problème et, si utile, des photographies ou documents.

Assavendo peut demander les informations raisonnablement nécessaires pour identifier la commande, vérifier le problème et organiser la solution. Cette formalité ne doit pas empêcher l'exercice d'un droit légal. Pour exercer le droit légal de rétractation, une déclaration claire envoyée dans le délai applicable suffit ; le client n'est pas obligé d'utiliser un formulaire propriétaire ou d'expliquer son motif.

Avant tout renvoi physique, le client doit obtenir les instructions de retour et l'adresse correspondant à son dossier, afin d'éviter l'envoi à un fournisseur ou à un entrepôt non autorisé. Cette consigne opérationnelle ne suspend ni ne prolonge le délai légal de notification de la rétractation. Le client doit notifier sa décision à temps même si les instructions de retour ne lui ont pas encore été communiquées.

## 3. DROIT DE RÉTRACTATION – PRODUITS PHYSIQUES

### 3.1. Consommateurs au Royaume-Uni et dans les pays de l'UE où le droit de rétractation s'applique

Pour la plupart des contrats à distance conclus avec un consommateur, le client dispose d'un délai légal de 14 jours pour changer d'avis sans avoir à donner de motif, sous réserve des exceptions prévues par la loi.

Pour un produit physique, le délai de 14 jours commence en principe le lendemain du jour où le consommateur, ou une personne qu'il a désignée autre que le transporteur, prend physiquement possession du produit.

Lorsque plusieurs produits d'une même commande sont livrés séparément, le délai commence en principe le lendemain de la réception du dernier produit. Des règles particulières peuvent s'appliquer aux livraisons par lots ou aux livraisons régulières.

Le consommateur doit informer Assavendo de sa décision de se rétracter avant l'expiration du délai. Il dispose ensuite de 14 jours supplémentaires à compter de cette notification pour renvoyer le produit ou le remettre à la personne désignée, sauf si Assavendo propose de le récupérer ou si une règle spéciale s'applique.

Le consommateur peut examiner le produit dans la mesure nécessaire pour en vérifier la nature, les caractéristiques et le fonctionnement, comme il pourrait raisonnablement le faire dans un magasin. Il peut être tenu responsable de la dépréciation résultant de manipulations allant au-delà de ce qui est nécessaire à cet examen, dans les conditions prévues par la loi.

### 3.2. État et emballage du produit retourné

Le produit doit être retourné avec ses accessoires, éléments, notices et cadeaux promotionnels liés à l'achat, dans la mesure où ils ont été livrés et où leur restitution est raisonnablement possible. Le client doit l'emballer de manière à éviter qu'il soit endommagé pendant le transport.

L'emballage d'origine est recommandé lorsqu'il est disponible, mais son absence ne constitue pas automatiquement un motif de refus d'une rétractation légale. Assavendo peut tenir compte d'une perte de valeur causée par une manipulation excessive, dans les limites prévues par la loi. Aucun frais forfaitaire ou pénalité ne sera appliqué de manière automatique pour le seul exercice du droit de rétractation.

### 3.3. Frais de retour en cas de changement d'avis

Les frais directs de retour sont à la charge du consommateur uniquement si Assavendo l'a clairement informé de cette obligation avant la conclusion du contrat et dans les limites autorisées par la loi. Si Assavendo a indiqué prendre ces frais à sa charge, ou si l'information requise n'a pas été fournie, les règles légales applicables déterminent qui doit payer.

Si le produit est trop volumineux ou ne peut pas être renvoyé normalement par voie postale, les modalités de collecte et les frais éventuels doivent être communiqués avant la conclusion du contrat lorsque la loi l'exige. Pour les contrats hors établissement concernés, certaines collectes peuvent légalement incomber au vendeur.

### 3.4. Exceptions au droit de rétractation

Le droit de rétractation ne s'applique pas à certains contrats ou produits dans les cas prévus par la loi. Selon la nature de l'offre, les exceptions peuvent notamment concerner :

- les biens fabriqués selon les spécifications du consommateur ou clairement personnalisés ;
- les biens susceptibles de se détériorer ou de se périmer rapidement ;
- certains biens scellés qui ne peuvent être retournés pour des raisons de santé ou d'hygiène lorsque leur sceau a été retiré après livraison ;
- certains enregistrements audio ou vidéo ou logiciels informatiques fournis sous emballage scellé lorsque le sceau a été retiré ;
- certains journaux, périodiques ou magazines, sauf contrats d'abonnement ;
- les autres catégories expressément exclues par la législation applicable.

Ces exceptions doivent être interprétées strictement. Elles ne peuvent pas être invoquées pour refuser une demande relative à un produit défectueux, non conforme, incomplet ou livré par erreur. Une exception ne s'applique que si ses conditions légales précises sont réunies.

## 4. PRODUITS DÉFECTUEUX, ENDOMMAGÉS OU NON CONFORMES

Les droits relatifs à un produit défectueux ou non conforme sont distincts du droit de rétractation pour simple changement d'avis. Ils ne sont pas supprimés par l'expiration du délai de 14 jours, par l'ouverture de l'emballage ou par le téléchargement d'un autre produit.

### 4.1. Royaume-Uni – droits prévus par le Consumer Rights Act 2015

Lorsque le Consumer Rights Act 2015 s'applique, les produits doivent être de qualité satisfaisante, adaptés à l'usage particulier porté à la connaissance du vendeur et accepté par celui-ci, et conformes à leur description, au modèle ou à l'échantillon pertinent.

Pour un produit non conforme, le consommateur peut généralement exercer le droit de rejet à court terme pendant 30 jours. Le point de départ exact est déterminé par la loi et dépend notamment du transfert de propriété, de la livraison et, lorsque le contrat l'exige, de l'installation ou de la notification permettant d'utiliser le produit. Pour les biens rapidement périssables, un délai plus court peut s'appliquer. Lorsque le consommateur demande ou accepte une réparation ou un remplacement dans les circonstances prévues par la loi, le calcul de cette période peut être suspendu et prolongé conformément au Consumer Rights Act 2015.

Après expiration du droit de rejet à court terme, le consommateur peut en principe demander la réparation ou le remplacement, dans un délai raisonnable et sans inconvénient important. Si la réparation ou le remplacement est impossible, disproportionné, n'est pas réalisé dans un délai raisonnable, ou échoue, le consommateur peut bénéficier d'une réduction de prix ou du droit de rejet final dans les conditions légales.

Le délai de 30 jours est donc un droit de rejet à court terme ; il ne signifie pas que toute réclamation déposée après 30 jours est automatiquement exclue, ni que le consommateur doit se limiter à une réparation ou un remplacement pendant ces 30 jours. Les recours après cette période demeurent disponibles selon la loi.

### 4.2. Union européenne – garantie légale de conformité

Pour les consommateurs relevant du droit de l'Union européenne, les règles nationales de transposition de la Directive (UE) 2019/771 prévoient en principe une garantie légale de conformité d'au moins deux ans à compter de la livraison des biens. Certains États membres peuvent accorder une protection plus longue ou des règles supplémentaires.

En cas de défaut de conformité, le consommateur bénéficie généralement du droit de demander la mise en conformité sans frais, par réparation ou remplacement, dans un délai raisonnable et sans inconvénient majeur, sous réserve des conditions prévues par le droit national. Lorsque la réparation ou le remplacement est impossible, refusé, disproportionné ou n'est pas réalisé correctement dans les conditions légales, une réduction du prix ou la résolution du contrat avec remboursement peut être disponible.

Les conditions, présomptions de preuve, délais de notification, règles relatives aux biens d'occasion et modalités de résolution du contrat peuvent varier selon le pays. Assavendo applique les protections impératives prévues par la législation nationale du consommateur lorsqu'elles s'appliquent.

### 4.3. Autres pays

Pour les clients situés hors du Royaume-Uni et de l'Union européenne, les garanties, délais et recours sont déterminés par la législation impérative applicable dans le pays concerné et par les CGV, sous réserve de toute protection légale plus favorable qui s'impose à Assavendo.

### 4.4. Frais liés à un produit défectueux ou expédié par erreur

Lorsque le produit est défectueux, non conforme, endommagé avant le transfert légal des risques, incomplet ou différent de celui commandé, les frais nécessaires au retour, à l'inspection, à la réparation ou au remplacement sont pris en charge par Assavendo dans les conditions prévues par la loi. Assavendo communique une étiquette prépayée, organise une collecte ou rembourse les frais raisonnables autorisés lorsqu'une autre méthode est convenue.

Le client ne doit pas supporter les frais de retour d'un produit défectueux dans les cas où la loi impose au vendeur de les prendre en charge. Un défaut ne peut pas être refusé au seul motif que le client n'a pas signalé le dommage au transporteur lors de la livraison ou n'a pas fourni de photographie immédiatement.

## 5. PRODUITS NUMÉRIQUES

### 5.1. Rétractation pour changement d'avis

Pour un contenu numérique fourni sans support matériel, le consommateur dispose en principe d'un délai de 14 jours à compter de la conclusion du contrat, sous réserve des exceptions légales.

Assavendo peut donner accès immédiatement au contenu numérique avant la fin de ce délai uniquement après avoir recueilli, lorsque la loi l'exige :

- le consentement exprès du consommateur pour commencer la fourniture avant l'expiration du délai ;
- la reconnaissance expresse que le consommateur perdra son droit de rétractation lorsque la fourniture du contenu numérique commencera ;
- la confirmation de ces consentements et reconnaissances sur un support durable lorsque la loi l'exige.

Ces choix doivent être présentés clairement et séparément, ne doivent pas être présélectionnés lorsque la loi l'interdit et doivent être conservés avec une preuve datée. Le simple paiement, la création d'un compte, l'ouverture d'un e-mail ou le fait de cliquer sur un lien de téléchargement ne remplace pas nécessairement les consentements requis.

Lorsque la fourniture a commencé après le consentement et la reconnaissance valables, le droit de rétractation pour changement d'avis prend fin dans les conditions prévues par la loi. Si les consentements ou la confirmation requis n'ont pas été recueillis, Assavendo ne peut pas se prévaloir automatiquement de cette exception et le client conserve ses droits légaux.

### 5.2. Contenu numérique défectueux ou non conforme

La perte du droit de rétractation pour changement d'avis ne supprime pas les droits relatifs à un contenu numérique défectueux ou non conforme. Si un fichier est corrompu, incomplet, inaccessible, incompatible avec les caractéristiques annoncées ou différent de la description contractuelle, Assavendo examine la demande et applique les recours légaux appropriés : correction, remise à disposition, remplacement, réduction de prix ou remboursement selon le régime applicable.

Le client doit vérifier les prérequis techniques annoncés sur la fiche produit. Toutefois, une incompatibilité résultant d'une information erronée, incomplète ou trompeuse communiquée par Assavendo peut constituer un défaut de conformité.

### 5.3. Accès ou lien indisponible

Si un lien de téléchargement a expiré, ne fonctionne pas ou n'a pas été reçu, le client doit contacter le service client. Assavendo vérifie la commande et peut réactiver l'accès ou transmettre un lien sécurisé. Cette assistance ne prive pas le client de ses recours si le produit numérique demeure non conforme.

## 6. PRESTATIONS WEB ET SERVICES NUMÉRIQUES

### 6.1. Droit de rétractation

Pour un contrat de prestation de services conclu à distance avec un consommateur, le délai de rétractation est en principe de 14 jours à compter de la conclusion du contrat, sous réserve des exceptions prévues par la loi.

La réception d'un brief, de fichiers, d'identifiants ou d'instructions ne vaut pas, à elle seule, renonciation au droit de rétractation. Si le client souhaite que les travaux commencent pendant le délai de 14 jours, Assavendo doit recueillir une demande expresse de commencement anticipé et les reconnaissances exigées par la loi.

### 6.2. Rétractation après commencement anticipé

Si le client se rétracte après avoir expressément demandé le commencement anticipé, Assavendo peut réclamer uniquement un montant proportionnel à la partie du service effectivement fournie jusqu'à la date à laquelle la décision de rétractation lui a été communiquée, et uniquement si les informations et demandes légalement requises ont été valablement fournies et recueillies.

Il ne suffit donc pas d'affirmer que « les travaux déjà réalisés restent dus » dans tous les cas. Si Assavendo n'a pas obtenu la demande expresse ou n'a pas fourni les informations précontractuelles obligatoires, le client peut ne rien devoir pour la partie exécutée pendant le délai de rétractation, selon la loi applicable.

Lorsque la prestation a été entièrement exécutée pendant le délai de rétractation, le droit de rétractation peut prendre fin uniquement si l'exécution a commencé après la demande expresse du consommateur et si celui-ci a reconnu expressément qu'il perdrait son droit une fois le service entièrement exécuté, conformément à la loi.

### 6.3. Jalons, acomptes et travaux personnalisés

Les devis de prestations web précisent le périmètre, les livrables, les étapes, les validations, les délais, les acomptes et les conditions de paiement. Un acompte ou un paiement d'étape ne supprime pas les droits impératifs de rétractation ou de conformité.

Lorsqu'un client consommateur exerce légalement son droit de rétractation, le montant éventuellement conservé par Assavendo est déterminé selon les règles applicables au commencement anticipé des services et non par une clause forfaitaire automatique. Les prestations réellement distinctes et les commandes B2B sont traitées selon le contrat et la loi applicable.

### 6.4. Défaut de prestation

Si une prestation n'est pas exécutée conformément au contrat, au devis ou aux règles applicables, le client doit décrire le manquement et permettre, lorsque cela est approprié et légalement requis, une correction ou une nouvelle exécution. Les recours peuvent inclure une nouvelle exécution, une réduction de prix ou un remboursement selon la nature du défaut et le droit applicable.

## 7. RETOURS ET ANNULATIONS DES CLIENTS PROFESSIONNELS

Un client professionnel ne bénéficie pas automatiquement du droit légal de rétractation de 14 jours applicable à certains consommateurs. Un retour pour simple convenance, une annulation après acceptation d'une commande ou la reprise de marchandises invendues ne sont donc acceptés que si Assavendo l'a prévu dans un devis, une convention commerciale ou un accord écrit.

Pour les produits défectueux, non conformes, manquants ou endommagés, les droits du client professionnel sont déterminés par le devis, les CGV et la loi applicable. Le client professionnel doit inspecter les marchandises et signaler les problèmes dans les délais prévus par le contrat ou la loi, sans que cette procédure ne supprime les recours relatifs aux défauts non apparents ou aux obligations impératives.

Pour les commandes en gros, Assavendo peut demander le retour de l'ensemble d'un lot, d'une partie du lot ou des seuls articles affectés, selon la nature du problème et les règles applicables. Aucun retour commercial ne doit être confondu avec une renonciation à une garantie légale.

Le seul fait d'acheter en grande quantité ou d'ouvrir un compte grossiste ne suffit pas à priver une personne physique de son statut de consommateur lorsque l'achat est en réalité effectué à des fins principalement privées.

## 8. REMBOURSEMENTS

### 8.1. Remboursement après rétractation d'un produit physique

Lorsqu'un consommateur exerce valablement son droit de rétractation, Assavendo rembourse les sommes dues, y compris les frais de livraison standard initiaux lorsque la loi l'exige.

Si le consommateur a expressément choisi un mode de livraison plus coûteux que le mode standard le moins cher proposé, Assavendo n'est pas tenue de rembourser le supplément correspondant, dans la mesure autorisée par la loi.

Lorsque Assavendo n'a pas proposé de récupérer le produit, le remboursement peut être différé jusqu'à la réception du produit retourné ou jusqu'à ce que le consommateur fournisse une preuve de son expédition, selon l'événement qui intervient en premier, dans les conditions légales.

Au Royaume-Uni, le remboursement doit en principe intervenir sans retard injustifié et au plus tard dans les 14 jours suivant la réception du produit ou la réception de la preuve de son renvoi, selon le cas et les conditions de la réglementation. Pour les consommateurs de l'UE, le délai et les conditions résultent de la législation nationale mettant en œuvre la Directive 2011/83/UE ; le mécanisme est en principe également de 14 jours, avec la possibilité de différer le remboursement jusqu'à réception du bien ou preuve de son renvoi lorsqu'elle est prévue par la loi.

### 8.2. Remboursement en cas de défaut ou de non-conformité

Lorsqu'un remboursement est dû au titre d'un défaut, d'une non-conformité, d'une livraison impossible ou d'une annulation imputable à Assavendo, le remboursement intervient dans le délai légal applicable. Il porte sur les sommes que la loi ou le contrat impose de restituer. Les frais de retour nécessaires ne sont pas déduits du remboursement lorsqu'ils doivent être supportés par Assavendo.

### 8.3. Moyen de remboursement

Le remboursement est effectué en principe avec le même moyen de paiement que celui utilisé lors de la transaction initiale, sauf accord exprès du client pour un autre moyen ou disposition légale différente. Aucun frais de remboursement ne sera facturé au consommateur.

Le délai d'apparition du crédit sur le compte du client peut dépendre de la banque, de l'émetteur de carte ou du prestataire de paiement. Assavendo transmet l'ordre de remboursement dans le délai qui lui incombe et communique, lorsque cela est disponible, une référence de remboursement.

### 8.4. Remboursement partiel et commandes multiples

Lorsqu'une commande comprend plusieurs produits, la demande peut concerner un ou plusieurs articles. Le montant remboursé et la part éventuelle des frais de livraison sont calculés conformément à la loi applicable et à la nature de la commande. Les frais ne sont pas recalculés de manière à priver le consommateur d'un droit légal.

### 8.5. Avoirs et bons d'achat

Un avoir ou un bon d'achat peut être proposé comme solution commerciale, mais ne remplace pas un remboursement légal dû sans le consentement du consommateur lorsque la loi exige un remboursement monétaire. Aucun avoir ne sera imposé en lieu et place d'un remboursement légal.

### 8.6. Annulation avant expédition

Si le client demande l'annulation avant que le produit physique soit remis au transporteur ou avant que la prestation ou la fourniture numérique ne commence, Assavendo vérifie le statut de la commande et, lorsque l'annulation est possible, rembourse les sommes correspondant à la partie non exécutée. Une commande ne peut pas être réputée non annulable au seul motif qu'elle est déjà en préparation, si la loi accorde un droit de rétractation ou d'annulation.

## 9. RETOURS IMPOSSIBLES OU EXCEPTIONS LIMITÉES

Une demande de retour peut être refusée pour simple changement d'avis lorsqu'une exception légale s'applique effectivement, notamment pour un produit clairement personnalisé, rapidement périssable ou un bien scellé soumis à une exception d'hygiène ou de santé dont le sceau a été retiré, dans les conditions précises de la loi.

Cette restriction ne s'applique pas à un produit défectueux, non conforme ou livré par erreur, sauf disposition légale particulière. Un produit personnalisé peut rester couvert par les garanties légales en cas de défaut. Un produit numérique dont le droit de rétractation a pris fin peut également rester couvert par les droits de conformité.

Les produits utilisés, endommagés ou incomplets ne peuvent pas faire l'objet d'un refus automatique lorsque le consommateur exerce légalement son droit de rétractation. Une éventuelle dépréciation est appréciée selon la loi et les faits, et non par une pénalité forfaitaire.

## 10. ÉCHANGES ET RETOURS COMMERCIAUX

En dehors d'un droit légal ou d'une garantie, Assavendo peut accepter à titre commercial un échange, un retour tardif ou un avoir. Cette faculté est discrétionnaire et doit être confirmée par écrit avec les conditions applicables : délai, état du produit, frais, disponibilité et mode de remboursement éventuel.

Un geste commercial ne réduit pas les droits légaux du client pour les autres défauts ou commandes. Les conditions plus favorables annoncées sur une fiche produit ou une campagne commerciale peuvent engager Assavendo conformément à leur contenu.

## 11. COLIS RETOURNÉS À L'EXPÉDITEUR ET LIVRAISONS NON ABOUTIES

Lorsqu'un colis est retourné à l'expéditeur parce que le destinataire était absent, n'a pas retiré le colis, a fourni une adresse erronée ou a refusé une livraison, Assavendo examine la cause et le statut du colis.

Si le retour résulte d'une erreur d'Assavendo ou du transporteur, ou si le colis n'a pas été remis au consommateur alors que le risque demeure à la charge d'Assavendo, le client conserve les droits de livraison, de remplacement ou de remboursement prévus par la loi.

Si le retour résulte d'une adresse erronée fournie par le client, d'un défaut de retrait après information correcte ou d'un refus injustifié d'accepter une livraison conforme, Assavendo peut, lorsque la loi le permet, proposer une nouvelle expédition moyennant des frais raisonnables directement imputables à la situation. Tout coût doit être expliqué avant d'être réclamé. Les frais non annoncés ou non justifiés ne peuvent pas être imposés automatiquement.

Le refus de payer des droits ou taxes à l'importation est traité selon les informations communiquées au checkout, le régime douanier retenu et la loi applicable. Il ne constitue pas automatiquement un motif de perte du remboursement ; la situation doit être examinée selon le contrat et les obligations d'information d'Assavendo.

## 12. PRODUITS MANQUANTS, ERREUR D'ARTICLE ET DOMMAGES DE TRANSPORT

Si un colis est incomplet, si un produit est manquant ou si le client reçoit un article différent, il doit contacter Assavendo avec la référence de commande et une description. Une photographie peut faciliter le traitement mais n'est pas une condition absolue de recevabilité de ses droits légaux.

Si un colis arrive endommagé, le client est invité à conserver l'emballage et à photographier les dommages. Il doit prévenir Assavendo dès que possible afin que le dossier soit examiné.

Si le suivi indique que le colis a été livré mais que le client ne l'a pas reçu, Assavendo ouvre une vérification auprès du transporteur ou du fournisseur. Le client ne doit pas être contraint de traiter uniquement avec un transporteur ou un fournisseur partenaire lorsque le contrat de vente a été conclu avec Assavendo.

## 13. PRODUITS NUMÉRIQUES ET PRESTATIONS : ABSENCE DE RETOUR MATÉRIEL

Les produits numériques ne peuvent pas être renvoyés matériellement. Cela n'empêche pas l'exercice du droit légal de rétractation avant le commencement de la fourniture ou lorsque les conditions de perte du droit n'ont pas été valablement réunies. Cela n'empêche pas non plus une réclamation pour défaut de conformité, impossibilité d'accès, fichier corrompu ou contenu différent de la commande.

Pour une prestation web, l'annulation, la rétractation et le règlement du travail commencé sont déterminés par le contrat, la demande expresse de commencement anticipé, la part du service fournie et les règles impératives. Les coûts de travail ne peuvent pas être conservés de manière forfaitaire si les conditions légales du paiement proportionnel ne sont pas satisfaites.

## 14. TRAITEMENT DES DEMANDES ET DÉLAIS

Assavendo accuse réception d'une demande dans un délai raisonnable et fournit les instructions utiles. Le délai de traitement dépend notamment de la disponibilité du produit, de la nécessité d'une inspection, de la réponse d'un transporteur et du recours demandé.

Les délais d'enquête internes ou du fournisseur ne suspendent pas les délais légaux de remboursement, de réparation ou de remplacement lorsque la loi impose une échéance. Assavendo informe le client de tout élément nécessaire et de l'évolution de la demande.

Aucune obligation d'obtenir une autorisation préalable de retour ne doit empêcher un consommateur de notifier sa rétractation dans les 14 jours. Le client peut envoyer une notification claire par les coordonnées publiées, même si le numéro de retour ou l'étiquette n'a pas encore été émis.

## 15. DONNÉES PERSONNELLES

Pour traiter une demande de retour, de remboursement, de réparation, de remplacement ou de réclamation, Assavendo peut utiliser les données de commande, les coordonnées, les échanges avec le client, les photographies du produit ou du colis, les références de transport, les informations de suivi, les preuves de livraison ou de retour et les informations nécessaires au remboursement.

Lorsque cela est nécessaire, les informations pertinentes peuvent être communiquées au fournisseur, à l'entrepôt, au transporteur, au prestataire de paiement ou au prestataire de service client concerné, uniquement pour organiser le retour, vérifier le problème, récupérer un produit ou exécuter le remboursement.

Les traitements sont décrits dans la Politique de confidentialité d'Assavendo : [Politique de confidentialité]([[LINK:privacy]]). Les données sont conservées pendant les périodes nécessaires au traitement de la demande, aux obligations comptables et légales, ainsi qu'à la gestion d'une contestation ou d'un litige.

## 16. CONTACT

Pour adresser une demande de rétractation, de retour, de réparation, de remplacement ou de remboursement :

- **Assavendo – Service retours** — [[LEGAL_NAME]]
- **E-mail (retours et service client) :** [[EMAIL]]
- **Adresse de notification :** [[ADDRESS]]
- **Site internet :** [[SITE]]


L'adresse de retour physique est communiquée avec les instructions de retour, selon le produit, le pays et le fournisseur ; elle peut différer du siège social. Merci de ne pas envoyer de retour à une adresse non confirmée.

## 17. DROIT APPLICABLE ET PRÉSERVATION DES DROITS

La présente politique est conçue notamment au regard du Consumer Rights Act 2015, du Consumer Contracts (Information, Cancellation and Additional Charges) Regulations 2013, de la Directive 2011/83/UE, de la Directive (UE) 2019/771, de la Directive (UE) 2019/770 et de leurs textes nationaux de transposition, lorsque ces règles s'appliquent.

Les protections peuvent varier en fonction du pays, du statut du client, de la nature du produit ou du service et des règles de droit international privé. Toute référence à une période de 14 jours, 30 jours ou deux ans décrit un régime légal déterminé et ne doit pas être interprétée comme une limite générale applicable à tous les clients ou à tous les défauts.

Aucune disposition de la présente politique ne limite les droits impératifs du consommateur, les garanties légales, les recours pour défaut de conformité, les droits relatifs à la livraison ou les autres protections auxquelles il ne peut renoncer.

La présente politique complète les CGV d'Assavendo. En cas d'incohérence, les dispositions impératives prévalent et les CGV doivent être lues de façon compatible avec la présente politique dans la mesure du possible.
`,
  },
};

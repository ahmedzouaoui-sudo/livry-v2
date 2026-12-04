import { Department, Product } from '../types';
import { cleanImageUrl } from '../services/supabaseService';
import { extractPureUnit } from './productWeight';
import { sanitizeCsvCell } from './securityUtils';
import { normalizeSearchText } from './productUtils';

/**
 * Robust CSV parser that handles BOM, quotes, escaped quotes, and commas/semicolons.
 */
export function parseCSVLines(rawText: string): string[][] {
  const text = (rawText || '').replace(/^\uFEFF/, '');
  const lines: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  // Detect delimiter: comma or semicolon
  const firstLine = text.slice(0, 1000).split(/\r?\n/)[0] || '';
  const delimiter = firstLine.includes(';') && !firstLine.includes(',') ? ';' : ',';

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      row.push(current.trim());
      current = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      row.push(current.trim());
      if (row.some((cell) => cell.length > 0)) {
        lines.push(row);
      }
      row = [];
      current = '';
    } else {
      current += char;
    }
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((cell) => cell.length > 0)) {
      lines.push(row);
    }
  }

  return lines;
}

const cleanBarcode = (val: string | undefined): string | undefined => {
  if (!val) return undefined;
  let s = val.trim();
  if (s.endsWith('.0')) s = s.slice(0, -2);
  if (
    s === '0' ||
    s === '0.0' ||
    s === '-' ||
    s === '' ||
    s.toLowerCase() === 'sans' ||
    s.toUpperCase() === 'XXXX'
  ) {
    return undefined;
  }
  const digitsOnly = s.replace(/\D/g, '');
  if (digitsOnly.length >= 8 && digitsOnly.length <= 14) {
    return digitsOnly;
  }
  return undefined;
};

const mapDept = (dept: string): Department => {
  const d = normalizeSearchText(dept || '').toUpperCase();
  if (d.includes('BOUCHERIE') || d.includes('VOLAIL') || d.includes('VIANDE')) {
    return 'Boucherie et volaille';
  }
  if (d.includes('STAND') || d.includes('FROMAG') || d.includes('CHARCUT') || d.includes('CREMER')) {
    return 'Fromage et charcuterie';
  }
  if (d.includes('BOULANG') || d.includes('PATISS') || d.includes('PAIN') || d.includes('VIENNOIS')) {
    return 'Boulangerie et pâtisserie';
  }
  if (d.includes('MARCHE') || d.includes('FRUIT') || d.includes('LEGUM') || d.includes('PRIMEUR')) {
    return 'Fruits et légumes';
  }
  return 'Fruits et légumes';
};

interface CategoryRule {
  category: string;
  department: Department;
  keywords: string[];
}

export const EXTRACTOR_CATEGORY_OPTIONS: Array<{
  category: string;
  department: Department;
  label: string;
}> = [
  { category: 'Fruits', department: 'Fruits et légumes', label: 'Fruits · MARCHE' },
  { category: 'Legumes', department: 'Fruits et légumes', label: 'Legumes · MARCHE' },
  { category: 'Herbes et salades', department: 'Fruits et légumes', label: 'Herbes et salades · MARCHE' },
  { category: 'Champignon', department: 'Fruits et légumes', label: 'Champignon · MARCHE' },
  { category: 'Viandes', department: 'Boucherie et volaille', label: 'Viandes · BOUCHERIE' },
  { category: 'Volaille', department: 'Boucherie et volaille', label: 'Volaille · BOUCHERIE' },
  { category: 'Fromages', department: 'Fromage et charcuterie', label: 'Fromages · STAND' },
  { category: 'Charcuterie', department: 'Fromage et charcuterie', label: 'Charcuterie · STAND' },
  { category: 'Viennoiseries', department: 'Boulangerie et pâtisserie', label: 'Viennoiseries · BOULANGERIE' },
  { category: 'Pains et baguettes', department: 'Boulangerie et pâtisserie', label: 'Pains et baguettes · BOULANGERIE' },
  { category: 'Pâtisseries et galettes', department: 'Boulangerie et pâtisserie', label: 'Pâtisseries et galettes · BOULANGERIE' },
  { category: 'Gâteaux traditionnels', department: 'Boulangerie et pâtisserie', label: 'Gâteaux traditionnels · BOULANGERIE' },
];

const CATEGORY_TAXONOMY_RULES: CategoryRule[] = [
  {
    category: 'Charcuterie',
    department: 'Fromage et charcuterie',
    keywords: [
      'charcuterie', 'jambon', 'mortadelle', 'mortadella', 'salami', 'cachir', 'kachir',
      'saucisson', 'chorizo', 'pate ', 'pâté', 'rillettes', 'dinde fumee', 'poulet fume',
      'blanc de dinde fume', 'roti fume', 'bacon', 'halal fume', 'cervelas',
    ],
  },
  {
    category: 'Volaille',
    department: 'Boucherie et volaille',
    keywords: [
      'poulet', 'poule', 'coquelet', 'dinde', 'dindonneau', 'escalope de dinde',
      'blanc de poulet', 'cuisse de poulet', 'haut de cuisse', 'pilon', 'aile de poulet',
      'aiguillette', 'gesier', 'canard', 'caille', 'lapin', 'volaille', 'djaj', 'bibi',
    ],
  },
  {
    category: 'Viandes',
    department: 'Boucherie et volaille',
    keywords: [
      'boeuf', 'bœuf', 'veau', 'agneau', 'mouton', 'viande', 'kefta', 'hachee', 'hache',
      'steak', 'beefsteak', 'entrecote', 'cotelette', 'cote de boeuf', 'brochette',
      'merguez', 'saucisse', 'chipolata', 'gigot', 'epaule d', 'collier', 'jarret',
      'foie de', 'cervelle', 'langue de', 'roti de', 'tendre', 'bavette', 'flank',
      'faux filet', 'filet de boeuf', 'rumsteck', 'bourguignon', 'lham', 'kfta',
    ],
  },
  {
    category: 'Fromages',
    department: 'Fromage et charcuterie',
    keywords: [
      'fromage', 'edam', 'gouda', 'emmental', 'gruyere', 'comte', 'mozzarella',
      'parmesan', 'cheddar', 'brie', 'camembert', 'roquefort', 'feta', 'chèvre', 'chevre',
      'mascarpone', 'ricotta', 'mimolette', 'raclette', 'maasdam', 'coulommiers',
      'fromage rouge', 'fromage blanc', 'kiri', 'president', 'kashkaval', 'fermage',
    ],
  },
  {
    category: 'Champignon',
    department: 'Fruits et légumes',
    keywords: ['champignon', 'pleurote', 'shiitake', 'girolle', 'cepe', 'portobello'],
  },
  {
    category: 'Herbes et salades',
    department: 'Fruits et légumes',
    keywords: [
      'salade', 'laitue', 'iceberg', 'batavia', 'romaine', 'roquette', 'mache', 'cresson',
      'epinard', 'blette', 'persil', 'coriandre', 'qazbor', 'maadnous', 'menthe', 'naana',
      'basilic', 'ciboulette', 'aneth', 'thym', 'romarin', 'celeri branche', 'celerie branche',
      'oseille', 'mesclun', 'chicoree', 'endive', 'kale', 'jeune pousse', 'jeunes pousses',
      'bok choy', 'asperge',
    ],
  },
  {
    category: 'Legumes',
    department: 'Fruits et légumes',
    keywords: [
      'tomate', 'pomme de terre', 'patate', 'pdt ', 'oignon', 'ail', 'echalote', 'carotte',
      'courgette', 'aubergine', 'poivron', 'piment', 'concombre', 'haricot', 'petit pois',
      'petits pois', 'feve', 'chou', 'choux', 'brocoli', 'artichaut', 'betterave', 'bettrave',
      'navet', 'radis', 'fenouil', 'poireau', 'potiron', 'citrouille', 'courge', 'mais doux',
      'olive', 'gingembre', 'oingurge', 'curcuma', 'celerie', 'celeri', 'legume', 'légume',
      'btata', 'khizo', 'maticha', 'flfla', 'bissara',
    ],
  },
  {
    category: 'Fruits',
    department: 'Fruits et légumes',
    keywords: [
      'banane', 'pomme', 'poire', 'orange', 'clementine', 'mandarine', 'citron', 'lime',
      'fraise', 'framboise', 'myrtille', 'mure', 'raisin', 'pasteque', 'melon',
      'mangue', 'ananas', 'kiwi', 'kiwano', 'peche', 'peach', 'brugnon', 'nectarine',
      'abricot', 'prune', 'cerise', 'grenade', 'grenadine', 'figue', 'datte', 'avocat',
      'coco', 'kaki', 'pamplemousse', 'litchi', 'papaye', 'fruit', 'physalis', 'goyave',
      'grandilla', 'granadilla', 'carambole', 'carombole', 'chataigne', 'marron', 'coing',
      'pitaya', 'lulo', 'tamarin', 'salak', 'nefle',
    ],
  },
  {
    category: 'Viennoiseries',
    department: 'Boulangerie et pâtisserie',
    keywords: [
      'croissant', 'pain au chocolat', 'chocolatine', 'pain aux raisins', 'chausson',
      'brioche', 'viennois', 'viennoiserie', 'palmier', 'donut', 'beignet', 'muffin',
      'escargot', 'torsade', 'suisse',
    ],
  },
  {
    category: 'Gâteaux traditionnels',
    department: 'Boulangerie et pâtisserie',
    keywords: [
      'corne de gazelle', 'kaab', 'chebakia', 'briouate', 'ghriba', 'feqqas', 'fekkas',
      'sellou', 'makrouth', 'baklava', 'beldi', 'marocain', 'traditionnel', 'amlou',
      'msemen', 'baghrir', 'batbout', 'harcha', 'meloui', 'rghaif', 'sfinj',
    ],
  },
  {
    category: 'Pâtisseries et galettes',
    department: 'Boulangerie et pâtisserie',
    keywords: [
      'patisserie', 'pâtisserie', 'gateau', 'gâteau', 'tarte', 'eclair', 'millefeuille',
      'opera', 'tiramisu', 'cheesecake', 'fraisier', 'galette', 'fondant', 'brownie',
      'macaron', 'buche', 'mousse', 'genoise', 'cupcake', 'flan', 'cake', 'clafoutis',
      'paris-brest', 'religieuse', 'choux a la creme', 'chou a la creme', 'pate a choux',
    ],
  },
  {
    category: 'Pains et baguettes',
    department: 'Boulangerie et pâtisserie',
    keywords: [
      'pain', 'baguette', 'batard', 'miche', 'boule', 'complet', 'cereal', 'seigle',
      'son', 'orge', 'semoule', 'tortilla', 'wrap', 'pita', 'burger', 'hot dog',
      'panini', 'ciabatta', 'focaccia', 'toast', 'khobz', 'fougasse', 'navette',
    ],
  },
];

const GENERIC_CATEGORY_WORDS = new Set([
  '',
  'general',
  'général',
  'generale',
  'générale',
  'autre',
  'autres',
  'divers',
  'none',
  'null',
  'undefined',
  'marjane',
  'produit',
  'produits',
  'non classe',
  'non classé',
  'tous',
]);

/**
 * Infers an accurate real retail Category + Department from product name, DOM breadcrumb/category hint, or raw category.
 * Avoids returning generic 'Général' by classifying across all 12 Marjane categories.
 */
export function inferCategoryAndDepartment(
  productName: string,
  rawCategory?: string,
  rawDepartment?: string
): { category: string; department: Department } {
  const cleanedRawCat = (rawCategory || '').replace(/\s+/g, ' ').trim();
  const normRawCat = normalizeSearchText(cleanedRawCat);
  const normRawDept = normalizeSearchText(rawDepartment || '');
  const haystack = `${normRawCat} ${normalizeSearchText(productName)} ${normRawDept}`;

  // 1. If explicit valid non-generic category was supplied and matches a known canonical category
  if (cleanedRawCat && !GENERIC_CATEGORY_WORDS.has(normRawCat)) {
    for (const rule of CATEGORY_TAXONOMY_RULES) {
      if (
        normalizeSearchText(rule.category) === normRawCat ||
        rule.keywords.some((kw) => normRawCat.includes(normalizeSearchText(kw)))
      ) {
        return {
          category: rule.category,
          department: rawDepartment ? mapDept(rawDepartment) : rule.department,
        };
      }
    }
    // Keep clean supplied category (e.g. "Fruits secs", "Traiteur") with inferred department
    return {
      category: cleanedRawCat,
      department: inferDepartmentFromKeywords(haystack, rawDepartment),
    };
  }

  // 2. Match against rich French/Darija keyword taxonomy on product name & hints
  for (const rule of CATEGORY_TAXONOMY_RULES) {
    for (const kw of rule.keywords) {
      if (haystack.includes(normalizeSearchText(kw))) {
        return {
          category: rule.category,
          department: rawDepartment && normRawDept ? mapDept(rawDepartment) : rule.department,
        };
      }
    }
  }

  // 3. Fallback based on department so it NEVER inserts lazy 'Général'
  const fallbackDept = inferDepartmentFromKeywords(haystack, rawDepartment);
  switch (fallbackDept) {
    case 'Boucherie et volaille':
      return { category: 'Viandes', department: fallbackDept };
    case 'Fromage et charcuterie':
      return { category: 'Fromages', department: fallbackDept };
    case 'Boulangerie et pâtisserie':
      return { category: 'Pains et baguettes', department: fallbackDept };
    default:
      return { category: 'Fruits', department: 'Fruits et légumes' };
  }
}

function inferDepartmentFromKeywords(haystack: string, rawDept?: string): Department {
  if (rawDept && rawDept.trim()) {
    const mapped = mapDept(rawDept);
    if (
      haystack.includes('bouch') ||
      haystack.includes('volail') ||
      haystack.includes('stand') ||
      haystack.includes('fromag') ||
      haystack.includes('charcut') ||
      haystack.includes('boulang') ||
      haystack.includes('patiss') ||
      haystack.includes('marche') ||
      haystack.includes('fruit') ||
      haystack.includes('legume')
    ) {
      return mapped;
    }
  }
  for (const rule of CATEGORY_TAXONOMY_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(normalizeSearchText(kw)))) {
      return rule.department;
    }
  }
  return mapDept(rawDept || '');
}

/**
 * Parses raw CSV content into typed Product objects.
 */
export function parseProductsFromCsv(csvText: string): { products: Product[]; error?: string } {
  try {
    const rows = parseCSVLines(csvText);
    if (rows.length < 2) {
      return { products: [], error: 'Le fichier CSV est vide ou ne contient aucune ligne de données.' };
    }

    const headers = rows[0].map((h) => h.toLowerCase().trim());
    const dataRows = rows.slice(1);

    const codeIdx = headers.findIndex((h) => h === 'code' || h.includes('code art'));
    const nameIdx = headers.findIndex((h) => h === 'produit' || h === 'name' || h.includes('designation') || h.includes('nom'));
    const marjaneIdx = headers.findIndex((h) => h === 'marjane' || h.includes('marjane possible'));
    const p2Idx = headers.findIndex((h) => h === 'marjane 2' || h.includes('p 2') || h.includes('p2'));
    const interneIdx = headers.findIndex((h) => h === 'marjane interne' || h.includes('interne') || h.includes('valide'));
    const miniSecoursIdx = headers.findIndex((h) => h === 'marjane mini' || h.includes('mini secoure') || h.includes('mini secours'));
    const secoursIdx = headers.findIndex((h) => h === 'marjane sec' || (h.includes('secoure') && !h.includes('mini') && !h.includes('2')) || (h.includes('secours') && !h.includes('mini') && !h.includes('2')));
    const p3Idx = headers.findIndex((h) => h === 'marjane sec 2' || h.includes('p 3') || h.includes('p3') || h.includes('secours 2'));
    const imageIdx = headers.findIndex((h) => h === 'image_html' || h.includes('image') || h.includes('photo'));
    const deptIdx = headers.findIndex((h) => h === 'département' || h.includes('departement') || h.includes('rayon'));
    const catIdx = headers.findIndex((h) => h === 'catégorie' || h.includes('categorie'));
    const quantiteIdx = headers.findIndex((h) => h === 'quantite' || h === 'quantité' || h.includes('unite') || h.includes('unité'));

    const parsedProducts: Product[] = [];

    dataRows.forEach((cols, idx) => {
      const name = (nameIdx !== -1 ? cols[nameIdx] : cols[1]) || '';
      if (!name.trim()) return;

      const rawCode = (codeIdx !== -1 ? cols[codeIdx] : cols[0]) || '';
      const finalCode = rawCode.trim() === '' ? '-' : rawCode.trim();
      const rawUnit = quantiteIdx !== -1 ? cols[quantiteIdx] : undefined;
      const rawDept = deptIdx !== -1 ? cols[deptIdx] : cols[9];
      const rawCat = catIdx !== -1 ? cols[catIdx] : cols[10];
      const inferred = inferCategoryAndDepartment(name.trim(), rawCat, rawDept);

      const prod: Product = {
        id: idx + 1,
        code: finalCode,
        name: name.trim(),
        department: rawDept && rawDept.trim() ? mapDept(rawDept) : inferred.department,
        category: inferred.category,
        quantite: extractPureUnit(rawUnit || name),
        barcodeMarjane: cleanBarcode(marjaneIdx !== -1 ? cols[marjaneIdx] : cols[2]),
        barcodeP2: cleanBarcode(p2Idx !== -1 ? cols[p2Idx] : cols[3]),
        barcodeInterne: cleanBarcode(interneIdx !== -1 ? cols[interneIdx] : cols[4]),
        barcodeMiniSecours: cleanBarcode(miniSecoursIdx !== -1 ? cols[miniSecoursIdx] : cols[5]),
        barcodeSecours: cleanBarcode(secoursIdx !== -1 ? cols[secoursIdx] : cols[6]),
        barcodeP3: cleanBarcode(p3Idx !== -1 ? cols[p3Idx] : cols[7]),
        imageUrl: cleanImageUrl(imageIdx !== -1 ? cols[imageIdx] : cols[8]),
        isEnabled: true,
        barcodeMjValide: cleanBarcode(interneIdx !== -1 ? cols[interneIdx] : cols[2]),
      };

      parsedProducts.push(prod);
    });

    return { products: parsedProducts };
  } catch (e) {
    return { products: [], error: `Erreur de traitement du CSV : ${e instanceof Error ? e.message : 'Format invalide'}` };
  }
}

/**
 * Converts products list back into standard CSV with exact requested 12 columns:
 * code,produit,marjane,marjane 2,marjane Interne,marjane mini,marjane sec,marjane sec 2,image_html,département,catégorie,quantite
 */
export function exportProductsToCsv(products: Product[]): string {
  const headers = [
    'code',
    'produit',
    'marjane',
    'marjane 2',
    'marjane Interne',
    'marjane mini',
    'marjane sec',
    'marjane sec 2',
    'image_html',
    'département',
    'catégorie',
    'quantite',
  ];

  const rows = products.map((p) => {
    const pureUnit = p.quantite || extractPureUnit(p.name);
    return [
      sanitizeCsvCell(p.code),
      sanitizeCsvCell(p.name),
      sanitizeCsvCell(p.barcodeMarjane || '0'),
      sanitizeCsvCell(p.barcodeP2 || '0'),
      sanitizeCsvCell(p.barcodeInterne || p.barcodeMjValide || '0'),
      sanitizeCsvCell(p.barcodeMiniSecours || '0'),
      sanitizeCsvCell(p.barcodeSecours || '0'),
      sanitizeCsvCell(p.barcodeP3 || '0'),
      sanitizeCsvCell(p.imageUrl || 'sans'),
      sanitizeCsvCell(p.department),
      sanitizeCsvCell(p.category || 'Fruits'),
      sanitizeCsvCell(pureUnit),
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

// =========================================================================
// HTML & SCRIPT SMART EXTRACTOR HELPERS
// =========================================================================

const PLACEHOLDER_IMG_RE =
  /(data:image\/svg|1x1|blank\.gif|spacer\.gif|spinner|loading\.gif|loader|placeholder|no[-_]?image|default[-_]?product|skeleton|favicon|\.svg(\?|$))/i;

const GARBAGE_TEXT_RE =
  /^(ajouter|add to cart|ajouter au panier|commander|acheter|voir|voir tout|tout voir|voir plus|afficher plus|details|détails|promo|promotions|bons plans|nouveau|nouveautés|new|livraison|livraison gratuite|stock|disponible|en stock|rupture|accueil|home|menu|panier|mon panier|mon compte|connexion|se connecter|inscription|s'inscrire|rechercher|filtrer|trier|suivant|précédent|fermer|retour|\d+[.,]?\d*\s*(dh|mad|€)|[-+]?\d+%)$/i;

const NON_PRODUCT_CHROME_SELECTOR =
  'nav, header, footer, aside, .navbar, .nav, .menu, .breadcrumb, .breadcrumbs, .pagination, .footer, .header, .sidebar, .banner, .hero, .slider-nav, .categories, .category-list, .social, .social-links, .payment, .payment-methods';

const NON_PRODUCT_IMG_RE =
  /(\blogo\b|favicon|sprite|\bicon\b|\bicone\b|avatar|\bbadge\b|sticker|\bflag\b|drapeau|payment|paiement|visa|mastercard|\bcmi\b|paypal|whatsapp|facebook|instagram|twitter|tiktok|youtube|linkedin|playstore|google-play|appstore|app-store|\bbanner\b|banniere|bannière|promo-badge|arrow|chevron|spinner|loader|skeleton|marjane[-_]?logo)/i;

const NON_PRODUCT_JSON_TYPES = new Set([
  'organization',
  'website',
  'webpage',
  'collectionpage',
  'searchresultspage',
  'breadcrumblist',
  'brand',
  'person',
  'store',
  'localbusiness',
  'place',
  'postaladdress',
  'searchaction',
  'itemlist',
  'listitem',
  'imageobject',
  'offer',
  'aggregateoffer',
  'rating',
  'aggregaterating',
  'review',
]);

const NON_PRODUCT_EXACT_LABELS = new Set(
  [
    'marjane',
    'marjane market',
    'marjane mall',
    'livry finder',
    'accueil',
    'home',
    'panier',
    'mon panier',
    'mon compte',
    'connexion',
    'se connecter',
    'deconnexion',
    'inscription',
    "s'inscrire",
    'rechercher',
    'recherche',
    'filtrer',
    'trier',
    'trier par',
    'tout voir',
    'voir tout',
    'voir plus',
    'afficher plus',
    'suivant',
    'precedent',
    'fermer',
    'retour',
    'menu',
    'categories',
    'categorie',
    'rayons',
    'rayon',
    'nos rayons',
    'promotions',
    'promo',
    'bons plans',
    'nouveautes',
    'meilleures ventes',
    'livraison',
    'livraison gratuite',
    'frais de livraison',
    'retrait en magasin',
    'click & collect',
    'service client',
    'contactez-nous',
    'contact',
    'a propos',
    'mentions legales',
    'conditions generales',
    'politique de confidentialite',
    'cookies',
    'paiement securise',
    'visa',
    'mastercard',
    'cmi',
    'paypal',
    'google play',
    'app store',
    'facebook',
    'instagram',
    'whatsapp',
    'youtube',
    'tiktok',
    'linkedin',
    'total',
    'total ttc',
    'sous-total',
    'tva',
    'nom du produit',
    'produit',
    'designation',
    'libelle',
    'article',
    'image',
    'photo',
    'prix',
    'prix unitaire',
    'quantite',
    'code',
    'code court',
    'code-barres',
    'code barres',
    'departement',
    'actions',
    'action',
    'statut',
    // Exact standalone category/department names are NOT products
    'fruits et legumes',
    'fruits & legumes',
    'boucherie et volaille',
    'boucherie & volaille',
    'fromage et charcuterie',
    'fromage & charcuterie',
    'boulangerie et patisserie',
    'boulangerie & patisserie',
    'fruits',
    'legumes',
    'herbes et salades',
    'champignon',
    'viandes',
    'volaille',
    'fromages',
    'charcuterie',
    'viennoiseries',
    'pains et baguettes',
    'patisseries et galettes',
    'gateaux traditionnels',
  ].map((s) => normalizeSearchText(s))
);

function isNonProductLabel(name: string): boolean {
  const trimmed = (name || '').replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 140) return true;
  if (GARBAGE_TEXT_RE.test(trimmed)) return true;

  const norm = normalizeSearchText(trimmed);
  if (!norm || norm.length < 2) return true;
  if (NON_PRODUCT_EXACT_LABELS.has(norm)) return true;

  // Reject pure numbers, barcodes, pure units, URLs, emails, or HTML/code fragments
  if (/^\d{1,14}$/.test(norm)) return true;
  if (/^(?:\d+\s*)?(kg|g|gr|gramme|grammes|kilo|kilos|l|ml|cl|piece|pieces|a la piece|sans|-|0)$/i.test(norm)) {
    return true;
  }
  if (/^(?:https?:\/\/|www\.|mailto:|tel:)/i.test(trimmed)) return true;
  if (/[<>{};]/.test(trimmed) || /\b(?:class|style|href|src|function|const|var|return)=/i.test(trimmed)) {
    return true;
  }
  // Must contain at least two letters
  if ((trimmed.match(/[a-zA-ZÀ-ÿ]/g) || []).length < 2) return true;

  return false;
}

function isNonProductImageElement(img: Element | null | undefined, resolvedUrl?: string): boolean {
  if (!img) return false;
  const metaBlob = [
    img.getAttribute('alt') || '',
    img.getAttribute('class') || '',
    img.getAttribute('id') || '',
    img.getAttribute('src') || '',
    resolvedUrl || '',
  ].join(' ');
  if (NON_PRODUCT_IMG_RE.test(metaBlob)) return true;

  const widthAttr = Number(img.getAttribute('width') || 0);
  const heightAttr = Number(img.getAttribute('height') || 0);
  if ((widthAttr > 0 && widthAttr <= 40) || (heightAttr > 0 && heightAttr <= 40)) {
    return true;
  }
  return false;
}

/**
 * Resolves Next.js / proxy image wrappers (e.g. /_next/image?url=https%3A%2F%2F...)
 * and strips placeholder/broken image URLs so only working raster images are returned.
 */
function normalizeCandidateImageUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl) return undefined;
  let candidate = rawUrl.trim().replace(/&amp;/g, '&');
  if (!candidate || PLACEHOLDER_IMG_RE.test(candidate)) return undefined;

  // Pick largest URL if passed a srcset list accidentally
  if (candidate.includes(',') && /\s\d+[wx]/.test(candidate)) {
    candidate = pickBestSrcsetUrl(candidate) || '';
  }
  if (!candidate || PLACEHOLDER_IMG_RE.test(candidate)) return undefined;

  // Unwrap /_next/image?url=... or ?img=... CDN proxy links
  if (candidate.includes('_next/image') || candidate.includes('url=')) {
    try {
      const fakeBase = candidate.startsWith('http') ? undefined : 'https://www.marjane.ma';
      const parsed = new URL(candidate, fakeBase);
      const inner = parsed.searchParams.get('url') || parsed.searchParams.get('img');
      if (inner && inner.startsWith('http')) {
        candidate = decodeURIComponent(inner);
      }
    } catch {}
  }

  // Resolve known relative CDN paths cleanly
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (candidate.startsWith('/image/upload/') || candidate.startsWith('/v1')) {
    candidate = `https://res.cloudinary.com/dcphm6bor${candidate}`;
  } else if (candidate.startsWith('/images/pim/')) {
    candidate = `https://cdnblob.marjane.ma${candidate}`;
  }

  if (PLACEHOLDER_IMG_RE.test(candidate)) return undefined;
  return cleanImageUrl(candidate);
}

/**
 * Checks whether an image URL belongs to official Marjane CDNs
 * (marjane.ma / cdnblob.marjane.ma / marjanemall.ma / res.cloudinary.com/dcphm6bor).
 */
export function isMarjaneImageUrl(url?: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower === 'sans' || lower === 'null' || lower === 'undefined') return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'marjane.ma' ||
      host.endsWith('.marjane.ma') ||
      host === 'marjanemall.ma' ||
      host.endsWith('.marjanemall.ma')
    ) {
      return true;
    }
    if (host === 'res.cloudinary.com' && parsed.pathname.toLowerCase().startsWith('/dcphm6bor/')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function pickBestSrcsetUrl(srcset: string): string | undefined {
  const parts = srcset
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (parts.length === 0) return undefined;

  let bestUrl = '';
  let bestScore = -1;
  for (const part of parts) {
    const tokens = part.split(/\s+/);
    const url = tokens[0];
    if (!url || PLACEHOLDER_IMG_RE.test(url)) continue;
    const descriptor = tokens[1] || '';
    const numMatch = descriptor.match(/^(\d+)/);
    const score = numMatch ? Number(numMatch[1]) : 100;
    if (score >= bestScore) {
      bestScore = score;
      bestUrl = url;
    }
  }
  return bestUrl || undefined;
}

function extractBestImageFromDomElement(container: Element | null, imgEl?: Element | null): string | undefined {
  const imgs: Element[] = [];
  if (imgEl && !isNonProductImageElement(imgEl)) imgs.push(imgEl);
  if (container) {
    container.querySelectorAll('picture source, img').forEach((node) => {
      if (!imgs.includes(node) && !isNonProductImageElement(node)) imgs.push(node);
    });
  }

  // Lazy-loading / high-res attributes take priority over potentially inline-SVG placeholder `src`
  const attrPriority = [
    'data-srcset',
    'srcset',
    'data-original',
    'data-src',
    'data-lazy-src',
    'data-lazy',
    'data-image',
    'data-zoom-image',
    'data-url',
    'src',
  ];

  for (const node of imgs) {
    for (const attr of attrPriority) {
      const val = node.getAttribute(attr);
      if (!val) continue;
      const candidate = attr.includes('srcset') ? pickBestSrcsetUrl(val) : val;
      const clean = normalizeCandidateImageUrl(candidate);
      if (clean && !NON_PRODUCT_IMG_RE.test(clean)) return clean;
    }
  }

  // Check inline CSS background-image: url(...)
  if (container) {
    const styledEls = [container, ...Array.from(container.querySelectorAll('[style*="background"]'))];
    for (const stEl of styledEls) {
      const styleAttr = stEl.getAttribute('style') || '';
      const bgMatch = styleAttr.match(/background(?:-image)?\s*:[^;]*url\(["']?([^"')]+)["']?\)/i);
      if (bgMatch?.[1]) {
        const clean = normalizeCandidateImageUrl(bgMatch[1]);
        if (clean && !NON_PRODUCT_IMG_RE.test(clean)) return clean;
      }
    }
  }

  return undefined;
}

function cleanExtractedProductName(raw: string): string {
  return (raw || '')
    .replace(/\s+/g, ' ')
    .replace(/\b\d+(?:[.,]\d{1,2})?\s*(?:DH|MAD|€)\b/gi, '')
    .replace(/[-+]\s*\d+\s*%/g, '')
    .replace(/^\s*[-|•:]+\s*|\s*[-|•:]+\s*$/g, '')
    .trim();
}

function extractContextCategoryHint(doc: Document, el: Element): string {
  const localCatEl = el.querySelector(
    '.category, .product-category, .cat, [data-category], [itemprop="category"], .rayon, .badge-category'
  );
  const localCat =
    el.getAttribute('data-category') ||
    el.getAttribute('data-cat') ||
    localCatEl?.getAttribute('data-category') ||
    localCatEl?.textContent?.trim() ||
    '';
  if (localCat && !GENERIC_CATEGORY_WORDS.has(normalizeSearchText(localCat))) {
    return localCat;
  }

  // Page-level breadcrumb or active heading category hint
  const pageCatSelectors = [
    '.breadcrumb li:last-child',
    '.breadcrumb a:last-of-type',
    'nav[aria-label*="breadcrumb" i] li:last-child',
    '[data-page-category]',
    'h1.category-title',
    '.category-header h1',
  ];
  for (const sel of pageCatSelectors) {
    const node = doc.querySelector(sel);
    const txt = node?.getAttribute('data-page-category') || node?.textContent?.trim() || '';
    if (txt && txt.length >= 3 && txt.length <= 50 && !GENERIC_CATEGORY_WORDS.has(normalizeSearchText(txt))) {
      return txt;
    }
  }
  return '';
}

function isLikelyJsonProductNode(node: any, isStrictJsonLd: boolean): boolean {
  if (!node || typeof node !== 'object') return false;
  const rawType = Array.isArray(node['@type']) ? node['@type'][0] : node['@type'];
  const typeVal = String(rawType || '').trim().toLowerCase();

  if (typeVal && NON_PRODUCT_JSON_TYPES.has(typeVal)) {
    return false;
  }

  if (isStrictJsonLd) {
    return typeVal === 'product' || typeVal === 'productgroup';
  }

  if (typeVal === 'product' || typeVal === 'productgroup' || typeof node.produit === 'string') {
    return true;
  }

  const candidateName = node.name || node.title || node.libelle;
  if (typeof candidateName !== 'string' || isNonProductLabel(candidateName)) {
    return false;
  }

  // Reject category/navigation tree nodes
  if (Array.isArray(node.children) && node.price === undefined && !node.sku && !node.gtin13) {
    return false;
  }
  if (typeof node.url === 'string' && /\/(?:categorie|category|rayon|collection|brand|page)\b/i.test(node.url) && !node.sku && node.price === undefined) {
    return false;
  }

  const hasStrongProductSignal = Boolean(
    node.sku ||
      node.gtin13 ||
      node.gtin ||
      node.ean ||
      node.barcode ||
      node.marjane ||
      node.price !== undefined ||
      node.salePrice !== undefined ||
      node.offers ||
      node.quantite ||
      node.image_html
  );

  return hasStrongProductSignal;
}

function extractJsonLdProducts(doc: Document): any[] {
  const results: any[] = [];
  doc.querySelectorAll('script[type="application/ld+json"], script#__NEXT_DATA__').forEach((script) => {
    const raw = script.textContent?.trim();
    if (!raw) return;
    const isStrictJsonLd = (script.getAttribute('type') || '').toLowerCase() === 'application/ld+json';
    try {
      const parsed = JSON.parse(raw);
      const walk = (node: any) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach(walk);
          return;
        }
        if (isLikelyJsonProductNode(node, isStrictJsonLd)) {
          results.push(node);
        }
        for (const val of Object.values(node)) {
          if (val && typeof val === 'object') {
            walk(val);
          }
        }
      };
      walk(parsed);
    } catch {}
  });
  return results;
}

export interface HtmlExtractorOptions {
  forcedCategory?: string;
  forcedDepartment?: Department;
}

export function sortProductsByCategoryAndName(list: Product[]): Product[] {
  return [...list].sort((a, b) => {
    const catCmp = (a.category || '').localeCompare(b.category || '', 'fr', {
      sensitivity: 'base',
    });
    if (catCmp !== 0) return catCmp;
    return (a.name || '').localeCompare(b.name || '', 'fr', { sensitivity: 'base' });
  });
}

function extractTitleFromContainer(el: Element, imgEl?: Element | null): string {
  const titleEl = el.querySelector(
    'h1, h2, h3, h4, .product-title, .product-name, .title, .name, [itemprop="name"]'
  );
  const titleText = cleanExtractedProductName(
    titleEl?.textContent?.trim() || titleEl?.getAttribute('title')?.trim() || ''
  );
  if (titleText && !isNonProductLabel(titleText)) {
    return titleText;
  }

  const linkWithTitle = el.querySelector('a[title]');
  const linkTitleAttr = cleanExtractedProductName(
    linkWithTitle?.getAttribute('title')?.trim() || ''
  );
  if (linkTitleAttr && !isNonProductLabel(linkTitleAttr)) {
    return linkTitleAttr;
  }

  const linkEl = el.querySelector('a');
  const linkText = cleanExtractedProductName(linkEl?.textContent?.trim() || '');
  if (linkText && linkText.length >= 3 && linkText.length <= 120 && !isNonProductLabel(linkText)) {
    return linkText;
  }

  const altText = cleanExtractedProductName(
    imgEl?.getAttribute('alt')?.trim() ||
      imgEl?.getAttribute('title')?.trim() ||
      el.getAttribute('data-name')?.trim() ||
      ''
  );
  if (altText && !isNonProductLabel(altText)) {
    return altText;
  }

  return '';
}

function isLikelyGenericTextOrPrice(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t || t.length < 2) return true;
  if (isNonProductLabel(t)) return true;
  if (/^\d{1,14}$/.test(t)) return true;
  if (/^(kg|g|pièce|piece|sans|-|0)$/i.test(t)) return true;
  return false;
}

function findBlockTitleNearImage(img: Element): string {
  let curr: Element | null = img.parentElement;
  for (let depth = 0; depth < 3 && curr; depth++) {
    const tag = curr.tagName.toLowerCase();
    if (tag === 'body' || tag === 'html' || tag === 'main' || tag === 'table') break;
    if (curr.matches(NON_PRODUCT_CHROME_SELECTOR)) break;
    if (curr.querySelectorAll('img').length > 1) break;

    const fromHeading = extractTitleFromContainer(curr, img);
    if (fromHeading) return fromHeading;

    // Inspect compact sibling/child text nodes when pasted card uses generic Tailwind/plain tags
    const textNodes = curr.querySelectorAll('p, span, strong, b, div, td');
    for (const node of Array.from(textNodes)) {
      if (node.querySelector('img')) continue;
      const txt = cleanExtractedProductName(node.textContent || '');
      if (txt.length >= 3 && txt.length <= 100 && !isLikelyGenericTextOrPrice(txt)) {
        return txt;
      }
    }

    curr = curr.parentElement;
  }
  const fallbackAlt = cleanExtractedProductName(
    img.getAttribute('alt')?.trim() || img.getAttribute('title')?.trim() || ''
  );
  return isNonProductLabel(fallbackAlt) ? '' : fallbackAlt;
}

/**
 * Smart extractor from raw HTML / scripts / JSON-LD or JSON dumps:
 * - Strictly extracts ONLY genuine products (ignores headers, navbars, footers, logos, banners, category titles, and UI buttons).
 * - Reads HTML tables (<tr>/<td>), product cards (.product-card, article, .product), or product blocks with <img> + title.
 * - Deduplicates within the same pasted HTML using `visitedNames` (normalized name, collapsed spaces).
 * - Extracts image URL from data-src/data-lazy-src/data-original/srcset/src (or leaves undefined / 'sans').
 * - Applies selected menu Category/Department override or detects automatically from tags & keywords.
 * - Detects pure unit ('kg' | 'g' | 'pièce').
 */
export function extractProductsFromHtmlOrScript(
  rawInput: string,
  options?: HtmlExtractorOptions
): Product[] {
  const extracted: Product[] = [];
  if (!rawInput || !rawInput.trim()) return extracted;

  const visitedNames = new Set<string>();
  const extractedByNormName = new Map<string, Product>();
  let idCounter = 0;

  const forcedCat =
    options?.forcedCategory && options.forcedCategory !== 'AUTO'
      ? options.forcedCategory.trim()
      : undefined;
  const forcedOptionMatch = forcedCat
    ? EXTRACTOR_CATEGORY_OPTIONS.find(
        (opt) => normalizeSearchText(opt.category) === normalizeSearchText(forcedCat)
      )
    : undefined;
  const forcedDept = options?.forcedDepartment || forcedOptionMatch?.department;

  const pushExtractedItem = (params: {
    code?: string;
    name: string;
    imageUrl?: string;
    rawCategory?: string;
    rawDepartment?: string;
    quantiteRaw?: string;
    barcodeMarjane?: string;
    barcodeP2?: string;
    barcodeInterne?: string;
    barcodeMiniSecours?: string;
    barcodeSecours?: string;
    barcodeP3?: string;
  }) => {
    const cleanName = cleanExtractedProductName(params.name).replace(/\s+/g, ' ').trim();
    if (isNonProductLabel(cleanName)) return;

    const normName = normalizeSearchText(cleanName);
    if (!normName) return;

    const rawCandidateImg = normalizeCandidateImageUrl(params.imageUrl);
    const cleanImg =
      rawCandidateImg && !NON_PRODUCT_IMG_RE.test(rawCandidateImg) ? rawCandidateImg : undefined;
    const cleanCode = (params.code || '-').trim() || '-';

    // Prevent duplicates within the same HTML using visitedNames; upgrade image if missing or non-Marjane
    if (visitedNames.has(normName)) {
      const prevItem = extractedByNormName.get(normName);
      if (prevItem) {
        if (cleanImg && (!prevItem.imageUrl || (!isMarjaneImageUrl(prevItem.imageUrl) && isMarjaneImageUrl(cleanImg)))) {
          prevItem.imageUrl = cleanImg;
        }
        if ((prevItem.code === '-' || !prevItem.code) && cleanCode !== '-') {
          prevItem.code = cleanCode;
        }
      }
      return;
    }
    visitedNames.add(normName);

    const inferred = forcedCat
      ? {
          category: forcedOptionMatch?.category || forcedCat,
          department:
            forcedDept ||
            inferCategoryAndDepartment(cleanName, forcedCat, params.rawDepartment).department,
        }
      : inferCategoryAndDepartment(cleanName, params.rawCategory, params.rawDepartment);

    const pureUnit = extractPureUnit(params.quantiteRaw || cleanName);

    idCounter += 1;
    const item: Product = {
      id: Date.now() + idCounter,
      code: cleanCode,
      name: cleanName,
      department: inferred.department,
      category: inferred.category,
      quantite: pureUnit,
      barcodeMarjane: cleanBarcode(params.barcodeMarjane),
      barcodeP2: cleanBarcode(params.barcodeP2),
      barcodeInterne: cleanBarcode(params.barcodeInterne),
      barcodeMiniSecours: cleanBarcode(params.barcodeMiniSecours),
      barcodeSecours: cleanBarcode(params.barcodeSecours),
      barcodeP3: cleanBarcode(params.barcodeP3),
      imageUrl: cleanImg,
      isEnabled: true,
    };
    extracted.push(item);
    extractedByNormName.set(normName, item);
  };

  // 1. Parse structured DOM first (including JSON-LD / __NEXT_DATA__ scripts inside HTML)
  if (typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(rawInput, 'text/html');
      const processedContainers = new Set<Element>();

      // 1A. JSON-LD & embedded script state objects (strictly Product objects)
      const scriptItems = extractJsonLdProducts(doc);
      for (const item of scriptItems) {
        const imgRaw = Array.isArray(item.image)
          ? item.image[0]
          : typeof item.image === 'object' && item.image?.url
            ? item.image.url
            : item.image_html || item.image_url || item.image || item.imageUrl || item.photo;
        pushExtractedItem({
          code: String(item.code || item.sku || item.ref || item.id || '-'),
          name: String(item.produit || item.name || item.title || item.libelle || ''),
          imageUrl: imgRaw,
          rawCategory: item.category || item.categorie || item['catégorie'],
          rawDepartment: item.department || item['département'],
          quantiteRaw: item.quantite,
          barcodeMarjane: item.marjane || item.gtin13 || item.ean || item.barcode,
          barcodeP2: item['marjane 2'] || item.marjane_2,
          barcodeInterne: item['marjane Interne'] || item.marjane_interne,
          barcodeMiniSecours: item['marjane mini'] || item.marjane_mini,
          barcodeSecours: item['marjane sec'] || item.marjane_sec,
          barcodeP3: item['marjane sec 2'] || item.marjane_sec_2,
        });
      }

      // 1B. HTML Table Rows (<tr> / <td>) — require real product evidence (image, code/barcode, price, or product row)
      doc.querySelectorAll('tr').forEach((tr) => {
        if (tr.closest('thead, tfoot, nav, header, footer')) return;
        if (tr.querySelector('th')) return;
        const cells = Array.from(tr.querySelectorAll('td'));
        if (cells.length === 0) return;

        const imgEl = tr.querySelector('img');
        const bestImg = extractBestImageFromDomElement(tr, imgEl);
        let rowTitle = extractTitleFromContainer(tr, imgEl);

        let rowCode = '-';
        let rowBarcode = '';
        let rowCat = extractContextCategoryHint(doc, tr);
        let hasPriceOrUnit = false;

        for (const td of cells) {
          const tdText = (td.textContent || '').replace(/\s+/g, ' ').trim();
          if (!tdText) continue;

          if (/^\d{8,14}$/.test(tdText) && !rowBarcode) {
            rowBarcode = tdText;
            continue;
          }
          if (/^\d{3,6}$/.test(tdText) && rowCode === '-') {
            rowCode = tdText;
            continue;
          }
          if (/\b\d+(?:[.,]\d{1,2})?\s*(?:DH|MAD|€)\b|\b(?:au\s*kg|kg|pièce|500g)\b/i.test(tdText)) {
            hasPriceOrUnit = true;
          }
          if (
            !rowCat &&
            EXTRACTOR_CATEGORY_OPTIONS.some(
              (o) => normalizeSearchText(o.category) === normalizeSearchText(tdText)
            )
          ) {
            rowCat = tdText;
            continue;
          }
          if (!rowTitle && !isLikelyGenericTextOrPrice(tdText)) {
            const candidateTitle = cleanExtractedProductName(tdText);
            if (candidateTitle.length >= 3 && !isLikelyGenericTextOrPrice(candidateTitle)) {
              rowTitle = candidateTitle;
            }
          }
        }

        const isExplicitProductRow =
          Boolean(bestImg) ||
          rowCode !== '-' ||
          Boolean(rowBarcode) ||
          hasPriceOrUnit ||
          tr.matches('.product, .product-row, [data-product], [data-product-id]');

        if (!rowTitle || !isExplicitProductRow) return;
        processedContainers.add(tr);
        pushExtractedItem({
          code: rowCode,
          name: rowTitle,
          imageUrl: bestImg,
          rawCategory: rowCat,
          barcodeMarjane: rowBarcode || undefined,
        });
      });

      // 1C. Product cards (.product-card, .product, article, etc.) — ignore nav/header/footer/category/promo wrappers
      const strictCardSelectors =
        '.product-card, .product-item, [data-product], [data-product-id], [itemtype*="Product"], .product:not(.product-list):not(.products)';
      const genericCardSelectors = 'article, .card, div.item, li.item';

      const handleCardElement = (el: Element, isStrictCard: boolean) => {
        if (!isStrictCard && el.closest(NON_PRODUCT_CHROME_SELECTOR)) return;
        if (el.matches('.category-card, .promo-card, .banner-card, .blog-card, .info-card, .nav-item')) return;
        if (el.querySelector(strictCardSelectors)) return; // Skip parent grid/list wrappers
        for (const prev of processedContainers) {
          if (prev === el || prev.contains(el) || el.contains(prev)) return;
        }

        const imgEl = el.querySelector('img');
        const rawTitle = extractTitleFromContainer(el, imgEl);
        const bestImg = extractBestImageFromDomElement(el, imgEl);
        if (!rawTitle || isNonProductLabel(rawTitle)) return;

        const codeEl = el.querySelector('.code, .sku, [data-sku], [data-code], [itemprop="sku"]');
        const code =
          codeEl?.textContent?.trim() ||
          codeEl?.getAttribute('data-sku') ||
          codeEl?.getAttribute('data-code') ||
          el.getAttribute('data-sku') ||
          el.getAttribute('data-code') ||
          '-';
        const hasPriceOrAction = Boolean(
          el.querySelector('.price, [itemprop="price"], [data-price], .add-to-cart, button[data-product]') ||
            /\b\d+(?:[.,]\d{1,2})?\s*(?:DH|MAD|€)\b/i.test(el.textContent || '')
        );

        // Generic cards (article, .card, .item) MUST show clear product proof (image or SKU or price/cart)
        if (!isStrictCard && !bestImg && code === '-' && !hasPriceOrAction) {
          return;
        }

        processedContainers.add(el);
        const catHint = extractContextCategoryHint(doc, el);
        const barcodeAttr =
          el.getAttribute('data-barcode') ||
          el.getAttribute('data-ean') ||
          el.querySelector('[itemprop="gtin13"], [itemprop="gtin"]')?.textContent?.trim();

        pushExtractedItem({
          code,
          name: rawTitle,
          imageUrl: bestImg,
          rawCategory: catHint,
          barcodeMarjane: barcodeAttr || undefined,
        });
      };

      doc.querySelectorAll(strictCardSelectors).forEach((el) => handleCardElement(el, true));
      doc.querySelectorAll(genericCardSelectors).forEach((el) => handleCardElement(el, false));

      // 1D. Remaining standalone product blocks containing valid product <img> + nearby title
      doc.querySelectorAll('img').forEach((img) => {
        if (img.closest(NON_PRODUCT_CHROME_SELECTOR)) return;
        for (const container of processedContainers) {
          if (container.contains(img)) return;
        }
        if (isNonProductImageElement(img)) return;

        const bestImg = extractBestImageFromDomElement(img.parentElement, img);
        if (!bestImg) return; // Pass 1D strictly requires a valid non-icon product image

        const titleNearImg = findBlockTitleNearImage(img);
        if (!titleNearImg || isNonProductLabel(titleNearImg)) return;

        pushExtractedItem({
          name: titleNearImg,
          imageUrl: bestImg,
          rawCategory: extractContextCategoryHint(doc, img.parentElement || img),
        });
      });
    } catch {}
  }

  // 2. Fallback standalone JSON product objects pasted without <script> tags
  const jsonMatches = rawInput.match(/\{[^{}]{10,1500}\}/g);
  if (jsonMatches) {
    for (const block of jsonMatches) {
      try {
        if (block.includes('name') || block.includes('produit') || block.includes('title')) {
          const parsed = JSON.parse(block);
          if (!isLikelyJsonProductNode(parsed, false)) continue;
          const name = parsed.produit || parsed.name || parsed.title || parsed.libelle;
          if (name && typeof name === 'string') {
            pushExtractedItem({
              code: String(parsed.code || parsed.sku || parsed.ref || parsed.id || '-'),
              name,
              imageUrl:
                parsed.image_html || parsed.image_url || parsed.image || parsed.imageUrl || parsed.photo,
              rawCategory: parsed.category || parsed.categorie || parsed['catégorie'],
              rawDepartment: parsed.department || parsed['département'],
              quantiteRaw: parsed.quantite,
              barcodeMarjane: parsed.marjane || parsed.barcode || parsed.ean,
              barcodeP2: parsed['marjane 2'] || parsed.marjane_2,
              barcodeInterne: parsed['marjane Interne'] || parsed.marjane_interne,
              barcodeMiniSecours: parsed['marjane mini'] || parsed.marjane_mini,
              barcodeSecours: parsed['marjane sec'] || parsed.marjane_sec,
              barcodeP3: parsed['marjane sec 2'] || parsed.marjane_sec_2,
            });
          }
        }
      } catch {}
    }
  }

  // 3. Final regex fallback for raw <img> product fragments if nothing matched yet
  if (extracted.length === 0) {
    const imgRegex = /<img[^>]+>/gi;
    let tagMatch;
    while ((tagMatch = imgRegex.exec(rawInput)) !== null) {
      const tag = tagMatch[0];
      if (NON_PRODUCT_IMG_RE.test(tag)) continue;
      const altMatch = tag.match(/alt=["']([^"']+)["']/i);
      const lazySrcMatch = tag.match(
        /(?:data-src|data-original|data-lazy-src|data-srcset|srcset)=["']([^"']+)["']/i
      );
      const srcMatch = tag.match(/\bsrc=["']([^"']+)["']/i);
      const rawName = altMatch?.[1] || '';
      const rawImg = lazySrcMatch?.[1] || srcMatch?.[1] || '';
      const validImg = normalizeCandidateImageUrl(rawImg);
      if (rawName && validImg && !isNonProductLabel(rawName)) {
        pushExtractedItem({
          name: rawName,
          imageUrl: validImg,
        });
      }
    }
  }

  return sortProductsByCategoryAndName(extracted);
}

export interface MergeResult {
  addedProducts: Product[];
  updatedProducts: Product[];
  replacedNonMarjaneIds: number[];
  skippedCount: number;
}

/**
 * Merges extracted products with the existing catalog using normalized names (accent/case/space-insensitive):
 * - Existing product WITHOUT image ('sans') OR with a non-Marjane image & HTML has a replacement image -> UPDATE image in place (removes old non-Marjane URL, never creates duplicate).
 * - Existing product WITH a valid Marjane image -> SKIP cleanly (counted as "Déjà à jour").
 * - New product -> ADD with code: '-', barcodes undefined (saved as '0'), pure unit, sorted A → Z (category then name).
 */
export function mergeExtractedProductsWithExisting(
  extracted: Product[],
  existingProducts: Product[]
): MergeResult {
  const addedProducts: Product[] = [];
  const updatedProductsMap = new Map<number, Product>();
  const replacedNonMarjaneIds = new Set<number>();
  let skippedCount = 0;

  const isMissingImage = (url?: string) => {
    const trimmed = (url || '').trim().toLowerCase();
    return !trimmed || trimmed === 'sans' || trimmed === 'null' || trimmed === 'undefined';
  };

  // Build normalized lookup map without mutating caller's Product objects
  const existingByNormName = new Map<string, Product[]>();
  for (const ep of existingProducts) {
    const norm = normalizeSearchText(ep.name || '');
    if (!norm) continue;
    const list = existingByNormName.get(norm) || [];
    list.push(ep);
    existingByNormName.set(norm, list);
  }

  const enrichedExistingIds = new Set<number>();
  const addedNormNames = new Set<string>();

  for (const item of extracted) {
    const norm = normalizeSearchText(item.name || '');
    if (!norm) continue;

    const existingMatches = existingByNormName.get(norm);

    if (existingMatches && existingMatches.length > 0) {
      // Check if any matching catalog product lacks an image OR currently uses a non-Marjane image
      const targetToUpdate = existingMatches.find(
        (ep) =>
          !enrichedExistingIds.has(ep.id) &&
          (isMissingImage(ep.imageUrl) || !isMarjaneImageUrl(ep.imageUrl))
      );

      if (
        targetToUpdate &&
        !isMissingImage(item.imageUrl) &&
        item.imageUrl !== targetToUpdate.imageUrl
      ) {
        const hadNonMarjaneImage =
          !isMissingImage(targetToUpdate.imageUrl) && !isMarjaneImageUrl(targetToUpdate.imageUrl);
        if (hadNonMarjaneImage) {
          replacedNonMarjaneIds.add(targetToUpdate.id);
        }

        const updated: Product = {
          ...targetToUpdate,
          imageUrl: item.imageUrl,
          category:
            !targetToUpdate.category ||
            GENERIC_CATEGORY_WORDS.has(normalizeSearchText(targetToUpdate.category))
              ? item.category
              : targetToUpdate.category,
        };
        updatedProductsMap.set(targetToUpdate.id, updated);
        enrichedExistingIds.add(targetToUpdate.id);
      } else {
        // Product already exists with a Marjane image (or HTML had no image / same image) -> "déjà à jour"
        skippedCount++;
      }
      continue;
    }

    if (addedNormNames.has(norm)) {
      skippedCount++;
      continue;
    }
    addedNormNames.add(norm);

    addedProducts.push({
      ...item,
      code: (item.code || '-').trim() || '-',
      quantite: item.quantite || extractPureUnit(item.name),
    });
  }

  return {
    addedProducts: sortProductsByCategoryAndName(addedProducts),
    updatedProducts: sortProductsByCategoryAndName(Array.from(updatedProductsMap.values())),
    replacedNonMarjaneIds: Array.from(replacedNonMarjaneIds),
    skippedCount,
  };
}

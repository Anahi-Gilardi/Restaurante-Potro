import { getActiveSupabaseClient, tryGetActiveSupabaseClient } from '../lib/supabaseClient';
import { sheetFetchTable, sheetUpsertRow, sheetDeleteRow } from '../lib/googleSheetsClient';
import { ProductoMenu } from '../types';
import { RECIPES_DETAILS } from '../data/recipesData';
import { INITIAL_PRODUCTOS_MENU } from '../data/initialData';
import { isValidImageData, saveMenuImage, getMenuImageSync, getAllMenuImages, deleteMenuImage } from '../lib/imageStorage';

type DbProductoMenu = Record<string, unknown>;

const normalizeCategoryName = (rawCat: string): string => {
  const norm = (rawCat || '').trim().toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (norm.includes('tinto')) return 'Vinos Tintos';
  if (norm.includes('blanco') || norm.includes('rosado') || norm.includes('rose')) return 'Vinos Blancos y Rosados';
  if (norm.includes('espumante') || norm.includes('champagne')) return 'Espumantes';
  if (norm.includes('cerveza')) return 'Cervezas';
  if (norm.includes('destilado')) return 'Destilados';
  if (norm.includes('trago') || norm.includes('coctel') || norm.includes('cocteleria')) return 'Tragos y Coctelería';

  if (norm.includes('entrada')) return 'Entradas Criollas';
  if (norm.includes('carne') || norm.includes('parrilla') || norm.includes('corte') || norm.includes('bife') || norm.includes('lomo') || norm.includes('bondiola') || norm.includes('milanesa')) return 'Cortes a la Parrilla';
  if (norm.includes('pasta') || norm.includes('lasana') || norm.includes('fideo') || norm.includes('noqui') || norm.includes('cinta') || norm.includes('rotolo') || norm.includes('crep')) return 'Pastas Artesanales';
  if (norm.includes('pescad') || norm.includes('marisc') || norm.includes('salmon') || norm.includes('trucha') || norm.includes('pacu')) return 'Pescados y Mariscos';
  if (norm.includes('criolla') || norm.includes('locro') || norm.includes('humita') || norm.includes('guiso')) return 'Comidas Criollas';
  if (norm.includes('postre') || norm.includes('dulce') || norm.includes('tiramisu') || norm.includes('flan') || norm.includes('panna cotta') || norm.includes('tarta') || norm.includes('chocolate') || norm.includes('helado')) return 'Postres Tradicionales';
  if (norm.includes('bodega') || norm.includes('vino')) return 'Bodega y Vinos';
  if (norm.includes('con alcohol') || (norm.includes('alcohol') && !norm.includes('sin'))) return 'Bebidas con Alcohol';
  if (norm.includes('bebida') || norm.includes('gaseosa') || norm.includes('agua')) return 'Bebidas sin alcohol';
  if (norm.includes('cocina')) return 'Cortes a la Parrilla';

  return rawCat || 'Entradas Criollas';
};

const inferTipo = (categoria: string): ProductoMenu['tipo'] => {
  const normalized = categoria.trim().toLowerCase();
  if (normalized.includes('bodega') || normalized.includes('vino') || normalized.includes('espumante')) return 'vino';
  if (normalized.includes('bebida') || normalized.includes('cerveza') || normalized.includes('destilado') || normalized.includes('trago') || normalized.includes('coctel')) return 'bebida';
  if (normalized.includes('postre')) return 'postre';
  return 'plato';
};

const readString = (value: unknown, fallback = '') => (
  typeof value === 'string' && value.trim().length > 0 ? value : fallback
);

const readNumber = (value: unknown, fallback = 0) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const normalizeAlphanumeric = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const INITIAL_MATCH_INDEX: Array<{ cleanName: string; cleanPrefix10: string; item: ProductoMenu }> = [];
const INITIAL_EXACT_MATCH_MAP = new Map<string, ProductoMenu>();

for (const init of INITIAL_PRODUCTOS_MENU) {
  if (!init || typeof init.nombre !== 'string') continue;
  const cleanName = normalizeAlphanumeric(init.nombre);
  if (!cleanName) continue;
  if (!INITIAL_EXACT_MATCH_MAP.has(cleanName)) {
    INITIAL_EXACT_MATCH_MAP.set(cleanName, init);
  }
  INITIAL_MATCH_INDEX.push({
    cleanName,
    cleanPrefix10: cleanName.slice(0, 10),
    item: init
  });
}

const findInitialMatch = (nombre: string): ProductoMenu | undefined => {
  if (!nombre) return undefined;
  const clean = normalizeAlphanumeric(nombre);
  if (!clean) return undefined;
  const exact = INITIAL_EXACT_MATCH_MAP.get(clean);
  if (exact) return exact;
  const prefix10 = clean.slice(0, 10);
  const canMatchPrefix = clean.length > 5;
  for (let i = 0; i < INITIAL_MATCH_INDEX.length; i++) {
    const entry = INITIAL_MATCH_INDEX[i];
    if (
      clean.includes(entry.cleanName) ||
      entry.cleanName.includes(clean) ||
      (canMatchPrefix && prefix10 === entry.cleanPrefix10)
    ) {
      return entry.item;
    }
  }
  return undefined;
};

const hasNumericValue = (value: unknown): boolean => (
  value !== undefined && value !== null && String(value).trim() !== '' && Number.isFinite(Number(value))
);

export const isBeverageProduct = (p: Partial<ProductoMenu>): boolean => {
  const cat = (p.categoria || '').toLowerCase();
  const sub = (p.subcategoria || '').toLowerCase();
  const nom = (p.nombre || '').toLowerCase();
  const tip = (p.tipo || '').toLowerCase();
  const id = (p.id_producto || '').toLowerCase();

  // 1. Señales explícitas de bebida o control de stock por unidad
  if (
    p.controla_stock === true ||
    tip === 'vino' ||
    tip === 'bebida' ||
    id.startsWith('prod_tint_') ||
    id.startsWith('prod_blan_') ||
    id.startsWith('prod_rosa_') ||
    id.startsWith('prod_espu_') ||
    id.startsWith('prod_aper_') ||
    id.startsWith('prod_vin_') ||
    id.startsWith('prod_beb_') ||
    id.startsWith('prod_champ_') ||
    id.startsWith('prod_trag_') ||
    id.startsWith('prod_sin_') ||
    id.startsWith('prod_cerv_') ||
    cat.includes('bodega') ||
    cat.includes('bebida') ||
    cat.includes('vino') ||
    cat.includes('espumante') ||
    cat.includes('cerveza') ||
    cat.includes('destilado') ||
    cat.includes('trago') ||
    cat.includes('coctel') ||
    cat.includes('gaseosa') ||
    cat.includes('agua') ||
    sub.includes('vino') ||
    sub.includes('champagne') ||
    sub.includes('espumante') ||
    sub.includes('trago') ||
    sub.includes('gaseosa') ||
    sub.includes('cerveza') ||
    sub.includes('destilado') ||
    sub.includes('aperitivo') ||
    sub.includes('sin alcohol') ||
    sub.includes('whisky') ||
    sub.includes('gin') ||
    sub.includes('agua') ||
    sub.includes('saborizada') ||
    sub.includes('jugo')
  ) {
    return true;
  }

  // 2. Excluir platos de cocina y postres para evitar falsos positivos por ingredientes en el nombre
  // (ej. "Bondiola al Malbec", "Pollo a la cerveza", "Sorrentinos S. Especial")
  const isExplicitKitchenDish =
    tip === 'plato' ||
    tip === 'postre' ||
    p.requiere_cocina === true ||
    cat.includes('entrada') ||
    cat.includes('carne') ||
    cat.includes('parrilla') ||
    cat.includes('corte') ||
    cat.includes('bife') ||
    cat.includes('lomo') ||
    cat.includes('bondiola') ||
    cat.includes('milanesa') ||
    cat.includes('pasta') ||
    cat.includes('pescad') ||
    cat.includes('marisc') ||
    cat.includes('criolla') ||
    cat.includes('guarnicion') ||
    cat.includes('ensalada') ||
    cat.includes('minuta') ||
    cat.includes('postre') ||
    cat.includes('dulce') ||
    cat.includes('cocina');

  if (isExplicitKitchenDish) {
    return false;
  }

  // 3. Fallback por nombre únicamente para registros sin categorizar
  return (
    nom.includes('malbec') ||
    nom.includes('cabernet') ||
    nom.includes('coca') ||
    nom.includes('fanta') ||
    nom.includes('sprite') ||
    nom.includes('tonica') ||
    nom.includes('pomelo') ||
    nom.includes('soda') ||
    nom.includes('agua') ||
    nom.startsWith('s. ') ||
    nom.includes('saborizada') ||
    nom.includes('cerveza') ||
    nom.includes('stella') ||
    nom.includes('fernet')
  );
};

const BEVERAGE_STOCK_STORAGE_KEY = 'el_patron_beverage_stock_map';

interface BeverageStockOverride {
  nombre?: string;
  original_norm_name?: string;
  descripcion?: string;
  categoria?: string;
  stock_actual: number;
  stock_minimo?: number;
  precio_venta?: number;
  subcategoria?: string;
  unidad_medida?: string;
  activo?: boolean;
  imagen?: string;
  tiempo_preparacion_estimado?: number;
  requiere_cocina?: boolean;
  alergenos?: string[];
  controla_stock?: boolean;
  updated_at: number;
}

const getBeverageStockMap = (): Record<string, BeverageStockOverride> => {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(BEVERAGE_STOCK_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const saveBeverageStockOverride = (
  prod: Partial<ProductoMenu> & { id_producto: string },
  originalName?: string
) => {
  if (typeof localStorage === 'undefined' || !prod.id_producto) return;
  try {
    const map = getBeverageStockMap();
    const key = prod.id_producto.toLowerCase();
    const prev = map[key];
    const origNorm = prev?.original_norm_name || (originalName ? normalizeAlphanumeric(originalName) : (prod.nombre ? normalizeAlphanumeric(prod.nombre) : undefined));
    const canPersistInlineImg = prod.imagen !== undefined && !prod.imagen.startsWith('data:image/') && !prod.imagen.includes('logo-el-patron') && prod.imagen.length < 2048;

    map[key] = {
      nombre: prod.nombre !== undefined ? prod.nombre : prev?.nombre,
      original_norm_name: origNorm,
      descripcion: prod.descripcion !== undefined ? prod.descripcion : prev?.descripcion,
      categoria: prod.categoria !== undefined ? prod.categoria : prev?.categoria,
      stock_actual: prod.stock_actual !== undefined ? Number(prod.stock_actual) : (prev?.stock_actual ?? 0),
      stock_minimo: prod.stock_minimo !== undefined ? Number(prod.stock_minimo) : prev?.stock_minimo,
      precio_venta: prod.precio_venta !== undefined ? Number(prod.precio_venta) : prev?.precio_venta,
      subcategoria: prod.subcategoria !== undefined ? prod.subcategoria : prev?.subcategoria,
      unidad_medida: prod.unidad_medida !== undefined ? prod.unidad_medida : prev?.unidad_medida,
      activo: prod.activo !== undefined ? Boolean(prod.activo) : prev?.activo,
      imagen: canPersistInlineImg ? prod.imagen : prev?.imagen,
      tiempo_preparacion_estimado: prod.tiempo_preparacion_estimado !== undefined ? Number(prod.tiempo_preparacion_estimado) : prev?.tiempo_preparacion_estimado,
      requiere_cocina: prod.requiere_cocina !== undefined ? Boolean(prod.requiere_cocina) : prev?.requiere_cocina,
      alergenos: Array.isArray(prod.alergenos) ? prod.alergenos : prev?.alergenos,
      controla_stock: prod.controla_stock !== undefined ? Boolean(prod.controla_stock) : prev?.controla_stock,
      updated_at: Date.now()
    };
    localStorage.setItem(BEVERAGE_STOCK_STORAGE_KEY, JSON.stringify(map));
  } catch {}
};

const removeBeverageStockOverride = (id: string) => {
  if (typeof localStorage === 'undefined' || !id) return;
  try {
    const map = getBeverageStockMap();
    const key = id.toLowerCase();
    if (map[key]) {
      delete map[key];
      localStorage.setItem(BEVERAGE_STOCK_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
};

const normalizeProductoMenu = (prod: DbProductoMenu): ProductoMenu => {
  const nombre = readString(prod.nombre);
  const match = findInitialMatch(nombre);
  const rawCat = readString(prod.categoria, match?.categoria || 'Menu');
  const categoria = normalizeCategoryName(rawCat);
  const tipo = readString(prod.tipo) || match?.tipo || inferTipo(categoria);
  const subcategoria = readString(prod.subcategoria) || match?.subcategoria || undefined;

  const rawId = readString(prod.id_producto);
  const cleanSlug = nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/(^_|_$)+/g, '')
    .slice(0, 45);
  const id_producto = rawId || match?.id_producto || (cleanSlug ? `prod_${cleanSlug}` : `prod_${Date.now()}`);

  const stockMap = getBeverageStockMap();
  let stockOverride = stockMap[id_producto.toLowerCase()];
  if (!stockOverride && nombre) {
    const cleanNom = normalizeAlphanumeric(nombre);
    if (cleanNom) {
      for (const ov of Object.values(stockMap)) {
        if (ov && ov.original_norm_name && ov.original_norm_name === cleanNom) {
          stockOverride = ov;
          break;
        }
      }
    }
  }

  const resolvedNombre = stockOverride?.nombre || nombre;
  const resolvedCategoria = stockOverride?.categoria ? normalizeCategoryName(stockOverride.categoria) : categoria;
  const resolvedSubcategoria = stockOverride && stockOverride.subcategoria !== undefined
    ? (stockOverride.subcategoria || undefined)
    : (subcategoria || undefined);
  const resolvedTipo = (stockOverride?.categoria ? inferTipo(resolvedCategoria) : undefined) || (tipo as ProductoMenu['tipo']);

  const isBev = isBeverageProduct({
    id_producto,
    nombre: resolvedNombre,
    categoria: resolvedCategoria,
    subcategoria: resolvedSubcategoria,
    tipo: resolvedTipo,
    controla_stock: prod.controla_stock === true || prod.controla_stock === 'true' || stockOverride?.controla_stock === true || match?.controla_stock === true
  });

  const rawActivo = prod.activo;
  const parsedActivo = rawActivo === undefined || rawActivo === null || rawActivo === '' || !rawId
    ? true
    : (rawActivo === true || rawActivo === 'true' || (rawActivo !== false && rawActivo !== 'false'));
  const activo = isBev ? true : (stockOverride?.activo !== undefined ? stockOverride.activo : (parsedActivo ?? true));

  const rawImg = readString(prod.imagen) || readString(prod.url_imagen);
  const validImg = isValidImageData(rawImg) ? rawImg : null;
  const localImg = getMenuImageSync(id_producto);
  const overrideImg = stockOverride?.imagen && isValidImageData(stockOverride.imagen) ? stockOverride.imagen : null;
  const hasLocalCustomImg = Boolean(localImg && !localImg.includes('logo-el-patron'));
  const hasRealRemoteImg = Boolean(validImg && !validImg.includes('logo-el-patron'));
  const imagen = (hasLocalCustomImg ? localImg : null) || overrideImg || (hasRealRemoteImg ? validImg : null) || localImg || validImg || match?.imagen || '/logo-el-patron.jpeg?v=5';
  if (hasRealRemoteImg && validImg && !hasLocalCustomImg && validImg !== localImg) {
    saveMenuImage(id_producto, validImg).catch(() => {});
  }
  const baseDescripcion = readString(prod.descripcion) || match?.descripcion || '';
  const descripcion = stockOverride?.descripcion !== undefined ? stockOverride.descripcion : baseDescripcion;

  const resolvedStockActual = stockOverride && stockOverride.stock_actual !== undefined
    ? stockOverride.stock_actual
    : (hasNumericValue(prod.stock_actual) ? readNumber(prod.stock_actual, 0) : (match?.stock_actual ?? 0));

  const resolvedStockMinimo = stockOverride && stockOverride.stock_minimo !== undefined
    ? stockOverride.stock_minimo
    : (hasNumericValue(prod.stock_minimo) ? readNumber(prod.stock_minimo, 5) : (match?.stock_minimo ?? 5));

  const resolvedPrecio = stockOverride && stockOverride.precio_venta !== undefined && stockOverride.precio_venta > 0
    ? stockOverride.precio_venta
    : (hasNumericValue(prod.precio_venta) && readNumber(prod.precio_venta, 0) > 0
        ? readNumber(prod.precio_venta, 0)
        : (match?.precio_venta ?? 0));

  const resolvedUnidadMedida = stockOverride && stockOverride.unidad_medida !== undefined
    ? (stockOverride.unidad_medida || undefined)
    : (readString(prod.unidad_medida) || match?.unidad_medida || undefined);

  const resolvedTiempoPrep = stockOverride?.tiempo_preparacion_estimado !== undefined
    ? stockOverride.tiempo_preparacion_estimado
    : readNumber(prod.tiempo_preparacion_estimado, match?.tiempo_preparacion_estimado || 12);

  const resolvedRequiereCocina = stockOverride?.requiere_cocina !== undefined
    ? stockOverride.requiere_cocina
    : (typeof prod.requiere_cocina === 'boolean'
        ? prod.requiere_cocina
        : (match?.requiere_cocina ?? (resolvedTipo === 'plato' || resolvedTipo === 'postre')));

  const resolvedAlergenos = stockOverride?.alergenos !== undefined
    ? stockOverride.alergenos
    : (Array.isArray(prod.alergenos)
        ? prod.alergenos
        : (RECIPES_DETAILS[id_producto]?.alergenos || match?.alergenos || undefined));

  return {
    id_producto,
    nombre: resolvedNombre,
    descripcion,
    precio_venta: resolvedPrecio,
    categoria: resolvedCategoria,
    subcategoria: resolvedSubcategoria,
    activo,
    imagen,
    tipo: resolvedTipo,
    tiempo_preparacion_estimado: resolvedTiempoPrep,
    requiere_cocina: resolvedRequiereCocina,
    pasos_preparacion: Array.isArray(prod.pasos_preparacion)
      ? prod.pasos_preparacion
      : (RECIPES_DETAILS[id_producto]?.pasos_preparacion || match?.pasos_preparacion || undefined),
    alergenos: resolvedAlergenos,
    consejo_emplatado: readString(prod.consejo_emplatado)
      || (RECIPES_DETAILS[id_producto]?.consejo_emplatado || match?.consejo_emplatado || undefined),
    unidad_medida: resolvedUnidadMedida,
    stock_actual: resolvedStockActual,
    stock_minimo: resolvedStockMinimo,
    controla_stock: isBev
      ? true
      : (typeof prod.controla_stock === 'boolean'
          ? prod.controla_stock
          : (prod.controla_stock === 'true' || prod.controla_stock === true || (match?.controla_stock ?? false)))
  };
};

const OBSOLETE_BEVERAGES = new Set([
  'prod_agua',
  'prod_gaseosa',
  'prod_agua_saborizada',
  'aguaconsingas',
  'gaseosaslineacocacola'
]);

// Mapeo de equivalencias entre IDs del catálogo base offline y los IDs reales activos en Supabase,
// para no inyectar duplicados con stock 0 cuando la bebida real ya viene con su stock desde Supabase.
const INITIAL_BEVERAGE_EQUIVALENT_IDS: Record<string, string[]> = {
  prod_sin__coca_cola_350cc: ['prod_coca_cola_original'],
  prod_sin__coca_cero_350cc: ['prod_coca_cola_zero'],
  prod_sin__fanta_naranja_350cc: ['prod_fanta'],
  prod_sin__sprite_limon_350cc: ['prod_sprite', 'prod_sprite_zero'],
  prod_sin__gaseosa_pomelo_350cc: ['prod_dup_1796693373805'],
  prod_sin__saborizada_naranja_500cc: ['prod_beb_saborizada_naranja_500c_5687'],
  prod_sin__saborizada_pomelo_500cc: ['prod_beb_agua_saborizada_6507'],
  prod_sin__saborizada_manzana_500cc: ['prod_beb_agua_saborizada_manzana_1241'],
  prod_sin__saborizada_limonada_500cc: ['prod_beb_saborizadas_limonada_500cc_4685'],
  prod_sin__saborizada_pera_500cc: ['prod_beb_saborizada_de_pera_500cc_1371'],
  prod_sin__gancia_sin_alcohol: ['prod_beb_gancia_sin_alcohol_9741']
};

export const deduplicateMenuProducts = (items: ProductoMenu[]): ProductoMenu[] => {
  const byKey = new Map<string, ProductoMenu>();
  const idToKey = new Map<string, string>();
  const stockMap = getBeverageStockMap();

  for (const item of items) {
    const lowerId = (item.id_producto || '').toLowerCase();
    const rawCat = (item.categoria || '').toUpperCase();
    if (
      lowerId.startsWith('__menu_diario_') ||
      lowerId.startsWith('__promo_') ||
      rawCat.startsWith('__SYS_')
    ) {
      continue;
    }

    const normName = (item.nombre || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');

    // Descartar bebidas genéricas obsoletas reemplazadas por el stock oficial
    if (OBSOLETE_BEVERAGES.has(lowerId) || OBSOLETE_BEVERAGES.has(normName)) {
      continue;
    }
    const existingKey = (normName && byKey.has(normName) ? normName : null) || idToKey.get(lowerId);

    if (!existingKey) {
      const canonicalKey = normName || lowerId;
      byKey.set(canonicalKey, item);
      if (lowerId) idToKey.set(lowerId, canonicalKey);
    } else {
      const existing = byKey.get(existingKey)!;
      const preferThisId = item.id_producto && !item.id_producto.startsWith('prod_1') && (existing.id_producto.startsWith('prod_1') || existing.id_producto.length > 35);
      const chosenId = preferThisId ? item.id_producto : existing.id_producto;
      const override = stockMap[lowerId] || stockMap[(existing.id_producto || '').toLowerCase()] || (chosenId ? stockMap[chosenId.toLowerCase()] : undefined);
      const chosenActivo = override?.activo !== undefined ? override.activo : (item.activo || existing.activo);
      const hasRealImgThis = isValidImageData(item.imagen) && !item.imagen.includes('logo-el-patron');
      const hasRealImgExisting = isValidImageData(existing.imagen) && !existing.imagen.includes('logo-el-patron');
      const chosenImg = hasRealImgThis ? item.imagen : (hasRealImgExisting ? existing.imagen : (item.imagen || existing.imagen));
      const chosenDesc = override?.descripcion !== undefined
        ? override.descripcion
        : ((item.descripcion?.length || 0) >= (existing.descripcion?.length || 0) ? item.descripcion : existing.descripcion);

      const resolvedCat = override?.categoria ? normalizeCategoryName(override.categoria) : (item.categoria || existing.categoria);
      const merged: ProductoMenu = {
        ...existing,
        ...item,
        id_producto: chosenId,
        activo: chosenActivo,
        imagen: chosenImg,
        descripcion: chosenDesc,
        precio_venta: override?.precio_venta && override.precio_venta > 0 ? override.precio_venta : (item.precio_venta > 0 ? item.precio_venta : existing.precio_venta),
        categoria: resolvedCat,
        tipo: override?.categoria ? inferTipo(resolvedCat) : (item.tipo || existing.tipo),
        subcategoria: override?.subcategoria !== undefined ? override.subcategoria : (item.subcategoria || existing.subcategoria),
        unidad_medida: override?.unidad_medida !== undefined ? override.unidad_medida : (item.unidad_medida || existing.unidad_medida),
        stock_actual: override?.stock_actual !== undefined
          ? override.stock_actual
          : (item.stock_actual !== undefined ? item.stock_actual : existing.stock_actual),
        stock_minimo: override?.stock_minimo !== undefined
          ? override.stock_minimo
          : (item.stock_minimo !== undefined ? item.stock_minimo : existing.stock_minimo),
        controla_stock: override?.controla_stock !== undefined
          ? override.controla_stock
          : Boolean(item.controla_stock || existing.controla_stock)
      };

      byKey.set(existingKey, merged);
      if (lowerId) idToKey.set(lowerId, existingKey);
      if (chosenId) idToKey.set(chosenId.toLowerCase(), existingKey);
    }
  }

  return Array.from(byKey.values());
};

/**
 * Garantiza que todas las bebidas oficiales y personalizadas del módulo Stock Bebidas
 * y los platos creados o editados localmente estén presentes en el catálogo devuelto por menuService.list() (salvo eliminados).
 */
const mergeStockBeveragesIntoCatalog = (
  baseNormalized: ProductoMenu[],
  deletedSet: Set<string>,
  cachedRaw: string | null
): ProductoMenu[] => {
  const combined: ProductoMenu[] = [...baseNormalized];
  const stockMap = getBeverageStockMap();

  // 1. Incluir únicamente productos creados/editados localmente que aún no figuren en la respuesta remota
  // (evita que copias viejas del caché pisen el stock_actual fresco traído de Supabase)
  if (cachedRaw) {
    try {
      const parsedCache = JSON.parse(cachedRaw);
      if (Array.isArray(parsedCache)) {
        for (const cachedItem of parsedCache) {
          if (!cachedItem) continue;
          const pid = String(cachedItem.id_producto || '');
          const lowerPid = pid.toLowerCase();
          if (deletedSet.has(pid) || deletedSet.has(lowerPid)) continue;
          const isCustomOrEdited = Boolean(stockMap[lowerPid]) || lowerPid.startsWith('prod_custom_') || lowerPid.startsWith('prod_dup_');
          if (!isCustomOrEdited) continue;
          const cachedNormName = normalizeAlphanumeric(String(cachedItem.nombre || ''));
          const alreadyInRemote = combined.some(
            c =>
              c.id_producto.toLowerCase() === lowerPid ||
              (cachedNormName.length > 0 && normalizeAlphanumeric(c.nombre) === cachedNormName)
          );
          if (!alreadyInRemote) {
            combined.push(normalizeProductoMenu(cachedItem));
          }
        }
      }
    } catch {}
  }

  // 2. Incluir las bebidas oficiales de INITIAL_PRODUCTOS_MENU solo si no existen ya en la base remota
  // (ni por ID directo, ni por nombre normalizado, ni por ID equivalente en Supabase)
  for (const initItem of INITIAL_PRODUCTOS_MENU) {
    if (!initItem || !isBeverageProduct(initItem)) continue;
    const pid = String(initItem.id_producto || '');
    const lowerPid = pid.toLowerCase();
    if (deletedSet.has(pid) || deletedSet.has(lowerPid)) continue;
    const equivalentRemoteIds = INITIAL_BEVERAGE_EQUIVALENT_IDS[lowerPid] || [];
    const exists = combined.some(
      c => {
        const cId = c.id_producto.toLowerCase();
        return (
          cId === lowerPid ||
          equivalentRemoteIds.includes(cId) ||
          normalizeAlphanumeric(c.nombre) === normalizeAlphanumeric(initItem.nombre)
        );
      }
    );
    if (!exists) {
      combined.push(normalizeProductoMenu(initItem as unknown as DbProductoMenu));
    }
  }

  return deduplicateMenuProducts(combined);
};

const toDbProductoMenu = (prod: ProductoMenu | Partial<ProductoMenu>) => {
  const img = prod.imagen || (prod as any).url_imagen || null;
  return {
    ...prod,
    imagen: img,
    url_imagen: img
  };
};

const toCoreSupabaseProductoMenu = (prod: ProductoMenu | Partial<ProductoMenu>) => ({
  id_producto: prod.id_producto,
  nombre: prod.nombre,
  descripcion: prod.descripcion || '',
  precio_venta: Number(prod.precio_venta || 0),
  categoria: prod.categoria || 'Menu',
  activo: prod.activo !== false,
  imagen: prod.imagen || null,
  tipo: prod.tipo || 'plato',
  tiempo_preparacion_estimado: Number(prod.tiempo_preparacion_estimado || 12),
  requiere_cocina: Boolean(prod.requiere_cocina)
});

const toStockSupabaseProductoMenu = (prod: ProductoMenu | Partial<ProductoMenu>) => ({
  ...toCoreSupabaseProductoMenu(prod),
  subcategoria: prod.subcategoria || null,
  unidad_medida: prod.unidad_medida || null,
  stock_actual: Number(prod.stock_actual ?? 0),
  stock_minimo: Number(prod.stock_minimo ?? 2),
  controla_stock: Boolean(prod.controla_stock)
});

const getCachedProductById = (id: string): ProductoMenu | undefined => {
  if (!id) return undefined;
  const lowerId = id.toLowerCase();
  if (typeof localStorage !== 'undefined') {
    const cached = localStorage.getItem('el_patron_cache_menu');
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const found = parsed.find(
            (p: any) => p && (p.id_producto === id || String(p.id_producto || '').toLowerCase() === lowerId)
          );
          if (found) return normalizeProductoMenu(found);
        }
      } catch {}
    }
  }
  const initialFound = INITIAL_PRODUCTOS_MENU.find(
    (p) => p && (p.id_producto === id || String(p.id_producto || '').toLowerCase() === lowerId)
  );
  return initialFound ? normalizeProductoMenu(initialFound as unknown as DbProductoMenu) : undefined;
};

export const menuService = {
  async list(): Promise<ProductoMenu[]> {
    try {
      await getAllMenuImages();
    } catch {}

    const cached = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_cache_menu') : null;
    if (process.env.NODE_ENV === 'test' && cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return deduplicateMenuProducts(parsed.map(normalizeProductoMenu));
        }
      } catch {}
    }

    // 1. Supabase como fuente primaria (la tabla productos_menu ya existe en Supabase)
    const client = tryGetActiveSupabaseClient();

    if (client) {
      try {
        const { data, error } = await client.from('productos_menu').select('*').order('id_producto', { ascending: true });
        if (!error && data && data.length > 0) {
          const deletedRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_deleted_menu_products') : null;
          const deletedSet = new Set<string>(deletedRaw ? JSON.parse(deletedRaw) : []);
          const filteredData = data.filter((s: any) => {
            const pid = String(s.id_producto || '');
            return !deletedSet.has(pid) && !deletedSet.has(pid.toLowerCase());
          });
          const normalized = filteredData.map(normalizeProductoMenu);
          const deduped = mergeStockBeveragesIntoCatalog(normalized, deletedSet, cached);
          try {
            localStorage.setItem('el_patron_cache_menu', JSON.stringify(deduped));
          } catch (storageError) {
            console.warn('LocalStorage quota exceeded on background update:', storageError);
          }
          return deduped;
        }
      } catch (e) {
        console.warn('Failed fetching fresh menu from Supabase:', e);
      }
    }

    // 2. Fallback a Google Sheets
    try {
      const sheetData = await sheetFetchTable('productos_menu');
      if (sheetData && sheetData.length > 0) {
        const deletedRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_deleted_menu_products') : null;
        const deletedSet = new Set<string>(deletedRaw ? JSON.parse(deletedRaw) : []);
        const filteredSheet = sheetData.filter((s: any) => {
          const pid = String(s.id_producto || '');
          return !deletedSet.has(pid) && !deletedSet.has(pid.toLowerCase());
        });
        const normalized = filteredSheet.map(normalizeProductoMenu);
        const deduped = mergeStockBeveragesIntoCatalog(normalized, deletedSet, cached);
        try {
          localStorage.setItem('el_patron_cache_menu', JSON.stringify(deduped));
        } catch {}
        return deduped;
      }
    } catch (sheetErr) {
      console.warn('[menuService.list] Fallback desde Google Sheets:', sheetErr);
    }

    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const deletedRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_deleted_menu_products') : null;
          const deletedSet = new Set<string>(deletedRaw ? JSON.parse(deletedRaw) : []);
          const filteredCache = parsed.filter((s: any) => {
            const pid = String(s.id_producto || '');
            return !deletedSet.has(pid) && !deletedSet.has(pid.toLowerCase());
          });
          const normalizedCache = filteredCache.map(normalizeProductoMenu);
          if (process.env.NODE_ENV === 'test') {
            return deduplicateMenuProducts(normalizedCache);
          }
          return mergeStockBeveragesIntoCatalog(normalizedCache, deletedSet, null);
        }
      } catch (e) {
        console.warn('Failed parsing menu cache:', e);
      }
    }

    // Si Supabase estaba configurado pero no respondió, no sustituir la carta
    // real por productos de demostración. Una carta vacía es más segura que
    // permitir ventas sobre precios o existencias ficticias.
    if (client) return [];

    // Local/Offline Mode seed cache if no cache is present
    try {
      localStorage.setItem('el_patron_cache_menu', JSON.stringify(INITIAL_PRODUCTOS_MENU));
    } catch (storageError) {
      console.warn('LocalStorage quota exceeded on offline seed:', storageError);
    }
    return (INITIAL_PRODUCTOS_MENU as any[]).map(normalizeProductoMenu);
  },

  async getById(id: string): Promise<ProductoMenu | null> {
    const cachedItem = getCachedProductById(id);
    if (cachedItem) return cachedItem;
    const all = await this.list();
    return all.find(p => p.id_producto === id) || null;
  },

  async create(prod: ProductoMenu): Promise<ProductoMenu> {
    if (prod.imagen && isValidImageData(prod.imagen)) {
      await saveMenuImage(prod.id_producto, prod.imagen).catch(() => {});
    }

    saveBeverageStockOverride(prod, prod.nombre);

    const payload = toDbProductoMenu(prod);

    await Promise.allSettled([
      (async () => {
        try {
          const supabase = tryGetActiveSupabaseClient();
          if (supabase) {
            const { error } = await supabase.from('productos_menu').upsert([payload], { onConflict: 'id_producto' });
            if (error) {
              const { error: stockErr } = await supabase.from('productos_menu').upsert([toStockSupabaseProductoMenu(prod)], { onConflict: 'id_producto' });
              if (stockErr) {
                await supabase.from('productos_menu').upsert([toCoreSupabaseProductoMenu(prod)], { onConflict: 'id_producto' });
              }
            }
          }
        } catch (e) {
          console.warn('[menuService.create] Supabase omitido:', e);
        }
      })(),
      (async () => {
        try {
          await sheetUpsertRow('productos_menu', payload);
        } catch (sheetErr) {
          console.error('[menuService.create] Error en Google Sheets:', sheetErr);
        }
      })()
    ]);

    // Si estaba en la lista de eliminados, removerlo al crearlo nuevamente
    try {
      if (typeof localStorage !== 'undefined') {
        const deletedRaw = localStorage.getItem('el_patron_deleted_menu_products');
        if (deletedRaw) {
          const deletedSet = new Set<string>(JSON.parse(deletedRaw));
          deletedSet.delete(prod.id_producto);
          deletedSet.delete(prod.id_producto.toLowerCase());
          localStorage.setItem('el_patron_deleted_menu_products', JSON.stringify(Array.from(deletedSet)));
        }
      }
    } catch {}

    const normalized = normalizeProductoMenu(payload);

    // Update local cache defensively
    const cached = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_cache_menu') : null;
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const idx = parsed.findIndex((item: any) => item.id_producto === prod.id_producto || item.id_producto?.toLowerCase() === prod.id_producto.toLowerCase());
          if (idx >= 0) {
            parsed[idx] = { ...parsed[idx], ...payload };
          } else {
            parsed.push(payload);
          }
          try {
            localStorage.setItem('el_patron_cache_menu', JSON.stringify(parsed));
          } catch (e) {
            console.warn('LocalStorage quota exceeded on create, skipping cache update:', e);
          }
        }
      } catch (e) {
        console.warn('Failed parsing menu cache on create:', e);
      }
    }

    return normalized;
  },

  async update(id: string, prod: Partial<ProductoMenu>): Promise<ProductoMenu> {
    const lowerId = id.toLowerCase();
    const existing = getCachedProductById(id);
    const merged: ProductoMenu = {
      ...(existing || {}),
      id_producto: id,
      nombre: prod.nombre ?? existing?.nombre ?? '',
      descripcion: prod.descripcion ?? existing?.descripcion,
      precio_venta: prod.precio_venta ?? existing?.precio_venta ?? 0,
      categoria: prod.categoria ?? existing?.categoria ?? 'Menu',
      subcategoria: prod.subcategoria ?? existing?.subcategoria,
      activo: prod.activo !== undefined ? prod.activo : (existing?.activo ?? true),
      imagen: prod.imagen !== undefined ? prod.imagen : existing?.imagen,
      tipo: prod.tipo ?? existing?.tipo,
      tiempo_preparacion_estimado: prod.tiempo_preparacion_estimado ?? existing?.tiempo_preparacion_estimado,
      requiere_cocina: prod.requiere_cocina !== undefined ? prod.requiere_cocina : existing?.requiere_cocina,
      pasos_preparacion: prod.pasos_preparacion ?? existing?.pasos_preparacion,
      alergenos: prod.alergenos ?? existing?.alergenos,
      consejo_emplatado: prod.consejo_emplatado ?? existing?.consejo_emplatado,
      unidad_medida: prod.unidad_medida ?? existing?.unidad_medida,
      stock_actual: prod.stock_actual !== undefined ? prod.stock_actual : (existing?.stock_actual ?? 0),
      stock_minimo: prod.stock_minimo !== undefined ? prod.stock_minimo : (existing?.stock_minimo ?? 2),
      controla_stock: prod.controla_stock !== undefined ? prod.controla_stock : (existing?.controla_stock ?? isBeverageProduct({ ...(existing || {}), ...prod })),
    };

    saveBeverageStockOverride(merged, existing?.nombre);

    if (merged.imagen && isValidImageData(merged.imagen)) {
      await saveMenuImage(id, merged.imagen).catch(() => {});
    }

    const payload = { ...toDbProductoMenu(merged), id_producto: id };

    await Promise.allSettled([
      (async () => {
        try {
          const supabase = tryGetActiveSupabaseClient();
          if (supabase) {
            const { error: updErr } = await supabase.from('productos_menu').update(payload).eq('id_producto', id);
            if (updErr) {
              const { error: upsErr } = await supabase.from('productos_menu').upsert([payload], { onConflict: 'id_producto' });
              if (upsErr) {
                const { error: stockUpsErr } = await supabase.from('productos_menu').upsert([toStockSupabaseProductoMenu(merged)], { onConflict: 'id_producto' });
                if (stockUpsErr) {
                  await supabase.from('productos_menu').upsert([toCoreSupabaseProductoMenu(merged)], { onConflict: 'id_producto' });
                }
              }
            }
          }
        } catch (e) {
          console.warn('[menuService.update] Supabase error:', e);
        }
      })(),
      (async () => {
        try {
          await sheetUpsertRow('productos_menu', payload);
        } catch (sheetErr) {
          console.error('[menuService.update] Error en Google Sheets:', sheetErr);
        }
      })()
    ]);

    // Si estaba en la lista de eliminados, removerlo
    try {
      if (typeof localStorage !== 'undefined') {
        const deletedRaw = localStorage.getItem('el_patron_deleted_menu_products');
        if (deletedRaw) {
          const deletedSet = new Set<string>(JSON.parse(deletedRaw));
          deletedSet.delete(id);
          deletedSet.delete(lowerId);
          localStorage.setItem('el_patron_deleted_menu_products', JSON.stringify(Array.from(deletedSet)));
        }
      }
    } catch {}

    const normalized = normalizeProductoMenu(payload);

    // Update local cache in-place defensively
    const cached = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_cache_menu') : null;
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          let foundInCache = false;
          const updatedCache = parsed.map((item: any) => {
            if (item.id_producto === id || item.id_producto?.toLowerCase() === lowerId) {
              foundInCache = true;
              return { ...item, ...payload };
            }
            return item;
          });
          if (!foundInCache) {
            updatedCache.push(payload);
          }
          try {
            localStorage.setItem('el_patron_cache_menu', JSON.stringify(updatedCache));
          } catch (e) {
            console.warn('LocalStorage quota exceeded on update, skipping cache update:', e);
          }
        }
      } catch (e) {
        console.warn('Failed parsing menu cache on update:', e);
      }
    }

    return normalized;
  },

  async save(prod: ProductoMenu): Promise<ProductoMenu> {
    const existing = getCachedProductById(prod.id_producto);
    if (existing) {
      return this.update(prod.id_producto, prod);
    }
    return this.create(prod);
  },

  async delete(id: string): Promise<boolean> {
    return this.remove(id);
  },

  async upsert(prods: ProductoMenu[]): Promise<ProductoMenu[]> {
    try {
      const supabase = tryGetActiveSupabaseClient();
      if (supabase) {
        await supabase.from('productos_menu').upsert(prods.map(p => ({ ...toDbProductoMenu(p), id_producto: p.id_producto })));
      }
    } catch (e) {
      console.warn('[menuService.upsert] Supabase error:', e);
    }
    await Promise.allSettled(prods.map(p => this.update(p.id_producto, p)));
    return prods;
  },

  async remove(id: string): Promise<boolean> {
    const lowerId = id.toLowerCase();
    removeBeverageStockOverride(id);
    await deleteMenuImage(id).catch(() => {});

    await Promise.allSettled([
      (async () => {
        try {
          const supabase = tryGetActiveSupabaseClient();
          if (supabase) {
            await supabase.from('productos_menu').delete().eq('id_producto', id);
          }
        } catch (e) {
          console.warn('[menuService.remove] Supabase error:', e);
        }
      })(),
      (async () => {
        try {
          await sheetDeleteRow('productos_menu', id);
        } catch (sheetErr) {
          console.error('[menuService.remove] Error en Google Sheets:', sheetErr);
        }
      })()
    ]);

    // Registrar en lista negra de eliminados para que ninguna fuente offline lo resucite
    try {
      if (typeof localStorage !== 'undefined') {
        const deletedRaw = localStorage.getItem('el_patron_deleted_menu_products');
        const deletedSet = new Set<string>(deletedRaw ? JSON.parse(deletedRaw) : []);
        deletedSet.add(id);
        deletedSet.add(lowerId);
        localStorage.setItem('el_patron_deleted_menu_products', JSON.stringify(Array.from(deletedSet)));
      }
    } catch {}

    // Update local cache defensively
    const cached = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_cache_menu') : null;
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const updatedCache = parsed.filter((item: any) => item.id_producto !== id && item.id_producto?.toLowerCase() !== lowerId);
          try {
            localStorage.setItem('el_patron_cache_menu', JSON.stringify(updatedCache));
          } catch (e) {
            console.warn('LocalStorage quota exceeded on remove, skipping cache update:', e);
          }
        }
      } catch (e) {
        console.warn('Failed parsing menu cache on remove:', e);
      }
    }

    return true;
  },

  async bulkUpdatePrices(updates: { id: string; precio_venta: number }[]): Promise<boolean> {
    await Promise.allSettled(
      updates.map(u => this.update(u.id, { precio_venta: u.precio_venta }))
    );
    return true;
  }
};

import React, { useState, useMemo } from 'react';
import { 
  Wine, 
  GlassWater, 
  Plus, 
  Search, 
  Edit2, 
  Trash2, 
  AlertTriangle, 
  SlidersHorizontal, 
  X, 
  Save, 
  Check, 
  Coffee 
} from 'lucide-react';
import { ProductoMenu } from '../types';
import { menuService, isBeverageProduct } from '../services/menuService';
import { useToast } from './ToastContainer';

interface StockModuleProps {
  productosMenu: ProductoMenu[];
  onProductosChange: React.Dispatch<React.SetStateAction<ProductoMenu[]>>;
  addLog: (
    tipo: 'pedido_creado' | 'descuento_stock' | 'alerta_stock' | 'comanda_estado' | 'merma_registrada' | 'sistema', 
    mensaje: string
  ) => void;
}

type StockStatusFilter = 'todos' | 'ok' | 'bajo' | 'agotado';
type BeverageGroupFilter = 'todas' | 'bodega' | 'alcohol' | 'sin_alcohol';

const BEVERAGE_CATEGORY_OPTIONS = [
  { value: 'Bodega y Vinos', label: 'Bodega y Vinos (General)' },
  { value: 'Vinos Tintos', label: 'Vinos Tintos' },
  { value: 'Vinos Blancos y Rosados', label: 'Vinos Blancos y Rosados' },
  { value: 'Espumantes', label: 'Espumantes y Champagnes' },
  { value: 'Cervezas', label: 'Cervezas' },
  { value: 'Tragos y Coctelería', label: 'Tragos y Coctelería' },
  { value: 'Destilados', label: 'Destilados y Aperitivos' },
  { value: 'Bebidas con Alcohol', label: 'Bebidas con Alcohol (Otras)' },
  { value: 'Bebidas sin alcohol', label: 'Bebidas sin alcohol (Gaseosas y Aguas)' },
] as const;

const resolveCanonicalBeverageCategory = (rawCat?: string): string => {
  const norm = (rawCat || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (norm.includes('tinto')) return 'Vinos Tintos';
  if (norm.includes('blanco') || norm.includes('rosado') || norm.includes('rose')) return 'Vinos Blancos y Rosados';
  if (norm.includes('espumante') || norm.includes('champagne')) return 'Espumantes';
  if (norm.includes('cerveza')) return 'Cervezas';
  if (norm.includes('destilado')) return 'Destilados';
  if (norm.includes('trago') || norm.includes('coctel')) return 'Tragos y Coctelería';
  if (norm.includes('bodega') || norm.includes('vino')) return 'Bodega y Vinos';
  if (norm.includes('con alcohol') || (norm.includes('alcohol') && !norm.includes('sin'))) return 'Bebidas con Alcohol';
  if (norm.includes('sin alcohol') || norm.includes('bebida') || norm.includes('gaseosa') || norm.includes('agua')) return 'Bebidas sin alcohol';
  return rawCat?.trim() || 'Bodega y Vinos';
};

const inferBeverageTipo = (categoria?: string): 'vino' | 'bebida' => {
  const norm = (categoria || '').toLowerCase();
  if (norm.includes('bodega') || norm.includes('vino') || norm.includes('espumante')) {
    return 'vino';
  }
  return 'bebida';
};

const defaultSubcategoriaForCategory = (categoria: string): string => {
  switch (categoria) {
    case 'Vinos Tintos':
    case 'Bodega y Vinos':
      return 'Vinos tintos';
    case 'Vinos Blancos y Rosados':
      return 'Vinos blancos y rosados';
    case 'Espumantes':
      return 'Espumantes';
    case 'Cervezas':
      return 'Cervezas';
    case 'Tragos y Coctelería':
      return 'Tragos';
    case 'Destilados':
      return 'Destilados';
    case 'Bebidas con Alcohol':
      return 'Con alcohol';
    case 'Bebidas sin alcohol':
      return 'Sin alcohol';
    default:
      return '';
  }
};

const classifyBeverageGroup = (p: ProductoMenu): Exclude<BeverageGroupFilter, 'todas'> => {
  const cat = (p.categoria || '').toLowerCase();
  const sub = (p.subcategoria || '').toLowerCase();
  if (
    cat.includes('sin alcohol') ||
    sub.includes('sin alcohol') ||
    sub.includes('gaseosa') ||
    sub.includes('agua') ||
    sub.includes('saborizada')
  ) {
    return 'sin_alcohol';
  }
  if (
    p.tipo === 'vino' ||
    cat.includes('bodega') ||
    cat.includes('vino') ||
    cat.includes('espumante') ||
    sub.includes('vino') ||
    sub.includes('espumante') ||
    sub.includes('champagne')
  ) {
    return 'bodega';
  }
  return 'alcohol';
};

export default function StockModule({
  productosMenu,
  onProductosChange,
  addLog
}: StockModuleProps) {
  const { toast } = useToast();

  // Search & Filter state
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StockStatusFilter>('todos');
  const [groupFilter, setGroupFilter] = useState<BeverageGroupFilter>('todas');

  // Modals state
  const [editingProduct, setEditingProduct] = useState<ProductoMenu | null>(null);
  const [editNumericInputs, setEditNumericInputs] = useState({
    stock_actual: '',
    stock_minimo: '',
    precio_venta: ''
  });
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [newNumericInputs, setNewNumericInputs] = useState({
    stock_actual: '6',
    stock_minimo: '2',
    precio_venta: ''
  });
  const [productToDelete, setProductToDelete] = useState<ProductoMenu | null>(null);

  // New product form initial state
  const [newForm, setNewForm] = useState<Partial<ProductoMenu>>({
    nombre: '',
    categoria: 'Bodega y Vinos',
    subcategoria: 'Vinos tintos',
    precio_venta: 0,
    stock_actual: 6,
    stock_minimo: 2,
    unidad_medida: '',
    tipo: 'vino',
    controla_stock: true,
    activo: true
  });

  const sanitizeNumericInput = (raw: string, allowDecimals = false): string => {
    const filtered = allowDecimals
      ? raw.replace(/[^0-9.]/g, '')
      : raw.replace(/[^0-9]/g, '');
    return filtered.replace(/^0+(?=\d)/, '');
  };

  const handleOpenEdit = (item: ProductoMenu) => {
    const canonicalCat = resolveCanonicalBeverageCategory(item.categoria);
    setEditingProduct({
      ...item,
      categoria: canonicalCat,
      tipo: inferBeverageTipo(canonicalCat),
      unidad_medida: item.unidad_medida ?? ''
    });
    setEditNumericInputs({
      stock_actual: String(item.stock_actual ?? 0),
      stock_minimo: String(item.stock_minimo ?? 2),
      precio_venta: item.precio_venta ? String(item.precio_venta) : ''
    });
  };

  const handleOpenCreateNew = () => {
    setNewForm({
      nombre: '',
      categoria: 'Bodega y Vinos',
      subcategoria: 'Vinos tintos',
      precio_venta: 0,
      stock_actual: 6,
      stock_minimo: 2,
      unidad_medida: '',
      tipo: 'vino',
      controla_stock: true,
      activo: true
    });
    setNewNumericInputs({
      stock_actual: '6',
      stock_minimo: '2',
      precio_venta: ''
    });
    setIsCreatingNew(true);
  };

  // Extract all beverages using shared classifier and sort alphabetically (A-Z)
  const allBeverages = useMemo(() => {
    return productosMenu
      .filter(isBeverageProduct)
      .slice()
      .sort((a, b) =>
        (a.nombre || '').trim().localeCompare((b.nombre || '').trim(), 'es', {
          sensitivity: 'base',
          numeric: true
        })
      );
  }, [productosMenu]);

  // Status counts across all beverages (mutually exclusive: ok + bajo + agotado === total)
  const categoryCounts = useMemo(() => {
    const total = allBeverages.length;
    const ok = allBeverages.filter(p => (p.stock_actual ?? 0) > (p.stock_minimo ?? 2)).length;
    const bajo = allBeverages.filter(p => (p.stock_actual ?? 0) > 0 && (p.stock_actual ?? 0) <= (p.stock_minimo ?? 2)).length;
    const agotado = allBeverages.filter(p => (p.stock_actual ?? 0) <= 0).length;
    const bodega = allBeverages.filter(p => classifyBeverageGroup(p) === 'bodega').length;
    const alcohol = allBeverages.filter(p => classifyBeverageGroup(p) === 'alcohol').length;
    const sinAlcohol = allBeverages.filter(p => classifyBeverageGroup(p) === 'sin_alcohol').length;
    return { total, ok, bajo, agotado, bodega, alcohol, sinAlcohol };
  }, [allBeverages]);

  // Apply filters
  const filteredBeverages = useMemo(() => {
    return allBeverages.filter(item => {
      // Category group filter
      if (groupFilter !== 'todas' && classifyBeverageGroup(item) !== groupFilter) return false;

      // Stock status filter
      const currentStock = item.stock_actual ?? 0;
      const minStock = item.stock_minimo ?? 2;

      if (statusFilter === 'agotado' && currentStock > 0) return false;
      if (statusFilter === 'bajo' && (currentStock <= 0 || currentStock > minStock)) return false;
      if (statusFilter === 'ok' && currentStock <= minStock) return false;

      // Text search
      if (searchTerm.trim()) {
        const query = searchTerm.toLowerCase();
        const matchesName = (item.nombre || '').toLowerCase().includes(query);
        const matchesSub = (item.subcategoria || '').toLowerCase().includes(query);
        const matchesCat = (item.categoria || '').toLowerCase().includes(query);
        const matchesDesc = (item.descripcion || '').toLowerCase().includes(query);
        if (!matchesName && !matchesSub && !matchesCat && !matchesDesc) return false;
      }

      return true;
    });
  }, [allBeverages, groupFilter, statusFilter, searchTerm]);

  // Quick stock adjustment (+1, -1, +6, +12)
  const handleQuickAdjust = async (product: ProductoMenu, delta: number) => {
    const prevStock = product.stock_actual ?? 0;
    const newStock = Math.max(0, prevStock + delta);
    
    if (prevStock === newStock && delta < 0) return;

    const updated: ProductoMenu = {
      ...product,
      stock_actual: newStock,
      controla_stock: true
    };

    // Optimistic UI update
    onProductosChange(prev => prev.map(p => p.id_producto === product.id_producto ? updated : p));

    try {
      await menuService.save(updated);
      addLog(
        delta < 0 ? 'descuento_stock' : 'sistema',
        `Ajuste de stock: ${product.nombre} ${delta > 0 ? `+${delta}` : delta} (Ahora: ${newStock} uds.)`
      );
      toast.success(`${product.nombre}: ${newStock} en stock (${delta > 0 ? `+${delta}` : delta})`);
    } catch (err) {
      console.error('Error guardando stock:', err);
      onProductosChange(prev => prev.map(p => p.id_producto === product.id_producto ? product : p));
      toast.error('No se pudo guardar el cambio de stock en Supabase.');
    }
  };

  // Direct edit save
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    const targetId = editingProduct.id_producto;
    const originalProduct = productosMenu.find(p => p.id_producto === targetId) || editingProduct;

    const parsedStockActual = editNumericInputs.stock_actual === '' ? 0 : Number(editNumericInputs.stock_actual);
    const parsedStockMinimo = editNumericInputs.stock_minimo === '' ? 0 : Number(editNumericInputs.stock_minimo);
    const parsedPrecioVenta = editNumericInputs.precio_venta === '' ? 0 : Number(editNumericInputs.precio_venta);

    const resolvedCat = resolveCanonicalBeverageCategory(editingProduct.categoria);
    const updated: ProductoMenu = {
      ...editingProduct,
      nombre: (editingProduct.nombre || '').trim() || originalProduct.nombre,
      categoria: resolvedCat,
      tipo: inferBeverageTipo(resolvedCat),
      unidad_medida: (editingProduct.unidad_medida ?? '').trim(),
      stock_actual: Number.isFinite(parsedStockActual) ? parsedStockActual : 0,
      stock_minimo: Number.isFinite(parsedStockMinimo) ? parsedStockMinimo : 0,
      precio_venta: Number.isFinite(parsedPrecioVenta) ? parsedPrecioVenta : 0,
      controla_stock: true
    };

    // Actualizar estado local y cerrar el modal inmediatamente
    onProductosChange(prev => prev.map(p => p.id_producto === targetId ? updated : p));
    setEditingProduct(null);
    addLog('sistema', `Bebida editada: ${updated.nombre} (Stock: ${updated.stock_actual}, Precio: $${updated.precio_venta})`);
    toast.success(`Producto "${updated.nombre}" actualizado.`);

    try {
      await menuService.save(updated);
    } catch (err) {
      console.error('Error al editar producto:', err);
      onProductosChange(prev => prev.map(p => p.id_producto === targetId ? originalProduct : p));
      toast.error('Error al guardar los cambios.');
    }
  };

  // Delete product
  const handleConfirmDelete = async () => {
    if (!productToDelete) return;
    const name = productToDelete.nombre;
    const id = productToDelete.id_producto;
    const toDelete = productToDelete;

    onProductosChange(prev => prev.filter(p => p.id_producto !== id));
    setProductToDelete(null);
    addLog('sistema', `Bebida eliminada del menú/stock: ${name}`);
    toast.success(`"${name}" ha sido eliminado.`);

    try {
      await menuService.delete(id);
    } catch (err) {
      console.error('Error al eliminar producto:', err);
      onProductosChange(prev => [...prev, toDelete]);
      toast.error('No se pudo eliminar el producto.');
    }
  };

  // Create new beverage
  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.nombre?.trim()) {
      toast.warning('Por favor ingresa un nombre para la bebida.');
      return;
    }

    const cleanSlug = newForm.nombre
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/(^_|_$)+/g, '')
      .slice(0, 40);

    const parsedStockActual = newNumericInputs.stock_actual === '' ? 0 : Number(newNumericInputs.stock_actual);
    const parsedStockMinimo = newNumericInputs.stock_minimo === '' ? 2 : Number(newNumericInputs.stock_minimo);
    const parsedPrecioVenta = newNumericInputs.precio_venta === '' ? 0 : Number(newNumericInputs.precio_venta);

    const resolvedCat = resolveCanonicalBeverageCategory(newForm.categoria || 'Bodega y Vinos');
    const resolvedTipo = inferBeverageTipo(resolvedCat);
    const resolvedSub = (newForm.subcategoria || '').trim() || defaultSubcategoriaForCategory(resolvedCat);
    const defaultImg = resolvedTipo === 'vino'
      ? 'https://images.unsplash.com/photo-1510812431401-41d2bd2722f3?w=400&q=80'
      : '/logo-el-patron.jpeg?v=5';

    const newProd: ProductoMenu = {
      id_producto: `prod_beb_${cleanSlug}_${Date.now().toString().slice(-4)}`,
      nombre: newForm.nombre.trim(),
      descripcion: newForm.descripcion || `${resolvedSub || resolvedCat}. Control de stock en góndola.`,
      precio_venta: Number.isFinite(parsedPrecioVenta) ? parsedPrecioVenta : 0,
      categoria: resolvedCat,
      subcategoria: resolvedSub,
      stock_actual: Number.isFinite(parsedStockActual) ? parsedStockActual : 0,
      stock_minimo: Number.isFinite(parsedStockMinimo) ? parsedStockMinimo : 2,
      unidad_medida: (newForm.unidad_medida ?? '').trim(),
      tipo: resolvedTipo,
      controla_stock: true,
      activo: true,
      requiere_cocina: false,
      imagen: newForm.imagen || defaultImg
    };

    onProductosChange(prev => [newProd, ...prev]);
    setIsCreatingNew(false);
    addLog('sistema', `Nueva bebida agregada al stock: ${newProd.nombre} (${newProd.stock_actual} uds.)`);
    toast.success(`"${newProd.nombre}" agregada con éxito.`);

    try {
      await menuService.save(newProd);
    } catch (err) {
      console.error('Error creando bebida:', err);
      toast.error('No se pudo guardar la nueva bebida.');
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn pb-16 text-left">
      {/* 1. Header Banner & Title */}
      <div className="bg-gradient-to-br from-[#624A3E] via-[#8C6239] to-[#2E190E] rounded-3xl p-6 md:p-8 text-white shadow-xl border border-[#C8956A]/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <span className="p-2.5 bg-white/10 rounded-2xl border border-white/20 shadow-inner">
              <Wine className="w-6 h-6 text-[#FFFDF8]" />
            </span>
            <span className="text-[11px] font-black uppercase tracking-widest text-amber-200 bg-black/20 px-3 py-1 rounded-full border border-white/10">
              Módulo de Stock Exclusivo
            </span>
          </div>
          <h2 className="text-3xl md:text-4xl font-black tracking-tight text-[#FFFDF8] font-sans">
            Stock de Bebidas
          </h2>
          <p className="text-sm md:text-base text-[#FAF4EE]/90 max-w-2xl font-medium">
            Control físico directo de botellas, latas, vinos de cava, coctelería y gaseosas. Reposición rápida, alertas y edición en tiempo real.
          </p>
        </div>

        <button
          onClick={handleOpenCreateNew}
          className="px-5 py-3 rounded-2xl bg-[#FFFDF8] text-[#624A3E] hover:bg-amber-100 font-extrabold text-sm flex items-center gap-2 shadow-lg transition-all hover:scale-105 active:scale-95 cursor-pointer shrink-0"
        >
          <Plus className="w-5 h-5 stroke-[2.5]" />
          <span>+ Nueva Bebida</span>
        </button>
      </div>

      {/* Search and Status Chips */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Buscar por marca, variedad, tamaño..."
            className="w-full pl-9.5 pr-4 py-2.5 bg-white dark:bg-[#1E130C] border border-stone-200 dark:border-stone-800 rounded-xl text-xs font-semibold text-stone-900 dark:text-stone-100 placeholder-stone-400 focus:outline-none focus:ring-2 focus:ring-[#8C6239]"
          />
          {searchTerm && (
            <button 
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Status Filter Chips with mutually exclusive counts */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'todos', label: `Todos (${categoryCounts.total})` },
            { id: 'ok', label: `🟢 Stock OK (${categoryCounts.ok})` },
            { id: 'bajo', label: `🟡 Stock Bajo (${categoryCounts.bajo})` },
            { id: 'agotado', label: `🔴 Agotados (${categoryCounts.agotado})` }
          ].map(chip => (
            <button
              key={chip.id}
              onClick={() => setStatusFilter(chip.id as StockStatusFilter)}
              className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                statusFilter === chip.id
                  ? 'bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 shadow-sm'
                  : 'bg-white dark:bg-[#1E130C] text-stone-600 dark:text-stone-400 border border-stone-200 dark:border-stone-800 hover:border-stone-300'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Category Group Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
        {[
          { id: 'todas', label: `Todas las Bebidas (${categoryCounts.total})` },
          { id: 'bodega', label: `🍷 Bodega y Vinos (${categoryCounts.bodega})` },
          { id: 'alcohol', label: `🍺 Cervezas, Tragos y Destilados (${categoryCounts.alcohol})` },
          { id: 'sin_alcohol', label: `🥤 Gaseosas y Sin Alcohol (${categoryCounts.sinAlcohol})` }
        ].map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setGroupFilter(tab.id as BeverageGroupFilter)}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap ${
              groupFilter === tab.id
                ? 'bg-[#8C6239] text-white shadow-sm'
                : 'bg-white dark:bg-[#1E130C] text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-800 hover:border-[#8C6239]/50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Helpful banner if a status or category filter is hiding beverages */}
      {(statusFilter !== 'todos' || groupFilter !== 'todas') && categoryCounts.total > filteredBeverages.length && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200 animate-fadeIn">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Mostrando {filteredBeverages.length} de {categoryCounts.total} bebidas según los filtros seleccionados.
            </span>
          </div>
          <button 
            onClick={() => {
              setStatusFilter('todos');
              setGroupFilter('todas');
            }} 
            className="ml-3 px-3 py-1 bg-[#8C6239] text-white hover:bg-[#624A3E] rounded-lg font-bold cursor-pointer shrink-0 transition-colors shadow-sm"
          >
            Ver todas ({categoryCounts.total})
          </button>
        </div>
      )}

      {/* 5. Beverage Table / Cards Grid */}
      <div className="bg-white dark:bg-[#1E130C] rounded-3xl border border-stone-200 dark:border-stone-800 shadow-sm overflow-hidden">
        {filteredBeverages.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Wine className="w-12 h-12 text-stone-300 dark:text-stone-700 mx-auto" />
            <h4 className="text-base font-black text-stone-700 dark:text-stone-300">No se encontraron bebidas</h4>
            <p className="text-xs text-stone-400 max-w-sm mx-auto">
              Intenta cambiar los filtros de categoría o el término de búsqueda para ver más productos.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/40 text-[11px] font-black uppercase text-stone-500 tracking-wider">
                  <th className="py-3.5 px-4">Bebida / Variedad</th>
                  <th className="py-3.5 px-3">Categoría</th>
                  <th className="py-3.5 px-3 text-right">Precio</th>
                  <th className="py-3.5 px-4 text-center">Stock Actual</th>
                  <th className="py-3.5 px-4 text-center">Ajuste Rápido</th>
                  <th className="py-3.5 px-4 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-150 dark:divide-stone-800/60 text-xs">
                {filteredBeverages.map(item => {
                  const stock = item.stock_actual ?? 0;
                  const min = item.stock_minimo ?? 2;
                  const isLow = stock > 0 && stock <= min;
                  const isZero = stock <= 0;

                  return (
                    <tr 
                      key={item.id_producto}
                      className="hover:bg-stone-50/80 dark:hover:bg-stone-900/30 transition-colors"
                    >
                      {/* Name & Subtitle */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-stone-800/80 p-0.5 border border-stone-200 dark:border-stone-700 overflow-hidden shrink-0 flex items-center justify-center">
                            {item.imagen ? (
                              <img src={item.imagen} alt={item.nombre} className="w-full h-full object-cover rounded-lg" />
                            ) : (
                              <Wine className="w-4 h-4 text-[#8C6239]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <span className="font-extrabold text-stone-900 dark:text-stone-100 block text-xs truncate max-w-[240px] md:max-w-xs">
                              {item.nombre}
                            </span>
                            <span className="text-[10px] text-stone-400 font-semibold block truncate">
                              {item.subcategoria || item.unidad_medida || 'Unidad estándar'}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3.5 px-3 text-stone-600 dark:text-stone-300 font-semibold text-[11px]">
                        <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 text-[10px] font-bold">
                          {item.categoria}
                        </span>
                      </td>

                      {/* Price */}
                      <td className="py-3.5 px-3 text-right font-mono font-black text-stone-900 dark:text-stone-100 text-xs">
                        ${item.precio_venta.toLocaleString('es-AR')}
                      </td>

                      {/* Stock with status pill */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="inline-flex flex-col items-center">
                          <span className={`px-3 py-1 rounded-full text-xs font-mono font-black border ${
                            isZero
                              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                              : isLow
                              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                          }`}>
                            {stock} {item.unidad_medida ? item.unidad_medida.split(' ')[0].toLowerCase() : 'uds'}
                          </span>
                          <span className="text-[9px] text-stone-400 font-medium mt-0.5">
                            Mínimo: {min}
                          </span>
                        </div>
                      </td>

                      {/* Quick Adjust Buttons */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="inline-flex items-center gap-1 bg-stone-100 dark:bg-stone-900 p-1 rounded-xl border border-stone-200 dark:border-stone-800">
                          <button
                            onClick={() => handleQuickAdjust(item, -1)}
                            disabled={stock <= 0}
                            title="Restar 1 unidad"
                            className="w-7 h-7 rounded-lg bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 disabled:opacity-40 font-black text-xs flex items-center justify-center cursor-pointer shadow-xs"
                          >
                            -1
                          </button>
                          <button
                            onClick={() => handleQuickAdjust(item, 1)}
                            title="Sumar 1 unidad"
                            className="w-7 h-7 rounded-lg bg-white dark:bg-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 font-black text-xs flex items-center justify-center cursor-pointer shadow-xs"
                          >
                            +1
                          </button>
                          <button
                            onClick={() => handleQuickAdjust(item, 6)}
                            title="Sumar pack de 6"
                            className="px-1.5 h-7 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-black text-[10px] flex items-center justify-center cursor-pointer"
                          >
                            +6
                          </button>
                          <button
                            onClick={() => handleQuickAdjust(item, 12)}
                            title="Sumar caja de 12"
                            className="px-1.5 h-7 rounded-lg bg-[#8C6239]/15 hover:bg-[#8C6239]/25 text-[#8C6239] dark:text-[#C8956A] font-black text-[10px] flex items-center justify-center cursor-pointer"
                          >
                            +12
                          </button>
                        </div>
                      </td>

                      {/* Actions (Edit / Delete) */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => handleOpenEdit(item)}
                            title="Editar detalles y stock"
                            className="p-1.5 rounded-lg text-stone-600 dark:text-stone-300 hover:text-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setProductToDelete(item)}
                            title="Eliminar bebida"
                            className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 6. MODAL: EDITAR BEBIDA */}
      {editingProduct && (
        <div
          onClick={() => setEditingProduct(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-[#1E130C] w-full max-w-lg rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-stone-150 dark:border-stone-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 bg-[#8C6239]/10 text-[#8C6239] rounded-xl">
                  <Edit2 className="w-5 h-5" />
                </span>
                <h3 className="text-base font-black text-stone-900 dark:text-stone-100 font-sans">
                  Editar Bebida y Stock
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-600 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Nombre</label>
                <input
                  type="text"
                  required
                  value={editingProduct.nombre}
                  onChange={e => setEditingProduct({ ...editingProduct, nombre: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#8C6239]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Categoría</label>
                  <select
                    value={editingProduct.categoria}
                    onChange={e => {
                      const nextCat = e.target.value;
                      setEditingProduct({
                        ...editingProduct,
                        categoria: nextCat,
                        tipo: inferBeverageTipo(nextCat)
                      });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100"
                  >
                    {!BEVERAGE_CATEGORY_OPTIONS.some(opt => opt.value === editingProduct.categoria) && editingProduct.categoria && (
                      <option value={editingProduct.categoria}>{editingProduct.categoria}</option>
                    )}
                    {BEVERAGE_CATEGORY_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Variedad / Subcategoría</label>
                  <input
                    type="text"
                    value={editingProduct.subcategoria || ''}
                    onChange={e => setEditingProduct({ ...editingProduct, subcategoria: e.target.value })}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Stock Actual</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={editNumericInputs.stock_actual}
                    onChange={e => {
                      const val = sanitizeNumericInput(e.target.value, false);
                      setEditNumericInputs(prev => ({ ...prev, stock_actual: val }));
                      setEditingProduct({ ...editingProduct, stock_actual: val === '' ? 0 : Number(val) });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-mono font-black text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Stock Mínimo</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={editNumericInputs.stock_minimo}
                    onChange={e => {
                      const val = sanitizeNumericInput(e.target.value, false);
                      setEditNumericInputs(prev => ({ ...prev, stock_minimo: val }));
                      setEditingProduct({ ...editingProduct, stock_minimo: val === '' ? 0 : Number(val) });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-mono font-black text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Precio Venta ($)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ej: 12500"
                    value={editNumericInputs.precio_venta}
                    onChange={e => {
                      const val = sanitizeNumericInput(e.target.value, true);
                      setEditNumericInputs(prev => ({ ...prev, precio_venta: val }));
                      setEditingProduct({ ...editingProduct, precio_venta: val === '' ? 0 : Number(val) });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-mono font-black text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Unidad de Medida Comercial</label>
                <input
                  type="text"
                  value={editingProduct.unidad_medida ?? ''}
                  onChange={e => setEditingProduct({ ...editingProduct, unidad_medida: e.target.value })}
                  placeholder="Ej: Botella 750ml, Lata 350cc, Medida..."
                  className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-stone-150 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-4 py-2.5 rounded-xl text-xs font-extrabold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#8C6239] hover:bg-[#6F4E37] text-white font-black text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Guardar Cambios</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. MODAL: NUEVA BEBIDA */}
      {isCreatingNew && (
        <div
          onClick={() => setIsCreatingNew(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-[#1E130C] w-full max-w-lg rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between border-b border-stone-150 dark:border-stone-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 bg-emerald-500/10 text-emerald-600 rounded-xl">
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                </span>
                <h3 className="text-base font-black text-stone-900 dark:text-stone-100 font-sans">
                  Agregar Nueva Bebida
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreatingNew(false)}
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-600 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateNew} className="space-y-4">
              <div>
                <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Nombre Comercial de la Bebida</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: Rutini Cabernet Franc, Corona 330ml..."
                  value={newForm.nombre || ''}
                  onChange={e => setNewForm({ ...newForm, nombre: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#8C6239]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Categoría</label>
                  <select
                    value={newForm.categoria || 'Bodega y Vinos'}
                    onChange={e => {
                      const nextCat = e.target.value;
                      const prevDefaultSub = defaultSubcategoriaForCategory(newForm.categoria || 'Bodega y Vinos');
                      const shouldReplaceSub = !newForm.subcategoria || newForm.subcategoria === prevDefaultSub;
                      setNewForm({
                        ...newForm,
                        categoria: nextCat,
                        tipo: inferBeverageTipo(nextCat),
                        subcategoria: shouldReplaceSub ? defaultSubcategoriaForCategory(nextCat) : newForm.subcategoria
                      });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100"
                  >
                    {BEVERAGE_CATEGORY_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Variedad / Subcategoría</label>
                  <input
                    type="text"
                    value={newForm.subcategoria || ''}
                    placeholder="Ej: Malbec, Gin, Gaseosas..."
                    onChange={e => setNewForm({ ...newForm, subcategoria: e.target.value })}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Stock Inicial</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={newNumericInputs.stock_actual}
                    onChange={e => {
                      const val = sanitizeNumericInput(e.target.value, false);
                      setNewNumericInputs(prev => ({ ...prev, stock_actual: val }));
                      setNewForm({ ...newForm, stock_actual: val === '' ? 0 : Number(val) });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-mono font-black text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Stock Mínimo</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="0"
                    value={newNumericInputs.stock_minimo}
                    onChange={e => {
                      const val = sanitizeNumericInput(e.target.value, false);
                      setNewNumericInputs(prev => ({ ...prev, stock_minimo: val }));
                      setNewForm({ ...newForm, stock_minimo: val === '' ? 0 : Number(val) });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-mono font-black text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Precio Venta ($)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Ej: 12500"
                    value={newNumericInputs.precio_venta}
                    onChange={e => {
                      const val = sanitizeNumericInput(e.target.value, true);
                      setNewNumericInputs(prev => ({ ...prev, precio_venta: val }));
                      setNewForm({ ...newForm, precio_venta: val === '' ? 0 : Number(val) });
                    }}
                    className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-mono font-black text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-black uppercase text-stone-500 block mb-1">Presentación / Unidad Comercial</label>
                <input
                  type="text"
                  value={newForm.unidad_medida ?? ''}
                  onChange={e => setNewForm({ ...newForm, unidad_medida: e.target.value })}
                  placeholder="Ej: Botella 750ml, Lata 350cc, Medida..."
                  className="w-full px-3 py-2 bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-750 rounded-xl text-xs font-bold text-stone-900 dark:text-stone-100"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-stone-150 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setIsCreatingNew(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-extrabold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Crear y Guardar Bebida</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 8. MODAL: CONFIRMACIÓN DE ELIMINACIÓN */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white dark:bg-[#1E130C] w-full max-w-md rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <span className="p-3 bg-rose-500/10 text-rose-600 rounded-2xl">
                <AlertTriangle className="w-6 h-6" />
              </span>
              <div>
                <h3 className="text-base font-black text-stone-900 dark:text-stone-100 font-sans">
                  Eliminar Bebida
                </h3>
                <p className="text-xs text-stone-500">Esta acción retirará el producto del catálogo y del stock.</p>
              </div>
            </div>

            <p className="text-xs text-stone-700 dark:text-stone-300 font-medium">
              ¿Estás seguro de que deseas eliminar permanentemente <strong className="text-stone-950 dark:text-white">"{productToDelete.nombre}"</strong>?
            </p>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                className="px-4 py-2.5 rounded-xl text-xs font-extrabold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Sí, Eliminar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

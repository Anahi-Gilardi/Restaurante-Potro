/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo, useRef, Suspense, lazy } from 'react';
import { 
  RefreshCw,
  LogOut,
  ChevronLeft,
  ChevronRight,
  UtensilsCrossed
} from 'lucide-react';

import { Mesa, Insumo, ProductoMenu, RecetaEscandallo, Pedido, Merma, EventoLog, Reserva, Usuario } from './types';
import { 
  INITIAL_USUARIOS,
  INITIAL_MESAS, 
  INITIAL_INSUMOS, 
  INITIAL_PRODUCTOS_MENU, 
  INITIAL_RECETAS_ESCANDALLO, 
  INITIAL_PEDIDOS 
} from './data/initialData';

// Static imports (small, used on every render)
import ErrorBoundary from './components/ErrorBoundary';
import { useToast, ToastContainer } from './components/ToastContainer';
import PaymentOverdueBanner from './components/PaymentOverdueBanner';
import ElPatronLogo from './components/ElPatronLogo';
import BottomNavigation from './components/BottomNavigation';
import MobileNav from './components/MobileNav';
import RetryErrorWrapper from './components/RetryErrorWrapper';
import Skeleton from './components/Skeleton';
import { hasSameSupabaseConfig, tryGetActiveSupabaseClient } from './lib/supabaseClient';

import { getAllMenuImages } from './lib/imageStorage';
import { menuService, isBeverageProduct } from './services/menuService';

// Lazy-loaded modules (code-split, loaded on demand)
const RestaurantCover = lazy(() => import('./components/RestaurantCover'));
const PythonStreamlitLogin = lazy(() => import('./components/PythonStreamlitLogin'));
const DiagnosticsTester = lazy(() => import('./components/DiagnosticsTester'));
const HomeMenuModule = lazy(() => import('./components/HomeMenuModule'));
const MozoTerminal = lazy(() => import('./components/MozoTerminal'));
const KitchenMonitor = lazy(() => import('./components/KitchenMonitor'));
const CajaModule = lazy(() => import('./components/CajaModule'));
const SistemaModule = lazy(() => import('./components/SistemaModule'));
const MenuModule = lazy(() => import('./components/MenuModule'));
const StockModule = lazy(() => import('./components/StockModule'));
const MesasModule = lazy(() => import('./components/MesasModule'));
const FacturacionModule = lazy(() => import('./components/FacturacionModule'));
import { 
  getSupabaseClient,
  resetSupabaseInstance,
  dbFetchMesas,
  dbFetchInsumos,
  dbFetchProductosMenu,
  dbFetchRecetas,
  dbFetchPedidos,
  dbUpsertMesas,
  dbUpsertInsumos,
  dbFetchMermas,
  dbUpsertMermas,
  dbRecordMovement,
  dbFetchUsuarios,
  getSupabaseConfig,
  dbInsertLog
} from './supabase';
import { AppView, canAccessView, getAllowedViews, COCINA_MODULE_ENABLED } from './lib/permissions';
import { createClientPedidoId } from './lib/pedidoIds';
import { argentinaDateIso, getArgentinaDateTimeString } from './lib/argentinaDate';
import { canMergePedidoItems, resolvePedidoItemUnitPrice } from './lib/orderPricing';
import { cajaService } from './services/cajaService';
import { reservasService } from './services/reservasService';
import { ventasPlatosService } from './services/ventasPlatosService';
import { stockEngine } from './services/stock/stockEngine';
import { pedidosService } from './services/pedidosService';
import { orderTransactionService } from './services/orderTransactionService';
import { resolveSessionOperator } from './lib/sessionOperator';
import { isSameTable, doesOrderBelongToTable, findStaleOccupiedTables } from './lib/tableOrders';
import { uniteTablesInList, separateTablesInList, formatUnitedTableName } from './lib/tableUnions';
import { preloadGoogleSheetsCache, sheetUpsertRow } from './lib/googleSheetsClient';

const areMesasEquivalent = (prev: Mesa[], next: Mesa[]): boolean => {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const p = prev[i];
    const n = next[i];
    if (
      p.id_mesa !== n.id_mesa ||
      p.numero_mesa !== n.numero_mesa ||
      p.estado !== n.estado ||
      p.comensales !== n.comensales ||
      p.capacidad !== n.capacidad ||
      p.sector !== n.sector ||
      p.parent_id !== n.parent_id ||
      (p.mesas_unidas?.join(',') || '') !== (n.mesas_unidas?.join(',') || '')
    ) {
      return false;
    }
  }
  return true;
};

const arePedidosEquivalent = (prev: Pedido[], next: Pedido[]): boolean => {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const p = prev[i];
    const n = next[i];
    if (
      p.id_pedido !== n.id_pedido ||
      p.id_mesa !== n.id_mesa ||
      p.estado_comanda !== n.estado_comanda ||
      p.observaciones !== n.observaciones ||
      (p.items?.length ?? 0) !== (n.items?.length ?? 0)
    ) {
      return false;
    }
    const pItems = p.items || [];
    const nItems = n.items || [];
    for (let j = 0; j < pItems.length; j++) {
      if (
        pItems[j].id_producto !== nItems[j].id_producto ||
        pItems[j].cantidad !== nItems[j].cantidad ||
        pItems[j].estado !== nItems[j].estado ||
        pItems[j].precio_unitario !== nItems[j].precio_unitario
      ) {
        return false;
      }
    }
  }
  return true;
};

export default function App() {
  const { toast, toasts, removeToast } = useToast();

  // System theme detection disabled to prevent automatic dark mode from altering the design.
  // The app now uses a unified warm beige/light brown theme.
  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  // --- Global Synced States ---
  const [isStreamlitLoggedIn, setIsStreamlitLoggedIn] = useState<boolean>(() => (
    typeof window !== 'undefined' && window.localStorage.getItem('el_patron_session') === 'active'
  ));
  const [showCover, setShowCover] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem('el_patron_session') !== 'active';
  });
  const [hasSupabaseSession, setHasSupabaseSession] = useState<boolean>(() => (
    typeof window !== 'undefined' &&
    window.localStorage.getItem('el_patron_session') === 'active' &&
    window.localStorage.getItem('el_patron_session_mode') === 'supabase'
  ));
  const [isDemoSession, setIsDemoSession] = useState<boolean>(() => (
    typeof window !== 'undefined' && window.localStorage.getItem('el_patron_session_mode') === 'demo'
  ));
  const [permitirVentaSinStock, setPermitirVentaSinStock] = useState<boolean>(true);
  const [usuarios, setUsuarios] = useState<Usuario[]>(INITIAL_USUARIOS);
  // No mostramos datos de demostracion mientras llega Supabase: daban la
  // impresion de que mesas y comandas reales se borraban segundos despues.
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [insumos, setInsumos] = useState<Insumo[]>([]);
  const [productosMenu, setProductosMenu] = useState<ProductoMenu[]>([]);
  const productosMenuRef = useRef<ProductoMenu[]>(productosMenu);
  productosMenuRef.current = productosMenu;
  const [recetas, setRecetas] = useState<RecetaEscandallo[]>([]);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [mermas, setMermas] = useState<Merma[]>([]);
  const [operationalDataStatus, setOperationalDataStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [operationalDataError, setOperationalDataError] = useState('');

  const [postLoginLoading, setPostLoginLoading] = useState<boolean>(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);


  // Mapa O(1) de precio_venta para cálculos de ventas en toda la app
  const precioMap = useMemo(() => {
    const m = new Map<string, number>();
    productosMenu.forEach(p => m.set(p.id_producto, p.precio_venta));
    return m;
  }, [productosMenu]);

  // Helper log registrar
  const [logs, setLogs] = useState<EventoLog[]>([]);
  const addLog = useCallback(
    (
      tipo: 'pedido_creado' | 'descuento_stock' | 'alerta_stock' | 'comanda_estado' | 'merma_registrada' | 'sistema', 
      mensaje: string,
      metadata: Pick<EventoLog, 'terminal' | 'entidad_id' | 'estado_anterior' | 'estado_nuevo' | 'duracion_segundos'> = {},
    ) => {
      const newLogItem: EventoLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
        tipo,
        mensaje,
        timestamp: new Date(),
        ...metadata,
      };
      setLogs(prev => [newLogItem, ...prev]);
      void dbInsertLog(newLogItem);
    },
    []
  );

  const [supabaseTrigger, setSupabaseTrigger] = useState<number>(0);

  // Listen for Supabase client resets to trigger data re-sync
  useEffect(() => {
    const handleReset = () => {
      setSupabaseTrigger(prev => prev + 1);
    };
    window.addEventListener('supabase-client-reset', handleReset);
    return () => {
      window.removeEventListener('supabase-client-reset', handleReset);
    };
  }, []);

  // 1. Config loading & Google Sheets Warmup effect (runs once on mount)
  useEffect(() => {
    preloadGoogleSheetsCache();
    getAllMenuImages().catch(() => {});
    const loadConfig = async () => {
      try {
        const response = await fetch('/api/supabase-config');
        const contentType = response.headers.get('content-type') ?? '';
        if (!response.ok || !contentType.includes('application/json')) return;

        const data = await response.json();
        if (data.SUPABASE_URL && data.SUPABASE_ANON_KEY) {
          const current = getSupabaseConfig();
          const next = { url: String(data.SUPABASE_URL), key: String(data.SUPABASE_ANON_KEY) };
          if (!hasSameSupabaseConfig(current, next)) {
            localStorage.setItem('el_patron_supabase_url', data.SUPABASE_URL);
            localStorage.setItem('el_patron_supabase_anon_key', data.SUPABASE_ANON_KEY);
            resetSupabaseInstance(); // This triggers supabase-client-reset event
          }
        }
      } catch (configErr) {
        console.warn('Could not fetch Supabase config from API:', configErr);
      }
    };
    loadConfig();
  }, []);

  const getInitialIdsSet = (key: string): Set<number> => {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.map(Number)) : new Set();
    } catch {
      return new Set();
    }
  };

  // Refs para sincronización de mesas y comandas en tiempo real
  const activeChannelRef = useRef<any>(null);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const cobradoOrderIdsSetRef = useRef<Set<number>>(getInitialIdsSet('el_patron_cobrado_order_ids'));
  const cancelledOrderIdsSetRef = useRef<Set<number>>(getInitialIdsSet('el_patron_cancelled_order_ids'));
  const recentlyFreedMesasRef = useRef<Map<string, number>>(new Map());

  const markMesaRecentlyFreed = useCallback((idMesa?: any, numeroMesa?: string) => {
    const now = Date.now();
    if (idMesa !== undefined && idMesa !== null) {
      recentlyFreedMesasRef.current.set(`id:${String(idMesa)}`, now);
    }
    if (numeroMesa) {
      const norm = String(numeroMesa).toLowerCase().replace(/mesa\s+/gi, '').trim();
      if (norm) recentlyFreedMesasRef.current.set(`num:${norm}`, now);
    }
  }, []);

  const clearMesaRecentlyFreed = useCallback((idMesa?: any, numeroMesa?: string) => {
    if (idMesa !== undefined && idMesa !== null) {
      recentlyFreedMesasRef.current.delete(`id:${String(idMesa)}`);
    }
    if (numeroMesa) {
      const norm = String(numeroMesa).toLowerCase().replace(/mesa\s+/gi, '').trim();
      if (norm) recentlyFreedMesasRef.current.delete(`num:${norm}`);
    }
  }, []);

  const reconcileFreshMesasWithRecentlyFreed = useCallback((remoteMesas: Mesa[]): Mesa[] => {
    const now = Date.now();
    for (const [k, ts] of recentlyFreedMesasRef.current.entries()) {
      if (now - ts > 20_000) {
        recentlyFreedMesasRef.current.delete(k);
      }
    }
    if (recentlyFreedMesasRef.current.size === 0) return remoteMesas;

    return remoteMesas.map(m => {
      const idKey = m.id_mesa !== undefined && m.id_mesa !== null ? `id:${String(m.id_mesa)}` : '';
      const normNum = String(m.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim();
      const numKey = normNum ? `num:${normNum}` : '';
      const freedTs = (idKey && recentlyFreedMesasRef.current.get(idKey)) || (numKey && recentlyFreedMesasRef.current.get(numKey));
      if (freedTs && now - freedTs <= 20_000) {
        return {
          ...m,
          estado: 'libre' as const,
          comensales: undefined,
          parent_id: undefined,
          mesas_unidas: undefined
        };
      }
      return m;
    });
  }, []);

  const persistFinalizedId = (id: number, type: 'cancelado' | 'cobrado') => {
    if (type === 'cancelado') {
      cancelledOrderIdsSetRef.current.add(id);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('el_patron_cancelled_order_ids', JSON.stringify(Array.from(cancelledOrderIdsSetRef.current)));
        } catch {}
      }
    } else {
      cobradoOrderIdsSetRef.current.add(id);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('el_patron_cobrado_order_ids', JSON.stringify(Array.from(cobradoOrderIdsSetRef.current)));
        } catch {}
      }
    }
  };

  // Liberación simultánea de mesa y comanda en memoria (0ms)
  const applyMesaLiberada = useCallback((payload: { id_mesa?: any; numero_mesa?: string; orderIds?: number[]; motivo?: 'cobrado' | 'cancelado' }) => {
    if (!payload) return;
    const { id_mesa, numero_mesa, orderIds = [], motivo = 'cobrado' } = payload;
    
    markMesaRecentlyFreed(id_mesa, numero_mesa);
    orderIds.forEach(id => persistFinalizedId(id, motivo));

    // 1. Inmediatamente liberar la mesa y mesas unidas/hijas
    setMesas(prev => {
      const targetMesa = prev.find(m =>
        (id_mesa !== undefined && id_mesa !== null && m.id_mesa !== undefined && m.id_mesa !== null && String(m.id_mesa) === String(id_mesa)) ||
        (numero_mesa && String(m.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim() === String(numero_mesa).toLowerCase().replace(/mesa\s+/gi, '').trim())
      );

      const baseMesas = targetMesa ? separateTablesInList(targetMesa, prev) : prev;

      const updated = baseMesas.map(m => {
        const matchId = (id_mesa !== undefined && id_mesa !== null && m.id_mesa !== undefined && m.id_mesa !== null && String(m.id_mesa) === String(id_mesa));
        const norm1 = String(m.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim();
        const norm2 = numero_mesa ? String(numero_mesa).toLowerCase().replace(/mesa\s+/gi, '').trim() : '';
        const matchNum = norm1 !== '' && norm2 !== '' && norm1 === norm2;
        const isPartChild = id_mesa !== undefined && id_mesa !== null && m.parent_id !== undefined && m.parent_id !== null && String(m.parent_id) === String(id_mesa);
        const isPartUnited = Boolean(targetMesa?.mesas_unidas && targetMesa.mesas_unidas.includes(m.id_mesa));
        if (matchId || matchNum || isPartChild || isPartUnited) {
          markMesaRecentlyFreed(m.id_mesa, m.numero_mesa);
          return { ...m, estado: 'libre' as const, comensales: undefined, parent_id: undefined, mesas_unidas: undefined };
        }
        return m;
      });

      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('el_patron_sheet_cache_mesas', JSON.stringify(updated));
        } catch {}
      }
      return updated;
    });

    // 2. Inmediatamente marcar comandas de esta mesa según motivo
    setPedidos(prev => prev.map(p => {
      const matchOrder = orderIds.includes(p.id_pedido);
      const matchTable = isSameTable(p, { id_mesa, numero_mesa });
      if (matchOrder || matchTable) {
        persistFinalizedId(p.id_pedido, motivo);
        if (motivo === 'cancelado') {
          return { ...p, estado_comanda: 'cancelado' as const };
        } else {
          return { ...p, estado_comanda: 'entregado_cobrado' as const };
        }
      }
      return p;
    }));

    // 3. Sincronizar cache de pedidos_cabecera en localStorage de forma inmediata
    if (typeof window !== 'undefined') {
      try {
        const cachedCabecera = window.localStorage.getItem('el_patron_sheet_cache_pedidos_cabecera');
        if (cachedCabecera) {
          const parsed = JSON.parse(cachedCabecera);
          if (Array.isArray(parsed)) {
            const updatedOrders = parsed.map((p: any) => {
              const matchOrder = orderIds.includes(p.id_pedido) || orderIds.includes(Number(p.id_pedido));
              const matchTable = isSameTable(p, { id_mesa, numero_mesa });
              if (matchOrder || matchTable) {
                return { ...p, estado_comanda: motivo === 'cancelado' ? 'cancelado' : 'entregado_cobrado' };
              }
              return p;
            });
            window.localStorage.setItem('el_patron_sheet_cache_pedidos_cabecera', JSON.stringify(updatedOrders));
          }
        }
      } catch {}
    }
  }, [markMesaRecentlyFreed]);

  const [isCajaOpen, setIsCajaOpen] = useState<boolean>(() => Boolean(cajaService.getOpenSession()));

  // Sincronización entre pestañas locales mediante BroadcastChannel y eventos
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncCajaStateFromStorage = () => {
      setIsCajaOpen(Boolean(cajaService.getOpenSession()));
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('el_patron_table_sync');
        broadcastChannelRef.current = bc;
        bc.onmessage = (event) => {
          if (!event.data) return;
          if (event.data.type === 'mesa_liberada' && event.data.payload) {
            applyMesaLiberada(event.data.payload);
          } else if (event.data.type === 'pedido_creado' && event.data.payload?.pedido) {
            const { pedido, id_mesa } = event.data.payload;
            setPedidos(prev => {
              if (prev.some(p => p.id_pedido === pedido.id_pedido)) {
                return prev.map(p => p.id_pedido === pedido.id_pedido ? pedido : p);
              }
              return [pedido, ...prev];
            });
            if (id_mesa) {
              setMesas(prev => prev.map(m => String(m.id_mesa) === String(id_mesa) ? { ...m, estado: 'ocupada' as const } : m));
            }
          } else if (event.data.type === 'caja_abierta' && event.data.payload) {
            cajaService.safeStorage.setItem('el_patron_caja_activa', JSON.stringify(event.data.payload));
            setIsCajaOpen(true);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('el_patron_caja_abierta', { detail: event.data.payload }));
            }
          } else if (event.data.type === 'caja_cerrada') {
            cajaService.safeStorage.removeItem('el_patron_caja_activa');
            setIsCajaOpen(false);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('el_patron_caja_cerrada', { detail: event.data.payload }));
            }
          }
        };
      }
    } catch (e) {
      console.warn('BroadcastChannel error:', e);
    }

    const handleLocalMesaLiberada = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail) {
        applyMesaLiberada(customEvent.detail);
      }
    };
    const handleCajaOpenedEvent = () => setIsCajaOpen(true);
    const handleCajaClosedEvent = () => setIsCajaOpen(false);
    const handleStorageEvent = (e: StorageEvent) => {
      if (!e.key || e.key === 'el_patron_caja_activa' || e.key === 'el_patron_ultimo_cierre_cerrado_id') {
        syncCajaStateFromStorage();
      }
    };

    window.addEventListener('el_patron_mesa_liberada', handleLocalMesaLiberada);
    window.addEventListener('el_patron_caja_abierta', handleCajaOpenedEvent);
    window.addEventListener('el_patron_caja_actualizada', syncCajaStateFromStorage);
    window.addEventListener('el_patron_caja_cerrada', handleCajaClosedEvent);
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      window.removeEventListener('el_patron_mesa_liberada', handleLocalMesaLiberada);
      window.removeEventListener('el_patron_caja_abierta', handleCajaOpenedEvent);
      window.removeEventListener('el_patron_caja_actualizada', syncCajaStateFromStorage);
      window.removeEventListener('el_patron_caja_cerrada', handleCajaClosedEvent);
      window.removeEventListener('storage', handleStorageEvent);
      if (bc) {
        try { bc.close(); } catch {}
        broadcastChannelRef.current = null;
      }
    };
  }, [applyMesaLiberada]);

  // 2. Data load and Realtime sync effect (runs on mount and whenever connection parameters update)
  useEffect(() => {
    if (showCover || !isStreamlitLoggedIn || !hasSupabaseSession || isDemoSession) return;

    let active = true;
    let channel: any = null;
    const client = getSupabaseClient();
    setOperationalDataStatus('loading');
    setOperationalDataError('');

    const reconcileOrder = (order: Pedido): Pedido => {
      if (cancelledOrderIdsSetRef.current.has(order.id_pedido)) {
        return { ...order, estado_comanda: 'cancelado' as const };
      }
      if (cobradoOrderIdsSetRef.current.has(order.id_pedido)) {
        return { ...order, estado_comanda: 'entregado_cobrado' as const };
      }
      return order;
    };

    const isRecentInFlightLocalOrder = (order: Pedido): boolean => {
      if (!order?.fecha_hora) return false;
      const ts = new Date(order.fecha_hora).getTime();
      return Number.isFinite(ts) && Math.abs(Date.now() - ts) <= 3 * 60 * 1000;
    };

    const mergeFreshPedidosWithInFlight = (refreshed: Pedido[], current: Pedido[]): Pedido[] => {
      const reconciled = refreshed.map(reconcileOrder);
      const processedIds = new Set<number>();
      const merged: Pedido[] = [];

      // 1. Procesar pedidos remotos, pero si el pedido local activo recién modificado tiene más ítems en vuelo, preservar la versión local más rica
      reconciled.forEach(remoteOrder => {
        processedIds.add(remoteOrder.id_pedido);
        const currentOrder = current.find(c => c.id_pedido === remoteOrder.id_pedido);
        if (
          currentOrder &&
          remoteOrder.estado_comanda !== 'cancelado' &&
          remoteOrder.estado_comanda !== 'entregado_cobrado' &&
          currentOrder.estado_comanda !== 'cancelado' &&
          currentOrder.estado_comanda !== 'entregado_cobrado' &&
          !cancelledOrderIdsSetRef.current.has(currentOrder.id_pedido) &&
          !cobradoOrderIdsSetRef.current.has(currentOrder.id_pedido)
        ) {
          const localItemCount = currentOrder.items?.length ?? 0;
          const remoteItemCount = remoteOrder.items?.length ?? 0;
          if (localItemCount > remoteItemCount) {
            merged.push({
              ...remoteOrder,
              items: currentOrder.items,
              observaciones: currentOrder.observaciones || remoteOrder.observaciones,
            });
            return;
          }
        }
        merged.push(remoteOrder);
      });

      // 2. Preservar únicamente pedidos activos locales recién creados (últimos 3 min) que aún no impactaron en Google Sheets
      current.forEach(localOrder => {
        if (
          !processedIds.has(localOrder.id_pedido) &&
          localOrder.estado_comanda !== 'cancelado' &&
          localOrder.estado_comanda !== 'entregado_cobrado' &&
          !cancelledOrderIdsSetRef.current.has(localOrder.id_pedido) &&
          !cobradoOrderIdsSetRef.current.has(localOrder.id_pedido) &&
          isRecentInFlightLocalOrder(localOrder)
        ) {
          merged.unshift(localOrder);
        }
      });

      return merged;
    };

    const healStaleOccupiedMesas = (rawMesas: Mesa[], activePedidosList: Pedido[]): Mesa[] => {
      const stale = findStaleOccupiedTables(rawMesas, activePedidosList);
      if (stale.length === 0) return rawMesas;
      const staleIds = new Set(stale.map(t => t.id_mesa));
      const sb = tryGetActiveSupabaseClient();
      if (sb) {
        sb.from('mesas')
          .update({
            estado: 'libre',
            comensales_actuales: null,
            updated_at: new Date().toISOString()
          })
          .in('id_mesa', Array.from(staleIds))
          .then(() => undefined, () => undefined);
      }
      return rawMesas.map(m =>
        staleIds.has(m.id_mesa)
          ? { ...m, estado: 'libre' as const, comensales: undefined }
          : m
      );
    };

    const loadData = async () => {
      try {
        const [
          savedUsuarios,
          rawDbMesas,
          fetchedInsumos,
          fetchedProducts,
          fetchedRecipes,
          rawDbPedidos,
          dbMermas,
        ] = await Promise.all([
          dbFetchUsuarios(),
          dbFetchMesas(true),
          dbFetchInsumos(),
          dbFetchProductosMenu(),
          dbFetchRecetas(),
          dbFetchPedidos(true),
          dbFetchMermas(),
        ]);

        let dbInsumos = fetchedInsumos;
        let dbProducts = fetchedProducts;
        let dbRecipes = fetchedRecipes;
        const dbPedidos = rawDbPedidos ? rawDbPedidos.map(reconcileOrder) : rawDbPedidos;
        const dbMesas = rawDbMesas
          ? reconcileFreshMesasWithRecentlyFreed(
              dbPedidos ? healStaleOccupiedMesas(rawDbMesas, dbPedidos) : rawDbMesas
            )
          : rawDbMesas;

        if (!active) return;

        if (savedUsuarios && savedUsuarios.length > 0) {
          setUsuarios(savedUsuarios);
        }
        setMesas(dbMesas ?? []);
        setInsumos(dbInsumos ?? []);
        setProductosMenu(dbProducts ?? []);
        setRecetas(dbRecipes ?? []);
        setPedidos(dbPedidos ?? []);
        setMermas(dbMermas ?? []);
        setOperationalDataStatus('ready');
        addLog('sistema', 'SISTEMA: Datos operativos listos.');

        const syncRemoteCajaState = (force = false) => {
          cajaService.findActiveSessionRemote(force).then(remoteCaja => {
            if (!active) return;
            const recentAction = Date.now() - cajaService.getLastCajaActionTimestamp() < 20_000;
            if (recentAction) {
              setIsCajaOpen(Boolean(cajaService.getOpenSession()));
              return;
            }

            if (remoteCaja && !cajaService.isCierreClosed(remoteCaja.id_cierre)) {
              cajaService.safeStorage.setItem('el_patron_caja_activa', JSON.stringify(remoteCaja));
              setIsCajaOpen(true);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('el_patron_caja_abierta', { detail: remoteCaja }));
              }
            } else if (!remoteCaja) {
              const localSession = cajaService.getOpenSession();
              if (localSession) {
                cajaService.safeStorage.removeItem('el_patron_caja_activa');
                setIsCajaOpen(false);
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('el_patron_caja_cerrada', { detail: { id_cierre: localSession.id_cierre } }));
                }
              } else {
                setIsCajaOpen(false);
              }
            }
          }).catch(err => {
            console.warn('[App.loadData] Sincronización remota de caja:', err);
          });
        };

        // Sincronización del estado de caja en tiempo real al ingresar al sistema
        syncRemoteCajaState(true);
      } catch (err) {
        console.warn('Carga de datos operativos resiliente:', err);
        if (active) {
          setMesas(prev => prev.length > 0 ? prev : INITIAL_MESAS);
          setInsumos(prev => prev.length > 0 ? prev : INITIAL_INSUMOS);
          setProductosMenu(prev => prev.length > 0 ? prev : INITIAL_PRODUCTOS_MENU);
          setRecetas(prev => prev.length > 0 ? prev : INITIAL_RECETAS_ESCANDALLO);
          setOperationalDataStatus('ready');
        }
      }
    };

    loadData();

    if (client) {
      const activeChannel = client.channel('realtime_pedidos_app');
      channel = activeChannel;
      activeChannelRef.current = activeChannel;

      // Simple debounce function to prevent multiple rapid database requests
      const debounce = <T extends (...args: any[]) => any>(fn: T, delay: number) => {
        let timeoutId: any = null;
        return (...args: Parameters<T>) => {
          if (timeoutId) clearTimeout(timeoutId);
          timeoutId = setTimeout(() => fn(...args), delay);
        };
      };

      const fetchAndSetPedidos = async () => {
        try {
          const refreshed = await dbFetchPedidos(true);
          if (refreshed !== null && active) {
            setPedidos(prev => {
              const next = mergeFreshPedidosWithInFlight(refreshed, prev);
              return arePedidosEquivalent(prev, next) ? prev : next;
            });
          }
        } catch (err) {
          console.warn('Realtime fetch for pedidos failed:', err);
        }
      };

      const fetchAndSetMesas = async () => {
        try {
          const refreshed = await dbFetchMesas(true);
          if (refreshed !== null && active) {
            const safeMesas = reconcileFreshMesasWithRecentlyFreed(refreshed);
            setMesas(prev => areMesasEquivalent(prev, safeMesas) ? prev : safeMesas);
          }
        } catch (err) {
          console.warn('Realtime fetch for mesas failed:', err);
        }
      };

      const debouncedFetchPedidos = debounce(fetchAndSetPedidos, 400);
      const debouncedFetchMesas = debounce(fetchAndSetMesas, 400);

      activeChannel
        .on('broadcast', { event: 'mesa_liberada' }, ({ payload }: any) => {
          if (active && payload) {
            applyMesaLiberada(payload);
          }
        })
        .on('broadcast', { event: 'pedido_creado' }, ({ payload }: any) => {
          if (active && payload?.pedido) {
            clearMesaRecentlyFreed(payload.id_mesa ?? payload.pedido.id_mesa, payload.pedido.numero_mesa);
            setPedidos(prev => {
              if (prev.some(p => p.id_pedido === payload.pedido.id_pedido)) {
                return prev.map(p => p.id_pedido === payload.pedido.id_pedido ? payload.pedido : p);
              }
              return [payload.pedido, ...prev];
            });
            if (payload.id_mesa) {
              setMesas(prev => prev.map(m => String(m.id_mesa) === String(payload.id_mesa) ? { ...m, estado: 'ocupada' as const } : m));
            }
          }
        })
        .on('broadcast', { event: 'caja_abierta' }, ({ payload }: any) => {
          if (payload && !cajaService.isCierreClosed(payload.id_cierre)) {
            cajaService.safeStorage.setItem('el_patron_caja_activa', JSON.stringify(payload));
            setIsCajaOpen(true);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('el_patron_caja_abierta', { detail: payload }));
            }
          }
        })
        .on('broadcast', { event: 'caja_cerrada' }, ({ payload }: any) => {
          if (payload?.id_cierre) {
            cajaService.markCierreClosed(payload.id_cierre);
          }
          cajaService.safeStorage.removeItem('el_patron_caja_activa');
          setIsCajaOpen(false);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('el_patron_caja_cerrada', { detail: payload }));
          }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pedidos_cabecera' }, () => {
          debouncedFetchPedidos();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'pedido_detalle' }, () => {
          debouncedFetchPedidos();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'mesas' }, async () => {
          debouncedFetchMesas();
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            console.log('Realtime subscription connected successfully.');
          }
        });
    }

    const handleSheetDataUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<{ table?: string }>;
      if (!customEvent.detail || customEvent.detail.table === 'mesas') {
        dbFetchMesas(false).then(refreshedMesas => {
          if (refreshedMesas !== null && active) {
            const safeMesas = reconcileFreshMesasWithRecentlyFreed(refreshedMesas);
            setMesas(prev => areMesasEquivalent(prev, safeMesas) ? prev : safeMesas);
          }
        }).catch(() => undefined);
      }
      if (!customEvent.detail || customEvent.detail.table === 'cierres_caja') {
        setIsCajaOpen(Boolean(cajaService.getOpenSession()));
      }
    };
    const handleSheetsSyncCompleted = () => {
      dbFetchMesas(false).then(refreshedMesas => {
        if (refreshedMesas !== null && active) {
          const safeMesas = reconcileFreshMesasWithRecentlyFreed(refreshedMesas);
          setMesas(prev => areMesasEquivalent(prev, safeMesas) ? prev : safeMesas);
        }
      }).catch(() => undefined);
      dbFetchPedidos(false).then(refreshedPedidos => {
        if (refreshedPedidos !== null && active) {
          setPedidos(prev => {
            const next = mergeFreshPedidosWithInFlight(refreshedPedidos, prev);
            return arePedidosEquivalent(prev, next) ? prev : next;
          });
        }
      }).catch(() => undefined);
      setIsCajaOpen(Boolean(cajaService.getOpenSession()));
    };

    window.addEventListener('el_patron_sheet_data_updated', handleSheetDataUpdated);
    window.addEventListener('el_patron_sheets_sync_completed', handleSheetsSyncCompleted);

    // Sincronización al volver a enfocar la pantalla o cambiar de pestaña
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && active) {
        dbFetchMesas(true).then(m => {
          if (m && active) {
            const safeMesas = reconcileFreshMesasWithRecentlyFreed(m);
            setMesas(prev => areMesasEquivalent(prev, safeMesas) ? prev : safeMesas);
          }
        }).catch(() => {});
        dbFetchPedidos(true).then(p => {
          if (p && active) {
            setPedidos(prev => {
              const next = mergeFreshPedidosWithInFlight(p, prev);
              return arePedidosEquivalent(prev, next) ? prev : next;
            });
          }
        }).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Heartbeat cada 6 segundos para reconciliar mesas y comandas silenciosamente
    const heartbeatTimer = setInterval(() => {
      if (!active || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
      dbFetchMesas(true).then(m => {
        if (m && active) {
          const safeMesas = reconcileFreshMesasWithRecentlyFreed(m);
          setMesas(prev => areMesasEquivalent(prev, safeMesas) ? prev : safeMesas);
        }
      }).catch(() => {});
      dbFetchPedidos(true).then(p => {
        if (p && active) {
          setPedidos(prev => {
            const next = mergeFreshPedidosWithInFlight(p, prev);
            return arePedidosEquivalent(prev, next) ? prev : next;
          });
        }
      }).catch(() => {});
    }, 6000);

    return () => {
      active = false;
      clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('el_patron_sheet_data_updated', handleSheetDataUpdated);
      window.removeEventListener('el_patron_sheets_sync_completed', handleSheetsSyncCompleted);
      if (client && channel) {
        client.removeChannel(channel).catch((err: any) => {
          console.warn('Failed to remove channel cleanly:', err);
        });
        activeChannelRef.current = null;
      }
    };
  }, [supabaseTrigger, showCover, isStreamlitLoggedIn, hasSupabaseSession, isDemoSession, addLog, applyMesaLiberada]);

  useEffect(() => {
    if (showCover || !isStreamlitLoggedIn || !isDemoSession) return;

    setUsuarios(INITIAL_USUARIOS.map(user => ({ ...user })));
    setMesas(INITIAL_MESAS.map(mesa => ({ ...mesa })));
    setInsumos(INITIAL_INSUMOS.map(insumo => ({ ...insumo })));
    dbFetchProductosMenu().then(menu => {
      if (menu && menu.length > 0) {
        setProductosMenu(menu);
      } else {
        setProductosMenu(INITIAL_PRODUCTOS_MENU.map(product => ({ ...product })));
      }
    }).catch(() => {
      setProductosMenu(INITIAL_PRODUCTOS_MENU.map(product => ({ ...product })));
    });
    setRecetas(INITIAL_RECETAS_ESCANDALLO.map(recipe => ({ ...recipe })));
    setPedidos(INITIAL_PEDIDOS.map(pedido => ({
      ...pedido,
      items: pedido.items.map(item => ({ ...item })),
    })));
    setMermas([]);
    setOperationalDataError('');
    setOperationalDataStatus('ready');
  }, [showCover, isStreamlitLoggedIn, isDemoSession]);

  // Sync completion callback handed to settings
  const handleSupabaseSync = (newData: {
    mesas?: Mesa[];
    insumos?: Insumo[];
    productosMenu?: ProductoMenu[];
    recetas?: RecetaEscandallo[];
    pedidos?: Pedido[];
    mermas?: Merma[];
  }) => {
    if (newData.mesas) setMesas(newData.mesas);
    if (newData.insumos) setInsumos(newData.insumos);
    if (newData.productosMenu) setProductosMenu(newData.productosMenu);
    if (newData.recetas) setRecetas(newData.recetas);
    if (newData.pedidos) setPedidos(newData.pedidos);
    if (newData.mermas) setMermas(newData.mermas);
  };

  // Terminal active configs & simulation states
  const [activeMozo, setActiveMozo] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('el_patron_active_mozo');
      if (saved) return saved;
    }
    return 'Facundo';
  });
  const [activeView, setActiveView] = useState<AppView>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('el_patron_active_view') as AppView;
      if (saved && !['proveedores', 'promociones', 'reservas', 'usuarios', 'backups'].includes(saved)) {
        return saved;
      }
    }
    return 'home';
  });
  const activeUser = useMemo(() => {
    const fromList = usuarios.find(usuario => usuario.nombre === activeMozo && usuario.activo !== false);
    if (fromList) return fromList;
    if (typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('el_patron_active_user');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && parsed.nombre) return parsed;
        }
      } catch {
        // ignore
      }
    }
    return usuarios.find(usuario => usuario.activo !== false) || INITIAL_USUARIOS[0];
  }, [usuarios, activeMozo]);

  const allowedViews = useMemo(() => {
    return getAllowedViews(activeUser.rol);
  }, [activeUser.rol]);

  const applyAuthenticatedSession = useCallback((session: {
    user?: {
      id?: string;
      email?: string | null;
      user_metadata?: Record<string, unknown>;
    };
  }) => {
    const linkedOperator = resolveSessionOperator(usuarios, session.user);
    setActiveMozo(currentOperator => {
      const operator = linkedOperator
        ?? resolveSessionOperator(usuarios, session.user, currentOperator);
      return operator?.nombre ?? currentOperator;
    });
    // Los eventos INITIAL_SESSION/TOKEN_REFRESHED no deben cambiar la vista ni
    // degradar permisos. El formulario de login ya valido el perfil operativo.
    if (linkedOperator) setIsStreamlitLoggedIn(true);
  }, [usuarios]);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) return;

    client.auth.getSession().then(({ data }) => {
      const isLocalSheetSession = typeof window !== 'undefined' &&
        window.localStorage.getItem('el_patron_session') === 'active' &&
        window.localStorage.getItem('el_patron_session_mode') === 'supabase';
      if (isLocalSheetSession && !data.session) {
        setHasSupabaseSession(true);
      } else {
        setHasSupabaseSession(Boolean(data.session));
      }
      if (data.session) applyAuthenticatedSession(data.session);
    }).catch(err => console.error('Auth session error:', err));
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      const isLocalSheetSession = typeof window !== 'undefined' &&
        window.localStorage.getItem('el_patron_session') === 'active' &&
        window.localStorage.getItem('el_patron_session_mode') === 'supabase';
      if (isLocalSheetSession && !session) {
        setHasSupabaseSession(true);
      } else {
        setHasSupabaseSession(Boolean(session));
      }
      if (session) applyAuthenticatedSession(session);
    });
    return () => listener.subscription.unsubscribe();
  }, [applyAuthenticatedSession, supabaseTrigger]);

  // Simulation Clock state (operational minutes passed)
const [minutosGlobal, setMinutosGlobal] = useState<number>(0);
  const [autoTimerRunning, setAutoTimerRunning] = useState<boolean>(false);

  // CORRECCIÓN TDZ: getSimulatedTimeStr DEBE estar DESPUÉS de minutosGlobal
  const getSimulatedTimeStr = useCallback(() => {
    const h = String(Math.floor((minutosGlobal + 720) / 60) % 24).padStart(2, '0');
    const m = String((minutosGlobal + 720) % 60).padStart(2, '0');
    return `${h}:${m} hs`;
  }, [minutosGlobal]);

  // Registro persistente de cantidades de bebidas descontadas por pedido para ajuste exacto en creación, edición, cobro y cancelación
  const bebidasStockLedgerRef = useRef<Record<string, Record<string, number>>>((() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('el_patron_bebidas_stock_ledger');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch {}
    }
    return {};
  })());

  const syncBeverageStockForOrder = useCallback((
    orderId: number | string,
    targetItems: Pedido['items'] | undefined,
    contextLabel?: string
  ) => {
    const orderKey = String(orderId);
    const snapshotProds = productosMenuRef.current;

    const targetQuantities: Record<string, number> = {};
    for (const item of targetItems || []) {
      if (!item || item.estado === 'cancelado' || (item.cantidad ?? 0) <= 0) continue;
      const rawItemId = String(item.id_producto || '').trim().toLowerCase();
      const rawItemName = String(item.nombre || '').trim().toLowerCase();
      const matchedProd = snapshotProds.find(p =>
        (rawItemId && p.id_producto.toLowerCase() === rawItemId) ||
        (rawItemName && p.nombre.trim().toLowerCase() === rawItemName)
      );
      if (matchedProd && (matchedProd.controla_stock || isBeverageProduct(matchedProd))) {
        targetQuantities[matchedProd.id_producto] = (targetQuantities[matchedProd.id_producto] || 0) + Number(item.cantidad || 0);
      }
    }

    const prevDiscounted = bebidasStockLedgerRef.current[orderKey] || {};
    const allProdIds = new Set([...Object.keys(prevDiscounted), ...Object.keys(targetQuantities)]);
    const deltasByProd: Record<string, number> = {};
    const updatesToPersist: Array<{ id: string; nombre: string; delta: number; stock_actual: number }> = [];

    for (const prodId of allProdIds) {
      const oldQty = prevDiscounted[prodId] || 0;
      const newQty = targetQuantities[prodId] || 0;
      const delta = newQty - oldQty;
      if (delta === 0) continue;
      deltasByProd[prodId] = delta;
      const prod = snapshotProds.find(p => p.id_producto === prodId);
      if (prod) {
        const nextStock = Math.max(0, (prod.stock_actual ?? 0) - delta);
        updatesToPersist.push({
          id: prod.id_producto,
          nombre: prod.nombre,
          delta,
          stock_actual: nextStock
        });
      }
    }

    if (Object.keys(targetQuantities).length > 0) {
      delete bebidasStockLedgerRef.current[orderKey];
      bebidasStockLedgerRef.current[orderKey] = targetQuantities;
      const keys = Object.keys(bebidasStockLedgerRef.current);
      if (keys.length > 300) {
        for (const oldKey of keys.slice(0, keys.length - 300)) {
          delete bebidasStockLedgerRef.current[oldKey];
        }
      }
    } else {
      delete bebidasStockLedgerRef.current[orderKey];
    }

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('el_patron_bebidas_stock_ledger', JSON.stringify(bebidasStockLedgerRef.current));
      } catch {}
    }

    if (Object.keys(deltasByProd).length === 0) {
      return;
    }

    setProductosMenu(prevProds =>
      prevProds.map(prod => {
        const delta = deltasByProd[prod.id_producto];
        if (!delta) return prod;
        return {
          ...prod,
          stock_actual: Math.max(0, (prod.stock_actual ?? 0) - delta),
          controla_stock: true
        };
      })
    );

    if (updatesToPersist.length > 0) {
      Promise.allSettled(
        updatesToPersist.map(u => menuService.update(u.id, { stock_actual: u.stock_actual, controla_stock: true }))
      ).catch(() => undefined);

      const summary = updatesToPersist
        .map(u => `${u.nombre} (${u.delta > 0 ? `-${u.delta}` : `+${Math.abs(u.delta)}`} → Stock: ${u.stock_actual})`)
        .join(', ');
      addLog('descuento_stock', `STOCK BEBIDAS${contextLabel ? ` (${contextLabel})` : ''}: Pedido #${orderId} — ${summary}`);
    }
  }, [addLog]);


  // --- Handlers for Waiter View (Terminal Mozo) ---
  const handleCrearPedido = useCallback(async (newPedidoData: Omit<Pedido, 'id_pedido' | 'fecha_hora' | 'minutos_transcurridos' | 'origen'> & { origen?: 'Mozo'; comensales?: number; idempotency_key?: string }) => {
    if (!cajaService.getOpenSession()) {
      setIsCajaOpen(false);
      toast.error('🔒 La Caja está cerrada. Debe realizar la Apertura de Caja antes de cargar pedidos en las mesas.');
      addLog('sistema', `BLOQUEADO: Intento de cargar pedido en ${newPedidoData.numero_mesa || `Mesa ${newPedidoData.id_mesa}`} con la Caja cerrada.`);
      return false;
    }

    const existingByKey = newPedidoData.idempotency_key
      ? pedidos.find(p => p.idempotency_key === newPedidoData.idempotency_key)
      : undefined;
    if (existingByKey) {
      if (!isDemoSession) {
        try {
          await orderTransactionService.saveOrder(
            existingByKey,
            newPedidoData.comensales || 2,
            permitirVentaSinStock
          );
        } catch (error) {
          toast.error(error instanceof Error ? error.message : 'No se pudo sincronizar la comanda.');
          return false;
        }
      }
      addLog('sistema', `PEDIDOS: Reintento sincronizado por idempotencia (${newPedidoData.idempotency_key}).`);
      return true;
    }

    const existingActivePedido = pedidos.find(p => {
      const match = isSameTable(p, newPedidoData) && 
        p.estado_comanda === 'pendiente';
      return match;
    });

    // Validar items con el motor de stock
    try {
      newPedidoData.items.forEach(item => stockEngine.validatePedidoItem(item));
    } catch (validationErr: any) {
      toast.error(validationErr.message);
      return false;
    }

    let updatedInsumos = insumos;
    let stockDescontado = false;
    let itemsDescontados: string[] = [];
    let alarmasBajoStock: string[] = [];

    const isAdvancedState = ['en_cocina', 'listo', 'entregado', 'entregado_cobrado'].includes(newPedidoData.estado_comanda || 'pendiente');

    if (isAdvancedState) {
      try {
        const dummyPedido: Pedido = {
          id_pedido: 0,
          ...newPedidoData,
          origen: newPedidoData.origen || 'Mozo',
          items: newPedidoData.items,
          fecha_hora: new Date(),
          minutos_transcurridos: 0,
          estado_comanda: newPedidoData.estado_comanda || 'pendiente'
        };
        const stockResult = stockEngine.deductStockForPedido(
          dummyPedido,
          insumos,
          recetas,
          permitirVentaSinStock
        );
        updatedInsumos = stockResult.updatedInsumos;
        stockDescontado = stockResult.itemsDescontados.length > 0;
        itemsDescontados = stockResult.itemsDescontados;
        alarmasBajoStock = stockResult.alarmasBajoStock;
      } catch (err: any) {
        toast.error(`No es posible crear pedido: ${err.message}`);
        return false;
      }
    }

    let finalPedido: Pedido;

    if (existingActivePedido) {
      const updatedItems = [...existingActivePedido.items];
      newPedidoData.items.forEach(newItem => {
        const existingItemIdx = updatedItems.findIndex(it => canMergePedidoItems(it, newItem, productosMenu));
        if (existingItemIdx > -1) {
          updatedItems[existingItemIdx] = {
            ...updatedItems[existingItemIdx],
            cantidad: updatedItems[existingItemIdx].cantidad + newItem.cantidad,
            precio_unitario: resolvePedidoItemUnitPrice(updatedItems[existingItemIdx], productosMenu),
            estado: 'pendiente'
          };
        } else {
          updatedItems.push({ ...newItem, estado: 'pendiente' });
        }
      });

      const mergedObs = [existingActivePedido.observaciones, newPedidoData.observaciones]
        .map(o => o?.trim())
        .filter(Boolean)
        .join(' | ');

      finalPedido = {
        ...existingActivePedido,
        items: updatedItems,
        mozo: existingActivePedido.mozo || newPedidoData.mozo || activeMozo,
        observaciones: mergedObs || undefined,
        estado_comanda: 'pendiente',
        idempotency_key: newPedidoData.idempotency_key || existingActivePedido.idempotency_key,
        stock_descontado: existingActivePedido.stock_descontado || stockDescontado,
        fecha_descuento_stock: existingActivePedido.fecha_descuento_stock || (stockDescontado ? new Date() : undefined)
      };

      setPedidos(prev => prev.map(p => p.id_pedido === existingActivePedido.id_pedido ? finalPedido : p));
      addLog('pedido_creado', `Mesa ${newPedidoData.numero_mesa} agregó a su pedido #${existingActivePedido.id_pedido} por ${finalPedido.mozo}. Nuevos items: ${newPedidoData.items.map(i => `${i.nombre} (x${i.cantidad})`).join(', ')}`);
    } else {
      const newId = createClientPedidoId(pedidos.map(p => p.id_pedido));
      finalPedido = {
        ...newPedidoData,
        id_pedido: newId,
        fecha_hora: new Date(),
        minutos_transcurridos: 0,
        origen: newPedidoData.origen || 'Mozo',
        stock_descontado: stockDescontado,
        fecha_descuento_stock: stockDescontado ? new Date() : undefined
      };

      setPedidos(prev => {
        const safeId = prev.some(p => p.id_pedido === finalPedido.id_pedido)
          ? createClientPedidoId(prev.map(p => p.id_pedido))
          : finalPedido.id_pedido;
        return [{ ...finalPedido, id_pedido: safeId }, ...prev];
      });
      addLog('pedido_creado', `Mesa ${newPedidoData.numero_mesa} generó pedido #${finalPedido.id_pedido} por ${finalPedido.mozo}. Items: ${newPedidoData.items.map(i => `${i.nombre} (x${i.cantidad})`).join(', ')}`);
    }

    clearMesaRecentlyFreed(newPedidoData.id_mesa, newPedidoData.numero_mesa);
    const occupiedAtIso = new Date().toISOString();
    const updatedMesas = mesas.map(m =>
      String(m.id_mesa) === String(newPedidoData.id_mesa)
        ? ({ ...m, estado: 'ocupada' as const, comensales: newPedidoData.comensales || 2, ocupada_desde: occupiedAtIso, updated_at: occupiedAtIso } as Mesa)
        : m
    );
    setMesas(updatedMesas);

    // Descuento y sincronización exacta de stock en productos_menu para bebidas de la comanda
    syncBeverageStockForOrder(finalPedido.id_pedido, finalPedido.items, 'COMANDA MOZO');

    // Difusión simultánea a caja y otros dispositivos
    const broadcastPayload = {
      pedido: finalPedido,
      id_mesa: newPedidoData.id_mesa,
      numero_mesa: newPedidoData.numero_mesa
    };

    if (broadcastChannelRef.current) {
      try {
        broadcastChannelRef.current.postMessage({ type: 'pedido_creado', payload: broadcastPayload });
      } catch {}
    }

    if (activeChannelRef.current) {
      try {
        activeChannelRef.current.send({
          type: 'broadcast',
          event: 'pedido_creado',
          payload: broadcastPayload
        }).catch?.(() => undefined);
      } catch {}
    }

    if (itemsDescontados.length > 0) {
      setInsumos(updatedInsumos);
      addLog('descuento_stock', `ESCANDALLO (AL MANDAR COMANDA): Pedido #${finalPedido.id_pedido} enviado a cocina. Insumos descontados: ${itemsDescontados.join(', ')}`);
    }

    alarmasBajoStock.forEach(nom => {
      addLog('alerta_stock', `CONTROL REPOSICIÓN: El insumo '${nom}' ha caído por debajo del stock de seguridad.`);
    });

    if (!isDemoSession) {
      try {
        await orderTransactionService.saveOrder(
          finalPedido,
          newPedidoData.comensales || 2,
          permitirVentaSinStock
        );
      } catch (error) {
        console.error('Error al persistir comanda en la nube:', error);
        toast.warning('La comanda se guardó en memoria y se sincronizará en segundo plano.');
      }
    }
    return true;
  }, [pedidos, insumos, recetas, productosMenu, addLog, mesas, permitirVentaSinStock, setMesas, setInsumos, setPedidos, activeMozo, isDemoSession, toast, syncBeverageStockForOrder]);

  const handleActualizarPedido = useCallback(async (
    idPedido: number,
    updatedFields: Partial<Pedido>
  ): Promise<boolean> => {
    if (updatedFields.estado_comanda !== 'cancelado' && !cajaService.getOpenSession()) {
      setIsCajaOpen(false);
      toast.error('🔒 La Caja está cerrada. Debe abrir la Caja antes de modificar o agregar productos al pedido.');
      return false;
    }

    const existingPedido = pedidos.find(p => p.id_pedido === idPedido);
    if (!existingPedido) {
      toast.error('Pedido no encontrado');
      return false;
    }

    // Si el pedido ya tenía stock descontado y los ítems cambiaron, reajustar con stockEngine
    if (existingPedido.stock_descontado && updatedFields.items) {
      try {
        const reverseResult = stockEngine.reverseStockForPedido(
          existingPedido,
          insumos,
          recetas
        );
        const dummyNewPedido: Pedido = {
          ...existingPedido,
          ...updatedFields,
          items: updatedFields.items
        };
        const deductResult = stockEngine.deductStockForPedido(
          dummyNewPedido,
          reverseResult.updatedInsumos,
          recetas,
          permitirVentaSinStock
        );
        setInsumos(deductResult.updatedInsumos);
        deductResult.alarmasBajoStock.forEach(nom => {
          addLog('alerta_stock', `CONTROL REPOSICIÓN: El insumo '${nom}' ha caído por debajo del stock de seguridad.`);
        });
      } catch (err: any) {
        console.warn('Advertencia ajustando inventario al editar comanda:', err);
      }
    }

    const finalPedido: Pedido = {
      ...existingPedido,
      ...updatedFields,
      id_pedido: idPedido
    };

    // Ajustar stock de bebidas en productos_menu si cambiaron los ítems o si se canceló el pedido
    if (updatedFields.estado_comanda === 'cancelado') {
      syncBeverageStockForOrder(idPedido, [], 'CANCELACIÓN COMANDA');
    } else if (updatedFields.items) {
      syncBeverageStockForOrder(idPedido, finalPedido.items, 'EDICIÓN COMANDA');
    }

    // 1. Actualizar estado local en memoria
    setPedidos(prev => prev.map(p => p.id_pedido === idPedido ? finalPedido : p));

    // 2. Transmisión simultánea a cocina y caja por BroadcastChannel y Supabase Realtime
    const broadcastPayload = {
      pedido: finalPedido,
      id_mesa: finalPedido.id_mesa,
      numero_mesa: finalPedido.numero_mesa
    };

    if (broadcastChannelRef.current) {
      try {
        broadcastChannelRef.current.postMessage({ type: 'pedido_creado', payload: broadcastPayload });
      } catch {}
    }

    if (activeChannelRef.current) {
      try {
        activeChannelRef.current.send({
          type: 'broadcast',
          event: 'pedido_creado',
          payload: broadcastPayload
        }).catch?.(() => undefined);
      } catch {}
    }

    addLog('sistema', `PEDIDO EDITADO: Pedido #${idPedido} de ${finalPedido.numero_mesa} modificado por ${activeMozo}. Ítems: ${finalPedido.items.map(i => `${i.nombre} (x${i.cantidad})`).join(', ')}`);

    // 3. Persistir cambios en base de datos remota
    if (!isDemoSession) {
      try {
        await pedidosService.update(idPedido, updatedFields);
      } catch (error) {
        console.error('Error persistiendo comanda editada:', error);
        toast.warning('El pedido se actualizó localmente pero hubo un retraso al sincronizar en la nube.');
      }
    }

    return true;
  }, [pedidos, insumos, recetas, permitirVentaSinStock, activeMozo, isDemoSession, addLog, toast, syncBeverageStockForOrder]);

  const handleMozoChange = (mozo: string) => {
    const nextUser = usuarios.find(usuario => usuario.nombre.toLowerCase() === mozo.toLowerCase() && usuario.activo !== false)
      || { id_usuario: 100, nombre: mozo, apellido: '', username: mozo.toLowerCase(), password: '', rol: 'mozo' as const, activo: true };
    setActiveMozo(nextUser.nombre);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('el_patron_active_mozo', nextUser.nombre);
      window.localStorage.setItem('el_patron_active_user', JSON.stringify(nextUser));
    }
    addLog('sistema', `SESIÓN: Usuario operativo actualizado a ${nextUser.nombre} (${nextUser.rol}).`);
  };

  const handleRefreshSalon = useCallback(async () => {
    if (isDemoSession || !hasSupabaseSession) return;
    try {
      const [freshMesas, freshPedidos] = await Promise.all([
        dbFetchMesas(true),
        dbFetchPedidos(true)
      ]);
      let nextPedidosSnapshot: Pedido[] | null = null;
      if (freshPedidos) {
        setPedidos(prev => {
          const reconciled = freshPedidos.map(order => {
            if (cancelledOrderIdsSetRef.current.has(order.id_pedido)) {
              return { ...order, estado_comanda: 'cancelado' as const };
            }
            if (cobradoOrderIdsSetRef.current.has(order.id_pedido)) {
              return { ...order, estado_comanda: 'entregado_cobrado' as const };
            }
            return order;
          });
          const processedIds = new Set<number>();
          const merged: Pedido[] = [];
          reconciled.forEach(remoteOrder => {
            processedIds.add(remoteOrder.id_pedido);
            const currentOrder = prev.find(c => c.id_pedido === remoteOrder.id_pedido);
            if (
              currentOrder &&
              remoteOrder.estado_comanda !== 'cancelado' &&
              remoteOrder.estado_comanda !== 'entregado_cobrado' &&
              currentOrder.estado_comanda !== 'cancelado' &&
              currentOrder.estado_comanda !== 'entregado_cobrado' &&
              (currentOrder.items?.length ?? 0) > (remoteOrder.items?.length ?? 0)
            ) {
              merged.push({
                ...remoteOrder,
                items: currentOrder.items,
                observaciones: currentOrder.observaciones || remoteOrder.observaciones,
              });
              return;
            }
            merged.push(remoteOrder);
          });
          prev.forEach(localOrder => {
            const ts = localOrder?.fecha_hora ? new Date(localOrder.fecha_hora).getTime() : 0;
            const isRecent = Number.isFinite(ts) && Math.abs(Date.now() - ts) <= 3 * 60 * 1000;
            if (
              !processedIds.has(localOrder.id_pedido) &&
              localOrder.estado_comanda !== 'cancelado' &&
              localOrder.estado_comanda !== 'entregado_cobrado' &&
              !cancelledOrderIdsSetRef.current.has(localOrder.id_pedido) &&
              !cobradoOrderIdsSetRef.current.has(localOrder.id_pedido) &&
              isRecent
            ) {
              merged.unshift(localOrder);
            }
          });
          nextPedidosSnapshot = merged;
          return arePedidosEquivalent(prev, merged) ? prev : merged;
        });
      }
      if (freshMesas) {
        const stale = nextPedidosSnapshot ? findStaleOccupiedTables(freshMesas, nextPedidosSnapshot) : [];
        const staleIds = new Set(stale.map(t => t.id_mesa));
        const cleanedMesas = staleIds.size > 0
          ? freshMesas.map(m => staleIds.has(m.id_mesa) ? { ...m, estado: 'libre' as const, comensales: undefined } : m)
          : freshMesas;
        const safeMesas = reconcileFreshMesasWithRecentlyFreed(cleanedMesas);
        setMesas(prev => areMesasEquivalent(prev, safeMesas) ? prev : safeMesas);
      }
    } catch {
      // Silencioso si hay microcorte
    }
  }, [isDemoSession, hasSupabaseSession, reconcileFreshMesasWithRecentlyFreed]);

  // NUEVO: Validación estricta en el método de navegación
  const handleNavigate = (view: AppView) => {
    if (['proveedores', 'promociones', 'reservas', 'usuarios', 'backups'].includes(view)) {
      setActiveView('home');
      if (typeof window !== 'undefined') window.localStorage.setItem('el_patron_active_view', 'home');
      return;
    }
    if (!canAccessView(activeUser.rol, view)) {
      toast.warning(`El rol ${activeUser.rol} no tiene permiso para abrir este módulo.`);
      setActiveView('home');
      if (typeof window !== 'undefined') window.localStorage.setItem('el_patron_active_view', 'home');
      setIsSidebarCollapsed(true);
      return;
    }
    setActiveView(view);
    if (typeof window !== 'undefined') window.localStorage.setItem('el_patron_active_view', view);
    setIsSidebarCollapsed(true);
    if (view === 'mozo' || view === 'mesas') {
      void handleRefreshSalon();
    }
  };

  const handleLoginSuccess = (user: Usuario, mode: 'demo' | 'supabase') => {
    window.localStorage.setItem('el_patron_session', 'active');
    window.localStorage.setItem('el_patron_session_mode', mode);
    window.localStorage.setItem('el_patron_active_mozo', user.nombre);
    window.localStorage.setItem('el_patron_active_user', JSON.stringify(user));
    window.localStorage.setItem('el_patron_active_view', 'home');
    setIsDemoSession(mode === 'demo');
    if (mode === 'supabase') {
      setHasSupabaseSession(true);
    }
    setActiveMozo(user.nombre);
    setActiveView('home');
    setOperationalDataStatus('loading');
    setOperationalDataError('');

    setPostLoginLoading(true);

    const chunksToPreload = [
      import('./components/HomeMenuModule'),
    ];

    Promise.allSettled(chunksToPreload).finally(() => {
      setTimeout(() => {
        setPostLoginLoading(false);
        setIsStreamlitLoggedIn(true);
      }, 50);
    });
  };

  const handleLogout = () => {
    window.localStorage.removeItem('el_patron_session');
    window.localStorage.removeItem('el_patron_session_mode');
    window.localStorage.removeItem('el_patron_active_mozo');
    window.localStorage.removeItem('el_patron_active_user');
    window.localStorage.removeItem('el_patron_active_view');
    getSupabaseClient()?.auth.signOut().catch(() => undefined);
    setOperationalDataStatus('idle');
    setHasSupabaseSession(false);
    setIsDemoSession(false);
    setIsStreamlitLoggedIn(false);
    setShowCover(false);
  };

  const handleLogoClickToLogin = () => {
    window.localStorage.removeItem('el_patron_session');
    window.localStorage.removeItem('el_patron_session_mode');
    window.localStorage.removeItem('el_patron_active_mozo');
    window.localStorage.removeItem('el_patron_active_user');
    window.localStorage.removeItem('el_patron_active_view');
    getSupabaseClient()?.auth.signOut().catch(() => undefined);
    setOperationalDataStatus('idle');
    setHasSupabaseSession(false);
    setIsDemoSession(false);
    setIsStreamlitLoggedIn(false);
    setShowCover(false);
  };

  // --- Handlers for Kitchen View ---
  const handleCambiarEstadoPedido = async (idPedido: number, nuevoEstado: Pedido['estado_comanda']) => {
    const pObj = pedidos.find(p => p.id_pedido === idPedido);
    if (!pObj) return;

    if (nuevoEstado === 'cancelado') {
      syncBeverageStockForOrder(idPedido, [], 'CANCELACIÓN COMANDA');
    } else if (nuevoEstado === 'entregado_cobrado') {
      syncBeverageStockForOrder(idPedido, pObj.items, 'COBRO COMANDA');
    }

    if (!isDemoSession) {
      if (nuevoEstado === 'en_cocina' && (!pObj.items || pObj.items.length === 0)) {
        toast.error('No se puede enviar a cocina un pedido vacío.');
        return;
      }
      if (nuevoEstado === 'cancelado') {
        persistFinalizedId(idPedido, 'cancelado');
      } else if (nuevoEstado === 'entregado_cobrado') {
        persistFinalizedId(idPedido, 'cobrado');
      }
      if (pObj) {
        try {
          const totalOrder = (pObj.items || []).reduce((acc, item) => {
            const pm = productosMenu.find(pr => pr.id_producto === item.id_producto);
            return acc + ((item.precio_unitario ?? pm?.precio_venta ?? 0) * item.cantidad);
          }, 0);
          await sheetUpsertRow('pedidos_cabecera', {
            id_pedido: pObj.id_pedido,
            id_mesa: pObj.id_mesa,
            numero_mesa: pObj.numero_mesa,
            mozo: pObj.mozo,
            estado_comanda: nuevoEstado,
            fecha_hora: getArgentinaDateTimeString(pObj.fecha_hora),
            total: totalOrder,
            observaciones: pObj.observaciones || '',
            items: JSON.stringify(pObj.items || [])
          });
        } catch (sheetErr) {
          console.warn(`[handleCambiarEstadoPedido] Error actualizando comanda #${idPedido} en Google Sheets:`, sheetErr);
        }
      }
      try {
        await orderTransactionService.transitionOrder(idPedido, nuevoEstado, permitirVentaSinStock);
        const [remotePedidos, remoteMesas, remoteInsumos] = await Promise.all([
          dbFetchPedidos(),
          dbFetchMesas(),
          dbFetchInsumos()
        ]);
        setPedidos(remotePedidos);
        setMesas(remoteMesas);
        setInsumos(remoteInsumos);
        addLog(
          'comanda_estado',
          `COMANDA #${idPedido} para ${pObj.numero_mesa}: Estado cambiado a ${nuevoEstado.toUpperCase()}`,
          {
            terminal: 'KDS',
            entidad_id: String(idPedido),
            estado_anterior: pObj.estado_comanda,
            estado_nuevo: nuevoEstado,
            duracion_segundos: Math.max(0, pObj.minutos_transcurridos * 60)
          }
        );
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'No se pudo cambiar el estado de la comanda.');
      }
      return;
    }

    if (nuevoEstado === 'en_cocina' && pObj) {
      if (!pObj.items || pObj.items.length === 0) {
        toast.error("Error: No se puede enviar a cocina un pedido vacío (sin productos).");
        addLog('sistema', `RECHAZADO: Intento de enviar a cocina el pedido vacío #${idPedido}`);
        return;
      }

      if (pObj.stock_descontado) {
        console.log(`[Escandallo] El pedido #${idPedido} ya tiene stock descontado.`);
      } else {
        try {
          const result = stockEngine.deductStockForPedido(
            pObj,
            insumos,
            recetas,
            permitirVentaSinStock
          );
          
          setInsumos(result.updatedInsumos);
          if (result.itemsDescontados.length > 0) {
            addLog('descuento_stock', `ESCANDALLO: Pedido #${idPedido} cambió a EN_COCINA. Descuento automático de: ${result.itemsDescontados.join(', ')}`);
          }
          result.alarmasBajoStock.forEach(alertStr => {
            addLog('alerta_stock', `CRÍTICO REPOSICIÓN: El insumo '${alertStr}' cayó por debajo del stock mínimo estipulado.`);
          });
        } catch (err: any) {
          toast.error(`No es posible iniciar cocción: ${err.message}`);
          addLog('alerta_stock', `RECHAZADO FUEGO: Pedido #${idPedido} bloqueado por falta de stock. ${err.message}`);
          return;
        }
      }
    }

    if (nuevoEstado === 'cancelado' && pObj) {
      if (pObj.stock_descontado) {
        try {
          const result = stockEngine.reverseStockForPedido(
            pObj,
            insumos,
            recetas
          );
          
          setInsumos(result.updatedInsumos);
          if (result.itemsReversados.length > 0) {
            addLog('descuento_stock', `REVERSO ESCANDALLO: Pedido #${idPedido} CANCELADO. Reintegro automático de: ${result.itemsReversados.join(', ')}`);
          }
        } catch (err: any) {
          console.error('Failed to reverse stock:', err);
        }
      } else {
        addLog('sistema', `CANCELACIÓN: Pedido #${idPedido} cancelado sin descuento de stock previo.`);
      }
    }

    setPedidos(prev => prev.map(p => {
      if (p.id_pedido === idPedido) {
        const updatedItems = p.items.map(it => {
          const itemEstado = it.estado ?? 'pendiente';
          let nextEstado = itemEstado;
          if (nuevoEstado === 'en_cocina' && itemEstado === 'pendiente') {
            nextEstado = 'en_cocina';
          } else if (nuevoEstado === 'listo' && (itemEstado === 'pendiente' || itemEstado === 'en_cocina')) {
            nextEstado = 'listo';
          } else if ((nuevoEstado === 'entregado' || nuevoEstado === 'entregado_cobrado') && (itemEstado === 'pendiente' || itemEstado === 'en_cocina' || itemEstado === 'listo')) {
            nextEstado = 'entregado';
          } else if (nuevoEstado === 'cancelado') {
            nextEstado = 'cancelado';
          }
          return { ...it, estado: nextEstado };
        });
        const updated: Pedido = { ...p, estado_comanda: nuevoEstado, items: updatedItems };
        if (nuevoEstado === 'en_cocina') {
          updated.fecha_inicio_cocina = new Date();
          if (!p.stock_descontado) {
            updated.stock_descontado = true;
            updated.fecha_descuento_stock = new Date();
          }
        }
        if (nuevoEstado === 'listo') {
          updated.segundos_en_listo = 0;
          updated.fecha_listo = new Date();
          if (p.fecha_inicio_cocina) {
            const diffMs = new Date(updated.fecha_listo).getTime() - new Date(p.fecha_inicio_cocina).getTime();
            updated.tiempo_despacho_minutos = Math.max(1, Math.round(diffMs / 60000));
          }
        }
        if (nuevoEstado === 'cancelado') {
          updated.stock_descontado = false;
          updated.fecha_descuento_stock = undefined;
        }
        return updated;
      }
      return p;
    }));

    const mStr = pObj ? ` para ${pObj.numero_mesa}` : '';
    addLog(
      'comanda_estado',
      `COMANDA #${idPedido}${mStr}: Estado cambiado a ${nuevoEstado.toUpperCase()}`,
      {
        terminal: 'KDS',
        entidad_id: String(idPedido),
        estado_anterior: pObj?.estado_comanda,
        estado_nuevo: nuevoEstado,
        duracion_segundos: pObj ? Math.max(0, pObj.minutos_transcurridos * 60) : undefined,
      },
    );

    if ((nuevoEstado === 'entregado_cobrado' || nuevoEstado === 'cancelado') && pObj) {
      const updatedMesas = mesas.map(m => m.id_mesa === pObj.id_mesa ? { ...m, estado: 'libre' as const, comensales: undefined } : m);
      setMesas(updatedMesas);
    }
  };

  const handleProducirPedidoConEscandallo = (idPedido: number) => {
    handleCambiarEstadoPedido(idPedido, 'listo');
  };

  // --- Handlers for Cashier View (Caja & Cierre) ---
  const handleFacturarMesa = useCallback(async (idPedido: number, alreadyUpdatedInCaja: boolean = false) => {
    let target = pedidos.find(p => String(p.id_pedido) === String(idPedido));
    if (!target) {
      target = pedidos.find(p => String(p.id_mesa) === String(idPedido) && p.estado_comanda !== 'entregado_cobrado');
    }
    if (!target) return;

    const targetMesa = mesas.find(m => 
      (m.id_mesa !== undefined && m.id_mesa !== null && target.id_mesa !== undefined && target.id_mesa !== null && String(m.id_mesa) === String(target.id_mesa)) ||
      (String(m.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim() === String(target.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim())
    );

    const ordersToBill = pedidos.filter(p => 
      (isSameTable(p, target) || (targetMesa ? doesOrderBelongToTable(p, targetMesa) : false)) && 
      p.estado_comanda !== 'entregado_cobrado' && 
      p.estado_comanda !== 'cancelado'
    );

    const orderIds = ordersToBill.map(o => o.id_pedido);
    if (!orderIds.includes(target.id_pedido)) {
      orderIds.push(target.id_pedido);
    }

    // Asegurar que todas las bebidas de las comandas cobradas tengan su stock descontado y persistido en Stock Bebidas
    const ordersToSyncBeverages = [...ordersToBill];
    if (!ordersToSyncBeverages.some(o => o.id_pedido === target.id_pedido)) {
      ordersToSyncBeverages.push(target);
    }
    ordersToSyncBeverages.forEach(order => {
      syncBeverageStockForOrder(order.id_pedido, order.items, 'COBRO CAJA');
    });

    const payload = {
      id_mesa: target.id_mesa,
      numero_mesa: target.numero_mesa,
      orderIds
    };

    // 1. APLICAR LOCALMENTE DE FORMA INMEDIATA (0ms)
    applyMesaLiberada(payload);

    // 2. TRANSMITIR INMEDIATAMENTE POR BROADCASTCHANNEL (otra pestaña en el mismo navegador/equipo)
    if (broadcastChannelRef.current) {
      try {
        broadcastChannelRef.current.postMessage({ type: 'mesa_liberada', payload });
      } catch (bcErr) {
        console.warn('BroadcastChannel sync error:', bcErr);
      }
    }

    // 3. TRANSMITIR INMEDIATAMENTE POR SUPABASE REALTIME (dispositivos mozos, celulares, tablets)
    if (activeChannelRef.current) {
      try {
        activeChannelRef.current.send({
          type: 'broadcast',
          event: 'mesa_liberada',
          payload
        }).catch?.(() => undefined);
      } catch (rtErr) {
        console.warn('Supabase Realtime broadcast error:', rtErr);
      }
    }

    // 4. DISPARAR EVENTO LOCAL EN VENTANA
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('el_patron_mesa_liberada', { detail: payload }));
    }

    const mesaIdToFree = target.id_mesa ?? targetMesa?.id_mesa;

    const affectedMesas = mesas.filter(m => {
      const matchId = (m.id_mesa !== undefined && m.id_mesa !== null && target.id_mesa !== undefined && target.id_mesa !== null && String(m.id_mesa) === String(target.id_mesa));
      const norm1 = String(m.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim();
      const norm2 = String(target.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim();
      const matchNum = norm1 !== '' && norm2 !== '' && norm1 === norm2;
      const isPartChild = m.parent_id !== undefined && m.parent_id !== null && String(m.parent_id) === String(target.id_mesa);
      const isPartUnited = Boolean(targetMesa?.mesas_unidas && targetMesa.mesas_unidas.includes(m.id_mesa));
      return matchId || matchNum || isPartChild || isPartUnited;
    }).map(m => ({ ...m, estado: 'libre' as const, comensales: undefined, mesas_unidas: undefined, parent_id: undefined }));

    // Persistencia remota asíncrona en segundo plano (0ms de latencia en la pantalla)
    (async () => {
      if (!isDemoSession) {
        try {
          await orderTransactionService.closeOrders(orderIds, permitirVentaSinStock);
        } catch (error) {
          console.warn('Supabase closeOrders omitido por permisos/red:', error);
        }
      }

      // Actualizar directamente la tabla 'mesas' en Supabase para evitar estados inconsistentes
      try {
        const supabase = tryGetActiveSupabaseClient();
        if (supabase) {
          const idsToUpdate = affectedMesas.map(m => Number(m.id_mesa)).filter(Boolean);
          if (idsToUpdate.length === 0 && mesaIdToFree) {
            idsToUpdate.push(Number(mesaIdToFree));
          }
          for (const mid of idsToUpdate) {
            await supabase.from('mesas').update({
              estado: 'libre',
              comensales: null,
              comensales_actuales: null,
              parent_id: null,
              mesas_unidas: [],
              updated_at: new Date().toISOString()
            }).eq('id_mesa', mid);
          }
        }
      } catch (sbErr) {
        console.warn('Error directo actualizando mesa cobrada en Supabase:', sbErr);
      }

      // Persistir comandas cerradas en Google Sheets concurrentemente sin bloqueos en cascada
      const ordersToPersist = [...ordersToBill];
      if (!ordersToPersist.some(o => o.id_pedido === target.id_pedido)) {
        ordersToPersist.push(target);
      }

      await Promise.allSettled(ordersToPersist.map(async (order) => {
        try {
          const totalOrder = (order.items || []).reduce((acc, item) => {
            const pm = productosMenu.find(pr => pr.id_producto === item.id_producto);
            return acc + ((item.precio_unitario ?? pm?.precio_venta ?? 0) * item.cantidad);
          }, 0);

          await sheetUpsertRow('pedidos_cabecera', {
            id_pedido: order.id_pedido,
            id_mesa: order.id_mesa,
            numero_mesa: order.numero_mesa,
            mozo: order.mozo,
            estado_comanda: 'entregado_cobrado',
            fecha_hora: getArgentinaDateTimeString(order.fecha_hora),
            total: totalOrder,
            observaciones: order.observaciones || '',
            items: JSON.stringify(order.items || [])
          });
        } catch (err) {
          console.warn(`Error al actualizar comanda #${order.id_pedido} en Google Sheets:`, err);
        }
      }));

      try {
        await dbUpsertMesas(affectedMesas);
      } catch (err) {
        console.warn('Error sincronizando mesa cobrada con Supabase:', err);
      }
    })();

    addLog('sistema', `CAJA: Facturación completa cobrada correctamente de la mesa ${target.numero_mesa} por Pedido(s) #${orderIds.join(', #')}`);

    // Completar automáticamente la reserva asociada para el día de hoy
    const today = argentinaDateIso();
    reservasService.listByFecha(today).then(todayReservas => {
      const matchRes = todayReservas.find(r => {
        const matchId = (r.id_mesa !== undefined && r.id_mesa !== null && target.id_mesa !== undefined && target.id_mesa !== null && String(r.id_mesa) === String(target.id_mesa));
        const norm1 = String(r.nombre_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim();
        const norm2 = String(target.numero_mesa || '').toLowerCase().replace(/mesa\s+/gi, '').trim();
        const matchNum = norm1 !== '' && norm1 === norm2;
        return (matchId || matchNum) && (r.estado === 'sentada' || r.estado === 'confirmada');
      });
      if (matchRes) {
        reservasService.update(matchRes.id_reserva, { estado: 'completada' }).then(() => {
          addLog('sistema', `RESERVA: Completada automáticamente para Mesa ${target.numero_mesa} al cobrar la comanda.`);
        }).catch(err => {
          console.error('Error updating reservation to completada:', err);
        });
      }
    }).catch(err => {
      console.error('Error listing today reservations:', err);
    });

    if (!alreadyUpdatedInCaja) {
      // Registrar inmediatamente cada plato y bebida en ventas_platos / Excel (deduplicado por idPedido)
      ordersToSyncBeverages.forEach(order => {
        if (order.items && order.items.length > 0) {
          const mappedItems = order.items.map(item => {
            const pm = productosMenu.find(pr => pr.id_producto === item.id_producto);
            const unitPrice = item.precio_unitario ?? pm?.precio_venta ?? 0;
            return {
              id_producto: item.id_producto,
              nombre: item.nombre || pm?.nombre || 'Plato',
              cantidad: item.cantidad,
              precio_unitario: unitPrice,
              subtotal: unitPrice * item.cantidad,
              categoria: pm?.categoria || 'General'
            };
          });
          ventasPlatosService.recordSaleItems(mappedItems, {
            numeroMesa: order.numero_mesa || target.numero_mesa,
            mozo: order.mozo || activeMozo,
            cajero: activeMozo,
            idPedido: order.id_pedido
          }).catch(err => {
            console.warn('Error registrando platos vendidos en cierre directo:', err);
          });
        }
      });

      // Protección contra duplicación: si ya existe una factura para este pedido, no recrearla
      try {
        const existingLocal = typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem('el_patron_facturas_pendientes') || '[]') : [];
        if (Array.isArray(existingLocal) && existingLocal.some((f: any) => String(f.id_pedido) === String(target.id_pedido))) {
          return;
        }
      } catch {}

      const totalPedido = ordersToBill.reduce((sum, order) => {
        const orderSum = (order.items || []).reduce((itemSum, item) => {
          const pm = productosMenu.find(pr => pr.id_producto === item.id_producto);
          const price = item.precio_unitario ?? pm?.precio_venta ?? 0;
          return itemSum + (price * item.cantidad);
        }, 0);
        return sum + orderSum;
      }, 0);

      cajaService.updateSales(totalPedido, { efectivo: totalPedido }).catch(err => {
        console.error('Error updating sales in cajaService during direct billing:', err);
      });

      const nroTicket = `T-${Date.now().toString().slice(-6)}`;
      const facturaId = `fac_${Date.now()}_${idPedido}`;
      
      sheetUpsertRow('facturas', {
        id_factura: facturaId,
        id_pedido: target.id_pedido,
        numero_factura: nroTicket,
        total: totalPedido,
        tipo_comprobante: 'Ticket Consumo',
        metodo_pago: 'Efectivo',
        cuit_cliente: '',
        cliente_nombre: 'Consumidor Final',
        fecha_emision: getArgentinaDateTimeString(),
        fiscal_status: 'authorized'
      }).catch(err => console.warn('Error registrando factura en Google Sheets:', err));

      sheetUpsertRow('pagos', {
        id_pago: `pag_${Date.now()}_${idPedido}`,
        id_factura: facturaId,
        monto: totalPedido,
        metodo: 'efectivo',
        fecha: getArgentinaDateTimeString()
      }).catch(err => console.warn('Error registrando pago en Google Sheets:', err));

      sheetUpsertRow('caja_ledger', {
        id_ledger: `caj_${Date.now()}_${idPedido}`,
        concepto: `Cobro Mesa ${target.numero_mesa}`,
        monto: totalPedido,
        tipo: 'ingreso_venta',
        fecha: getArgentinaDateTimeString()
      }).catch(err => console.warn('Error registrando ledger en Google Sheets:', err));
    }
  }, [pedidos, mesas, productosMenu, addLog, isDemoSession, permitirVentaSinStock, applyMesaLiberada, syncBeverageStockForOrder, activeMozo]);

  // --- Handlers para Unión y Desunión de Mesas ---
  const handleUnirMesas = useCallback(async (idMesa1: number | number[], idMesa2?: number | number[]) => {
    const rawIds: number[] = [];
    if (Array.isArray(idMesa1)) {
      rawIds.push(...idMesa1);
    } else if (typeof idMesa1 === 'number') {
      rawIds.push(idMesa1);
    }
    if (Array.isArray(idMesa2)) {
      rawIds.push(...idMesa2);
    } else if (typeof idMesa2 === 'number') {
      rawIds.push(idMesa2);
    }

    const uniqueIds = Array.from(new Set(rawIds));
    if (uniqueIds.length < 2) return;

    const tablesToUnite = uniqueIds.map(id => mesas.find(m => m.id_mesa === id)).filter((m): m is Mesa => Boolean(m));
    if (tablesToUnite.length < 2) return;

    const nextMesas = uniteTablesInList(tablesToUnite, mesas);
    setMesas(nextMesas);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('el_patron_sheet_cache_mesas', JSON.stringify(nextMesas));
      } catch {}
    }

    const affectedIds = new Set<number>();
    tablesToUnite.forEach(t => {
      affectedIds.add(t.id_mesa);
      if (t.mesas_unidas) t.mesas_unidas.forEach(id => affectedIds.add(id));
      if (t.parent_id) affectedIds.add(t.parent_id);
    });

    try {
      const changedMesas = nextMesas.filter(m => affectedIds.has(m.id_mesa));
      await dbUpsertMesas(changedMesas);
    } catch (err) {
      console.warn('Error sincronizando mesas unidas con Google Sheets:', err);
    }

    const names = tablesToUnite.map(m => m.numero_mesa);
    const combinedName = formatUnitedTableName(names);
    addLog('sistema', `MESAS: ${names.join(', ')} unidas. Identificador: ${combinedName}`);
  }, [mesas, addLog]);

  const handleDesunirMesas = useCallback(async (idMesa: number) => {
    const target = mesas.find(m => m.id_mesa === idMesa);
    if (!target) return;
    const affectedIds = new Set<number>([target.id_mesa]);
    if (target.parent_id) affectedIds.add(target.parent_id);
    if (target.mesas_unidas) target.mesas_unidas.forEach(id => affectedIds.add(id));
    mesas.forEach(m => {
      if (m.parent_id === target.id_mesa || (target.parent_id && m.parent_id === target.parent_id)) {
        affectedIds.add(m.id_mesa);
      }
    });

    const nextMesas = separateTablesInList(target, mesas);
    setMesas(nextMesas);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('el_patron_sheet_cache_mesas', JSON.stringify(nextMesas));
      } catch {}
    }
    try {
      const changedMesas = nextMesas.filter(m => affectedIds.has(m.id_mesa));
      await dbUpsertMesas(changedMesas);
    } catch (err) {
      console.warn('Error sincronizando mesas desunidas con Google Sheets:', err);
    }
    addLog('sistema', `MESAS: Mesas desunidas para ${target.numero_mesa}. Vuelven a operar de forma individual.`);
  }, [mesas, addLog]);

  const handleLiberarMesa = useCallback(async (idMesa: number | string, idPedido?: number) => {
    let target = mesas.find(m =>
      (m.id_mesa !== undefined && m.id_mesa !== null && String(m.id_mesa) === String(idMesa)) ||
      (m.numero_mesa && String(m.numero_mesa).toLowerCase().replace(/mesa\s+/gi, '').trim() === String(idMesa).toLowerCase().replace(/mesa\s+/gi, '').trim())
    );

    const targetOrder = idPedido ? pedidos.find(p => p.id_pedido === idPedido) : null;
    if (!target && targetOrder) {
      target = mesas.find(m =>
        (m.id_mesa !== undefined && m.id_mesa !== null && String(m.id_mesa) === String(targetOrder.id_mesa)) ||
        (m.numero_mesa && targetOrder.numero_mesa && String(m.numero_mesa).toLowerCase().replace(/mesa\s+/gi, '').trim() === String(targetOrder.numero_mesa).toLowerCase().replace(/mesa\s+/gi, '').trim())
      );
    }
    if (!target && !targetOrder) return;

    // 1. Cancelar cualquier comanda activa asociada a la mesa o al idPedido específico
    const relatedOrders = pedidos.filter(p => {
      const matchTable = target && doesOrderBelongToTable(p, target);
      const matchOrder = idPedido && (p.id_pedido === idPedido || String(p.id_pedido) === String(idPedido));
      return (matchTable || matchOrder) &&
        p.estado_comanda !== 'entregado_cobrado' &&
        p.estado_comanda !== 'cancelado';
    });

    if (targetOrder && !relatedOrders.some(o => o.id_pedido === targetOrder.id_pedido)) {
      if (targetOrder.estado_comanda !== 'entregado_cobrado' && targetOrder.estado_comanda !== 'cancelado') {
        relatedOrders.push(targetOrder);
      }
    }

    const orderIds = relatedOrders.map(o => o.id_pedido);
    if (idPedido && !orderIds.includes(idPedido)) {
      orderIds.push(idPedido);
    }
    orderIds.forEach(id => {
      persistFinalizedId(id, 'cancelado');
      syncBeverageStockForOrder(id, [], 'MESA LIBERADA');
    });

    if (orderIds.length > 0) {
      setPedidos(prev => prev.map(p => orderIds.includes(p.id_pedido) ? { ...p, estado_comanda: 'cancelado' as const } : p));
    }

    // 2. Desunir si formaba parte de una unión y marcar como libre
    const affectedIds = new Set<string>();
    if (target) {
      affectedIds.add(String(target.id_mesa));
      if (target.parent_id) affectedIds.add(String(target.parent_id));
      if (target.mesas_unidas) target.mesas_unidas.forEach(id => affectedIds.add(String(id)));
      mesas.forEach(m => {
        if (String(m.parent_id) === String(target.id_mesa) || (target.parent_id && String(m.parent_id) === String(target.parent_id))) {
          affectedIds.add(String(m.id_mesa));
        }
      });
    }

    if (target) {
      markMesaRecentlyFreed(target.id_mesa, target.numero_mesa);
    }
    if (targetOrder) {
      markMesaRecentlyFreed(targetOrder.id_mesa, targetOrder.numero_mesa);
    }
    affectedIds.forEach(id => {
      const found = mesas.find(m => String(m.id_mesa) === String(id));
      markMesaRecentlyFreed(id, found?.numero_mesa);
    });

    const nextMesas = target ? separateTablesInList(target, mesas).map(m => {
      if (affectedIds.has(String(m.id_mesa))) {
        return {
          ...m,
          estado: 'libre' as const,
          comensales: undefined,
          mesas_unidas: undefined,
          parent_id: undefined,
          ocupada_desde: undefined
        };
      }
      return m;
    }) : mesas;

    setMesas(nextMesas);

    // 3. Persistir en cachés locales de inmediato
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('el_patron_sheet_cache_mesas', JSON.stringify(nextMesas));
        const cachedCabecera = window.localStorage.getItem('el_patron_sheet_cache_pedidos_cabecera');
        if (cachedCabecera) {
          const parsed = JSON.parse(cachedCabecera);
          if (Array.isArray(parsed)) {
            const updated = parsed.map((p: any) => orderIds.includes(p.id_pedido) ? { ...p, estado_comanda: 'cancelado' } : p);
            window.localStorage.setItem('el_patron_sheet_cache_pedidos_cabecera', JSON.stringify(updated));
          }
        }
      } catch {}
    }

    // 4. Notificar a otras pestañas/terminales
    const broadcastPayload = {
      id_mesa: target?.id_mesa ?? targetOrder?.id_mesa,
      numero_mesa: target?.numero_mesa ?? targetOrder?.numero_mesa,
      orderIds,
      motivo: 'cancelado' as const
    };
    if (broadcastChannelRef.current) {
      try {
        broadcastChannelRef.current.postMessage({ type: 'mesa_liberada', payload: broadcastPayload });
      } catch (bcErr) {
        console.warn('BroadcastChannel sync error:', bcErr);
      }
    }
    if (activeChannelRef.current) {
      try {
        activeChannelRef.current.send({
          type: 'broadcast',
          event: 'mesa_liberada',
          payload: broadcastPayload
        }).catch?.(() => undefined);
      } catch (rtErr) {
        console.warn('Supabase Realtime broadcast error:', rtErr);
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('el_patron_mesa_liberada', { detail: broadcastPayload }));
    }

    // 5. Persistencia remota asíncrona en Google Sheets y Supabase
    (async () => {
      // Actualizar directamente la tabla 'mesas' en Supabase
      try {
        const supabase = tryGetActiveSupabaseClient();
        if (supabase) {
          const idsToUpdate = Array.from(affectedIds).map(id => Number(id)).filter(Boolean);
          for (const mid of idsToUpdate) {
            await supabase.from('mesas').update({
              estado: 'libre',
              comensales: null,
              comensales_actuales: null,
              parent_id: null,
              mesas_unidas: [],
              updated_at: new Date().toISOString()
            }).eq('id_mesa', mid);
          }
        }
      } catch (sbErr) {
        console.warn('Error directo actualizando mesa liberada en Supabase:', sbErr);
      }

      // A. Cancelar pedidos en Google Sheets de forma concurrente
      await Promise.allSettled(relatedOrders.map(async (order) => {
        try {
          const totalOrder = (order.items || []).reduce((acc, item) => {
            const pm = productosMenu.find(pr => pr.id_producto === item.id_producto);
            return acc + ((item.precio_unitario ?? pm?.precio_venta ?? 0) * item.cantidad);
          }, 0);

          await sheetUpsertRow('pedidos_cabecera', {
            id_pedido: order.id_pedido,
            id_mesa: order.id_mesa,
            numero_mesa: order.numero_mesa,
            mozo: order.mozo,
            estado_comanda: 'cancelado',
            fecha_hora: getArgentinaDateTimeString(order.fecha_hora),
            total: totalOrder,
            observaciones: order.observaciones || '',
            items: JSON.stringify(order.items || [])
          });
        } catch (err) {
          console.warn(`Error al cancelar comanda #${order.id_pedido} en Google Sheets:`, err);
        }

        if (!isDemoSession) {
          try {
            await orderTransactionService.transitionOrder(order.id_pedido, 'cancelado', permitirVentaSinStock);
          } catch (tErr) {
            console.warn(`Error en transición de comanda #${order.id_pedido}:`, tErr);
          }
        }
      }));

      // B. Guardar mesas liberadas
      try {
        const changedMesas = nextMesas.filter(m => affectedIds.has(String(m.id_mesa)));
        await dbUpsertMesas(changedMesas);
      } catch (err) {
        console.warn('Error sincronizando mesa liberada con Google Sheets:', err);
      }
    })();

    addLog('sistema', `MESAS: ${target?.numero_mesa || 'Mesa'} liberada manualmente. Comanda(s) ${orderIds.length > 0 ? `#${orderIds.join(', #')} cancelada(s)` : 'sin comanda activa'}.`);
  }, [mesas, pedidos, productosMenu, addLog, isDemoSession, permitirVentaSinStock, syncBeverageStockForOrder, markMesaRecentlyFreed]);

  // --- Handlers for Inventory View ---
  const handleRegistrarMerma = (idInsumo: string, cantidad: number, motivo: Merma['motivo']) => {
    const insObj = insumos.find(i => i.id_insumo === idInsumo);
    if (!insObj) return;

    const newMerma: Merma = {
      id_merma: `mrm_${Date.now()}`,
      id_insumo: idInsumo,
      nombre_insumo: insObj.nombre,
      cantidad,
      unidad_medida: insObj.unidad_medida,
      motivo,
      fecha: new Date()
    };

    setMermas(prev => [newMerma, ...prev]);

    const nextStock = Math.max(0, parseFloat((insObj.stock_actual - cantidad).toFixed(2)));
    const updatedItem = { ...insObj, stock_actual: nextStock };
    const updatedInsumos = insumos.map(i => i.id_insumo === idInsumo ? updatedItem : i);
    setInsumos(updatedInsumos);

    addLog('merma_registrada', `REGISTRO MERMA: ${cantidad} ${insObj.unidad_medida} de '${insObj.nombre}' registrado por motivo: ${motivo.toUpperCase()}`);

    dbUpsertInsumos([updatedItem]);
    dbUpsertMermas([newMerma]);
    dbRecordMovement({
      id_insumo: idInsumo,
      tipo_movimiento: 'salida_merma',
      cantidad,
      stock_anterior: insObj.stock_actual,
      stock_nuevo: nextStock
    }).catch(console.error);
  };

  const handleRestockInsumo = useCallback((idInsumo: string, cantidad: number) => {
    const item = insumos.find(i => i.id_insumo === idInsumo);
    const nextStock = item ? parseFloat((item.stock_actual + cantidad).toFixed(2)) : cantidad;
    const updatedItem = item ? { ...item, stock_actual: nextStock } : null;
    const updatedInsumos = insumos.map(i => i.id_insumo === idInsumo && updatedItem ? updatedItem : i);
    setInsumos(updatedInsumos);

    addLog('sistema', `REPOSICIÓN: Incremetado stock de '${item ? item.nombre : idInsumo}' en +${cantidad}`);

    if (updatedItem) {
      dbUpsertInsumos([updatedItem]);
      dbRecordMovement({
        id_insumo: idInsumo,
        tipo_movimiento: 'entrada',
        cantidad,
        stock_anterior: item!.stock_actual,
        stock_nuevo: nextStock
      }).catch(console.error);
    }
  }, [insumos, addLog]);



  const handleReservaEstadoChange = useCallback((reserva: Reserva, estado: Reserva['estado']) => {
    if (!reserva.id_mesa) return;

    const todayStr = argentinaDateIso(new Date());
    const isToday = reserva.fecha === todayStr;

    // Si la reserva es para otra fecha futura o turno posterior, no debe alterar el estado en vivo del salón hoy a menos que se siente al comensal
    if (!isToday && estado !== 'sentada') {
      addLog('sistema', `RESERVA: Reserva de '${reserva.nombre_cliente}' para fecha ${reserva.fecha} (${estado}). No altera el salón hoy.`);
      return;
    }

    const hasActiveOrder = pedidos.some(pedido => (
      pedido.id_mesa === reserva.id_mesa
      && pedido.estado_comanda !== 'entregado_cobrado'
      && pedido.estado_comanda !== 'cancelado'
    ));

    const updatedMesas = mesas.map(mesa => {
      if (mesa.id_mesa !== reserva.id_mesa) return mesa;
      if (estado === 'confirmada') {
        if (hasActiveOrder) return mesa; // Si hay comensales comiendo ahora, no pisar con reservada
        return { ...mesa, estado: 'reservada' as const, comensales: reserva.pax };
      }
      if (estado === 'sentada') {
        return { ...mesa, estado: 'ocupada' as const, comensales: reserva.pax };
      }
      if (!hasActiveOrder && (estado === 'cancelada' || estado === 'completada' || estado === 'pendiente')) {
        return { ...mesa, estado: 'libre' as const, comensales: undefined };
      }
      return mesa;
    });

    setMesas(updatedMesas);
    const affectedMesa = updatedMesas.find(m => m.id_mesa === reserva.id_mesa);
    if (affectedMesa) {
      dbUpsertMesas([affectedMesa]);
    }
    addLog('sistema', `RESERVA: Mesa ${reserva.id_mesa} cambio a estado '${estado}'.`);
  }, [mesas, pedidos, addLog]);

  // --- Handlers for Simulation Controls ---
  const handleAdvanceTime = (mins: number) => {
    setMinutosGlobal(prev => prev + mins);

    setPedidos(prev => prev.map(p => {
      if (p.estado_comanda !== 'entregado_cobrado') {
        const updated = {
          ...p,
          minutos_transcurridos: p.minutos_transcurridos + mins
        };
        if (p.estado_comanda === 'listo') {
          updated.segundos_en_listo = (updated.segundos_en_listo || 0) + mins * 60;
        }
        return updated;
      }
      return p;
    }));

    addLog('sistema', `RELOJ: Reloj del restaurante adelantado en +${mins} minutos operacionales.`);
  };

  const handleToggleAutoTimer = () => {
    setAutoTimerRunning(prev => !prev);
    addLog('sistema', `RELOJ: Simulación en tiempo real ${!autoTimerRunning ? 'INICIADA' : 'DETENIDA'}`);
  };

  const handleResetAllData = () => {
    setMesas(INITIAL_MESAS);
    setInsumos(INITIAL_INSUMOS);
    setPedidos(INITIAL_PEDIDOS);
    setMermas([]);
    setMinutosGlobal(0);
    setAutoTimerRunning(false);
    setLogs([
      {
        id: `log_rst_${Date.now()}`,
        tipo: 'sistema',
        mensaje: 'SISTEMA: Demostración reiniciada a valores iniciales por defecto.',
        timestamp: new Date()
      }
    ]);
  };

  useEffect(() => {
    if (!usuarios.some(usuario => usuario.nombre === activeMozo && usuario.activo !== false)) {
      setActiveMozo(activeUser.nombre);
    }
  }, [usuarios, activeMozo, activeUser.nombre]);

  // NUEVO: Validación de efecto secundario para rebotar al inicio si hereda vista prohibida
  useEffect(() => {
    if (!allowedViews.includes(activeView)) {
      setActiveView('home');
      setIsSidebarCollapsed(true);
    }
  }, [activeView, allowedViews]);

  // Auto simulation ticker
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (autoTimerRunning) {
      interval = setInterval(() => {
        setMinutosGlobal(prev => prev + 1);
        
        setPedidos(prevOrders => prevOrders.map(p => {
          if (p.estado_comanda !== 'entregado_cobrado') {
            const updated = {
              ...p,
              minutos_transcurridos: p.minutos_transcurridos + 1
            };
            if (p.estado_comanda === 'listo') {
              updated.segundos_en_listo = (updated.segundos_en_listo || 0) + 60;
            }
            return updated;
          }
          return p;
        }));
      }, 2000);
    }
    return () => { if (interval) clearInterval(interval); };
  }, [autoTimerRunning]);

  if (showCover) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div className="min-h-screen bg-[#1A110B]" />}>
          <RestaurantCover 
            onEnterSystem={() => {
              const hasSession = typeof window !== 'undefined' && window.localStorage.getItem('el_patron_session') === 'active';
              if (!hasSession) {
                window.localStorage.removeItem('el_patron_session');
                window.localStorage.removeItem('el_patron_session_mode');
                setIsDemoSession(false);
                setIsStreamlitLoggedIn(false);
              }
              setShowCover(false);
            }} 
          />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (!isStreamlitLoggedIn) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<div className="min-h-screen bg-[#1A110B]" />}>
          <PythonStreamlitLogin onLoginSuccess={handleLoginSuccess} onBackToCover={() => setShowCover(true)} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (operationalDataStatus !== 'ready' || postLoginLoading) {
    const hasLoadError = operationalDataStatus === 'error';
    return (
      <ErrorBoundary>
        <div className="min-h-screen bg-[#F4EBDD] flex items-center justify-center p-6 text-stone-800">
          <div className="w-full max-w-md rounded-3xl border border-[#8C6239]/20 bg-white/90 p-8 text-center shadow-xl">
            <ElPatronLogo className="w-24 h-24 mx-auto mb-5" variant="badge" color="#8C6239" />
            <h1 className="text-xl font-black text-[#4A3428]">El Patron</h1>
            {hasLoadError ? (
              <>
                <p className="mt-3 text-sm font-bold text-rose-700">No pudimos cargar los datos del restaurante.</p>
                <p className="mt-2 text-xs text-stone-600">{operationalDataError}</p>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOperationalDataStatus('loading');
                      setOperationalDataError('');
                      setSupabaseTrigger(previous => previous + 1);
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6F4E37] px-4 py-3 text-sm font-bold text-white"
                  >
                    <RefreshCw className="h-4 w-4" /> Reintentar
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="rounded-xl border border-stone-300 px-4 py-3 text-sm font-bold text-stone-700"
                  >
                    Cerrar sesion
                  </button>
                </div>
              </>
            ) : (
              <div className="py-2 flex flex-col items-center">
                {/* Animación Culinaria de Cocina */}
                <div className="relative mx-auto my-3 flex h-20 w-20 items-center justify-center">
                  <div className="absolute inset-0 rounded-full bg-[#8C6239]/10 animate-ping opacity-60" />
                  <div className="relative z-10 flex flex-col items-center">
                    {/* Olas de Vapor Animadas */}
                    <div className="flex gap-1.5 mb-1.5">
                      <span className="w-1.5 h-4 bg-[#8C6239] rounded-full animate-bounce [animation-delay:-0.3s] opacity-75" />
                      <span className="w-1.5 h-5 bg-[#6F4E37] rounded-full animate-bounce [animation-delay:-0.15s] opacity-90" />
                      <span className="w-1.5 h-4 bg-[#8C6239] rounded-full animate-bounce opacity-75" />
                    </div>
                    {/* Utensilios de Cocina */}
                    <div className="p-3 bg-[#F4EBDD] rounded-2xl border border-[#8C6239]/30 text-[#6F4E37] shadow-inner">
                      <UtensilsCrossed className="h-7 w-7 animate-pulse" />
                    </div>
                  </div>
                </div>

                <h2 className="mt-2 text-base font-black tracking-tight text-[#4A3428]">Preparando la cocina y el salón...</h2>
                <p className="mt-1.5 text-xs font-semibold text-stone-500 max-w-xs mx-auto">Sincronizando mesas, comandas, menú e inventario para abrir el servicio.</p>
              </div>
            )}
          </div>
        </div>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
    <div className="h-screen overflow-hidden bg-premium-dark flex font-sans text-stone-800 dark:text-[#FAF7F0] antialiased selection:bg-[#624A3E] selection:text-white">

      {/* MOBILE/TABLET HEADER + DRAWER / RAIL */}
      <MobileNav
        activeView={activeView}
        allowedViews={allowedViews}
        activeUser={activeUser}
        activeMozo={activeMozo}
        usuarios={usuarios}
        autoTimerRunning={autoTimerRunning}
        getSimulatedTimeStr={getSimulatedTimeStr}
        onNavigate={handleNavigate}
        onMozoChange={handleMozoChange}
        onLogout={handleLogout}
        onLogoClick={handleLogoClickToLogin}
        onToggleAutoTimer={handleToggleAutoTimer}
        onAdvanceTime={handleAdvanceTime}
      />

      {/* LEFT SIDE PANEL - Desktop/Tablet sidebar */}
      <aside
        className={`fixed left-0 top-0 h-screen z-50 hidden lg:flex flex-col bg-[#8C6239] text-stone-900 border-r border-black/10 shadow-2xl backdrop-blur-md transition-all duration-300 ease-in-out ${
          isSidebarCollapsed ? 'w-16' : 'w-64'
        }`}
        id="sidebar-left-panel"
      >
        {/* Logo */}
        <div 
          onClick={handleLogoClickToLogin}
          className={`flex items-center border-b border-black/10 ${isSidebarCollapsed ? 'justify-center px-2' : 'px-4'} py-5 cursor-pointer hover:bg-black/5 transition-colors select-none`}
          title="Cerrar Sesión / Ir al Login"
        >
          <div className="w-9 h-9 bg-white rounded-xl flex items-center justify-center shadow-lg border border-[#C8956A]/30 p-0.5 overflow-hidden shrink-0 relative">
            <ElPatronLogo className="w-8 h-8 object-contain rounded" variant="icon" color="#8C6239" />
            <span className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white ${
              tryGetActiveSupabaseClient() !== null ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
            }`} />
          </div>
          {!isSidebarCollapsed && (
            <div className="ml-3 min-w-0">
              <span className="font-extrabold text-sm text-stone-950 block leading-tight tracking-wide font-sans">El Patrón</span>
              <span className="text-[7px] uppercase font-black text-stone-700 tracking-wider block leading-tight mt-0.5">
                {tryGetActiveSupabaseClient() !== null ? '🟢 Supabase Cloud' : '🟡 Modo Local'}
              </span>
            </div>
          )}
        </div>


        {/* Nav items */}
        <nav className="flex-1 overflow-y-auto overscroll-contain py-4 space-y-1 px-2">
          {[
            { id: 'home', label: 'Inicio', icon: '🏠' },
            { id: 'mozo', label: 'Mozo', icon: '📱' },
            { id: 'cocina', label: 'Cocina', icon: '🍳' },
            { id: 'caja', label: 'Caja', icon: '💵' },
            { id: 'menu', label: 'Menú', icon: '📖' },
            { id: 'stock', label: 'Stock Bebidas', icon: '🍾' },
            { id: 'mesas', label: 'Mesas', icon: '🪑' },
            { id: 'facturacion', label: 'Facturación', icon: '🧾' },
            { id: 'sistema', label: 'Sistema', icon: '💻' },
          ].filter(item => (allowedViews || []).includes(item.id as AppView)).map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                id={`tab-${item.id}`}
                title={isSidebarCollapsed ? item.label : ''}
                onClick={() => handleNavigate(item.id as AppView)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 cursor-pointer ${
                  isSidebarCollapsed ? 'justify-center' : 'justify-start'
                } ${
                  isActive
                    ? 'bg-[#1A110B] text-[#8C6239] font-bold shadow-lg shadow-black/10 scale-[1.01]'
                    : 'text-stone-900 hover:text-stone-950 hover:bg-black/5'
                }`}
              >
                <span className="text-base shrink-0 leading-none">{item.icon}</span>
                {!isSidebarCollapsed && (
                  <span className="text-xs whitespace-nowrap truncate">{item.label}</span>
                )}
                {!isSidebarCollapsed && isActive && (
                  <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#8C6239] shrink-0 animate-pulse" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="border-t border-black/10 p-3 space-y-2">
          <button
            onClick={handleLogout}
            title={isSidebarCollapsed ? 'Cerrar sesión' : ''}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-rose-900/10 text-rose-900 hover:text-rose-950 transition-colors cursor-pointer ${
              isSidebarCollapsed ? 'justify-center' : 'justify-start'
            }`}
          >
            <LogOut className="w-4 h-4 flex-shrink-0 text-rose-800" />
            {!isSidebarCollapsed && <span className="text-xs font-semibold">Cerrar sesión</span>}
          </button>

          <button
            onClick={() => setIsSidebarCollapsed(c => !c)}
            title={isSidebarCollapsed ? 'Expandir' : 'Colapsar'}
            className="w-full flex items-center justify-center p-2 rounded-lg hover:bg-black/5 text-stone-700 hover:text-stone-900 transition-colors cursor-pointer"
          >
            {isSidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className={`flex-1 overflow-x-hidden overflow-y-auto p-2 sm:p-3 md:p-4 lg:p-6 pb-24 pt-16 lg:pt-4 max-w-[1600px] mx-auto w-full transition-all duration-300 ease-in-out ${
        isSidebarCollapsed ? 'lg:ml-16' : 'lg:ml-64'
      }`}>
        <ToastContainer toasts={toasts} removeToast={removeToast} />
        <PaymentOverdueBanner />

        <RetryErrorWrapper>
          <Suspense fallback={<Skeleton count={6} />}>
            {activeView === 'home' && activeUser && (
              <HomeMenuModule 
                activeRol={activeUser.rol}
                mesas={mesas} pedidos={pedidos} insumos={insumos}
                productosMenu={productosMenu} usuarios={usuarios}
                allowedViews={allowedViews} canChangeUser={true}
                activeMozo={activeMozo} onMozoChange={setActiveMozo}
                onNavigate={handleNavigate}
                getSimulatedTimeStr={getSimulatedTimeStr}
                autoTimerRunning={autoTimerRunning}
                onToggleAutoTimer={handleToggleAutoTimer}
                onAdvanceTime={handleAdvanceTime}
              />
            )}
            {activeView === 'mozo' && (
              <MozoTerminal 
                activeMozo={activeMozo}
                mesas={mesas}
                insumos={insumos}
                productosMenu={productosMenu}
                recetas={recetas}
                pedidos={pedidos}
                onMozoChange={handleMozoChange}
                usuarios={usuarios}
                onCrearPedido={handleCrearPedido}
                onActualizarPedido={handleActualizarPedido}
                onFacturarMesa={handleFacturarMesa}
                onUnirMesas={handleUnirMesas}
                onDesunirMesas={handleDesunirMesas}
                onLiberarMesa={handleLiberarMesa}
                addLog={addLog}
                permitirVentaSinStock={permitirVentaSinStock}
                isCajaOpen={isCajaOpen}
                onGoToCaja={(allowedViews || []).includes('caja') ? () => handleNavigate('caja') : undefined}
                onRefreshSalon={handleRefreshSalon}
              />
            )}
            {activeView === 'cocina' && COCINA_MODULE_ENABLED && (
              <KitchenMonitor 
                pedidos={pedidos}
                onCambiarEstadoPedido={handleCambiarEstadoPedido}
                onProducirPedidoConEscandallo={handleProducirPedidoConEscandallo}
                minutosGlobal={minutosGlobal}
                productosMenu={productosMenu}
                recetas={recetas}
                insumos={insumos}
              />
            )}
            {activeView === 'caja' && (
              <CajaModule
                mesas={mesas}
                pedidos={pedidos}
                productosMenu={productosMenu}
                activeUser={activeUser}
                onFacturarMesa={handleFacturarMesa}
                onCambiarEstadoPedido={handleCambiarEstadoPedido}
                onOpenFacturacion={() => handleNavigate('facturacion')}
                addLog={addLog}
              />
            )}
            {activeView === 'menu' && (
              <MenuModule productosMenu={productosMenu} onProductosChange={setProductosMenu} recetas={recetas} insumos={insumos} addLog={addLog} />
            )}
            {activeView === 'stock' && (
              <StockModule
                productosMenu={productosMenu}
                onProductosChange={setProductosMenu}
                addLog={addLog}
              />
            )}
            {activeView === 'mesas' && (
              <MesasModule
                mesas={mesas}
                onMesasChange={setMesas}
                onLiberarMesa={handleLiberarMesa}
                addLog={addLog}
                persistenceEnabled={!isDemoSession}
                isCajaOpen={isCajaOpen}
              />
            )}
            {activeView === 'facturacion' && (
              <FacturacionModule pedidos={pedidos} productosMenu={productosMenu} addLog={addLog} />
            )}
            {activeView === 'sistema' && (
              <SistemaModule 
                insumos={insumos}
                productosMenu={productosMenu}
                recetas={recetas}
                pedidos={pedidos}
                mesas={mesas}
                addLog={addLog}
                onSyncComplete={handleSupabaseSync}
              />
            )}
          </Suspense>
        </RetryErrorWrapper>
      </main>

      {showDiagnostics && (
        <Suspense fallback={null}>
          <DiagnosticsTester onClose={() => setShowDiagnostics(false)} />
        </Suspense>
      )}

      <BottomNavigation activeView={activeView} onNavigate={handleNavigate} allowedViews={allowedViews} />
    </div>
    </ErrorBoundary>
  );
}

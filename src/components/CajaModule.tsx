import React, { useState, useMemo, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  Receipt, 
  Printer, 
  Coins, 
  CreditCard, 
  Download, 
  CheckCircle, 
  Percent, 
  Calendar, 
  TrendingUp, 
  AlertTriangle, 
  AlertCircle, 
  Clock, 
  Users, 
  ShieldCheck, 
  Settings, 
  Plus, 
  Trash2, 
  QrCode, 
  FileText, 
  Lock, 
  Unlock, 
  Info,
  ChevronRight,
  RefreshCw,
  Smartphone,
  Landmark,
  X,
  Search,
  Bell
} from 'lucide-react';
import { 
  Pedido, 
  ProductoMenu, 
  CierreCaja, 
  PrinterConfig, 
  TicketData,
  TicketItem,
  Usuario,
  Mesa
} from '../types';
import { useCaja } from '../features/caja/hooks/useCaja';
import { useToast } from './ToastContainer';
import { pdfService } from '../services/pdfService';
import { printerService } from '../services/printerService';
import { Factura } from '../services/facturacionService';
import { calculatePedidoTotal, resolvePedidoItemUnitPrice } from '../lib/orderPricing';
import { cajaService } from '../services/cajaService';
import { formatTableDisplayTitle, formatTicketTableName } from '../lib/tableUnions';
import { formatArgentinaDateTime, formatArgentinaTime } from '../lib/argentinaDate';

interface CajaModuleProps {
  mesas?: Mesa[];
  pedidos: Pedido[];
  productosMenu: ProductoMenu[];
  activeUser: Usuario;
  onFacturarMesa: (idPedido: number, alreadyUpdatedInCaja?: boolean) => void;
  onCambiarEstadoPedido: (idPedido: number, nuevoEstado: Pedido['estado_comanda']) => void;
  onOpenFacturacion?: () => void;
  addLog: (tipo: 'pedido_creado' | 'descuento_stock' | 'alerta_stock' | 'comanda_estado' | 'merma_registrada' | 'sistema', mensaje: string) => void;
}

export default function CajaModule({
  mesas,
  pedidos,
  productosMenu,
  activeUser,
  onFacturarMesa,
  onCambiarEstadoPedido,
  onOpenFacturacion,
  addLog
}: CajaModuleProps) {
  const { toast } = useToast();
  
  const {
    restaurante,
    setRestaurante,
    editRestauranteMode,
    setEditRestauranteMode,
    cajaSession,
    sessionInsumos,
    lastFacturas,
    refreshFacturas,
    isRefreshingFacturas,
    showOpenModal,
    setShowOpenModal,
    showCloseModal,
    setShowCloseModal,
    openingCashInput,
    setOpeningCashInput,
    cashierNameInput,
    closingPhysicalCashInput,
    setClosingPhysicalCashInput,
    closingObservationsInput,
    setClosingObservationsInput,
    selectedPedidoId,
    setSelectedPedidoId,
    metodoPago,
    setMetodoPago,
    mixedPayments,
    setMixedPayments,
    mixedMetodoInput,
    setMixedMetodoInput,
    mixedMontoInput,
    setMixedMontoInput,
    montoEntregadoEfectivo,
    setMontoEntregadoEfectivo,
    descuentoPorcentaje,
    setDescuentoPorcentaje,
    propinaPorcentaje,
    setPropinaPorcentaje,
    splitPayerCount,
    setSplitPayerCount,
    activePayerIndex,
    setActivePayerIndex,
    splitByProducts,
    setSplitByProducts,
    selectedProductsForSplit,
    setSelectedProductsForSplit,
    showSuccessModal,
    setShowSuccessModal,
    successDetails,
    isCheckoutProcessing,
    printerConfig,
    setPrinterConfig,
    showPrinterSettings,
    setShowPrinterSettings,
    selectedCliente,
    setSelectedCliente,
    dniCuitBuscar,
    setDniCuitBuscar,
    nombreNuevoCliente,
    setNombreNuevoCliente,
    emailNuevoCliente,
    setEmailNuevoCliente,
    telNuevoCliente,
    setTelNuevoCliente,
    puntosRedimidos,
    setPuntosRedimidos,
    movimientosCajaChica,
    showMovimientoModal,
    setShowMovimientoModal,
    movimientoMonto,
    setMovimientoMonto,
    movimientoTipo,
    setMovimientoTipo,
    movimientoConcepto,
    setMovimientoConcepto,
    sumIngresosManuales,
    sumEgresosManuales,
    cajaEsperadaTotal,
    handleRegistrarMovimientoCajaChica,
    handleBuscarCliente,
    handleRegistrarCliente,
    activeBills,
    selectedPedido,
    orderBreakdowns,
    mixedSum,
    rawRemainingMixedBalance,
    calculatedChange,
    handleAddMixedPayment,
    handleRemoveMixedPayment,
    handleOpenShift,
    handleCloseShift,
    handleConfirmCheckout,
    showConfirmCerrarMesaModal,
    setShowConfirmCerrarMesaModal,
    pendingCloseMesaData,
    isFinalizingClose,
    handleConfirmCerrarMesa,
    handleKeepMesaOpen,
    triggerManualPrint,
    triggerPDFDownloadOnly,
    downloadFacturaHistorialPdf,
    printFacturaHistorialTermica,
    loadCajaState,
    showTicketsAuditModal,
    setShowTicketsAuditModal,
    isExportingTicketsPdf,
    auditFilterScope,
    setAuditFilterScope,
    auditArcaFilter,
    setAuditArcaFilter,
    handleDownloadTicketsAuditPDF
  } = useCaja({
    mesas,
    pedidos,
    productosMenu,
    operatorName: `${activeUser.nombre} ${activeUser.apellido}`.trim(),
    onFacturarMesa,
    onCambiarEstadoPedido,
    addLog,
    toast
  });

  const [selectedShiftForDetail, setSelectedShiftForDetail] = useState<CierreCaja | null>(null);
  const [failedPrintsCount, setFailedPrintsCount] = useState(0);
  const [bridgeStatus, setBridgeStatus] = useState<{ online: boolean; resolvedPrinter?: string } | null>(null);
  const [isTestingPrinter, setIsTestingPrinter] = useState(false);
  const [tableSearchFilter, setTableSearchFilter] = useState('');

  const filteredActiveBills = useMemo(() => {
    if (!tableSearchFilter.trim()) return activeBills;
    const q = tableSearchFilter.toLowerCase().trim();
    return activeBills.filter(b => {
      const mesaTitle = formatTableDisplayTitle(b.numero_mesa).toLowerCase();
      const mesaRaw = String(b.numero_mesa || '').toLowerCase();
      const mozoName = String(b.mozo || '').toLowerCase();
      const idStr = String(b.id_pedido || '');
      return mesaTitle.includes(q) || mesaRaw.includes(q) || mozoName.includes(q) || idStr.includes(q);
    });
  }, [activeBills, tableSearchFilter]);

  useEffect(() => {
    printerService.checkBridgeStatus().then(status => {
      setBridgeStatus(status);
    });
  }, [showPrinterSettings]);

  // Calculadora de Billetes para Arqueo Físico
  const [showBillCounter, setShowBillCounter] = useState<'open' | 'close' | null>(null);
  const [billCounts, setBillCounts] = useState<{ [denom: number]: number }>({
    20000: 0,
    10000: 0,
    2000: 0,
    1000: 0,
    500: 0,
    200: 0,
    100: 0,
    50: 0
  });

  const billTotal = useMemo(() => {
    return Object.entries(billCounts).reduce((sum, [denom, count]) => sum + parseInt(denom) * count, 0);
  }, [billCounts]);

  const refreshFailedPrintsCount = () => {
    setFailedPrintsCount(printerService.getFailedPrints().length);
  };

  useEffect(() => {
    refreshFailedPrintsCount();
  }, [cajaSession, lastFacturas]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showMovimientoModal) setShowMovimientoModal(false);
        if (showPrinterSettings) setShowPrinterSettings(false);
        if (showSuccessModal) setShowSuccessModal(false);
        if (showBillCounter) setShowBillCounter(null);
        if (selectedShiftForDetail) setSelectedShiftForDetail(null);
        if (showTicketsAuditModal) setShowTicketsAuditModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showMovimientoModal, showPrinterSettings, showSuccessModal, showBillCounter, selectedShiftForDetail, showTicketsAuditModal, setShowMovimientoModal, setShowPrinterSettings, setShowSuccessModal, setShowTicketsAuditModal]);

  const handleExportCSV = (cierre: CierreCaja) => {
    const movs = cierre.movimientos_manuales || [];
    if (movs.length === 0) {
      toast.warning("No hay movimientos de caja chica en esta sesión para exportar.");
      return;
    }
    const headers = ["ID", "Fecha", "Tipo", "Monto", "Concepto"];
    const rows = movs.map(m => [
      m.id_movimiento,
      new Date(m.fecha).toISOString(),
      m.tipo,
      m.monto,
      `"${m.concepto.replace(/"/g, '""')}"`
    ]);
    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `movimientos-caja-${cierre.id_cierre}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const groupedItemsByCategory = useMemo(() => {
    if (!selectedPedido) return {};
    const grouped: { [category: string]: typeof selectedPedido.items } = {};
    
    selectedPedido.items.forEach(item => {
      const pm = productosMenu.find(p => p.id_producto === item.id_producto);
      const cat = pm?.categoria || 'Otros';
      if (!grouped[cat]) {
        grouped[cat] = [];
      }
      grouped[cat].push(item);
    });
    
    return grouped;
  }, [selectedPedido, productosMenu]);

  return (
    <div className="space-y-6" id="gastro-checkout-master">
      
      {/* HEADER BAR: Settings & Restaurant Config */}
      <div className="glass-panel rounded-2xl p-4 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 ml-1 bg-[#624A3E]/10 dark:bg-[#FAF7F0]/10 rounded-xl text-[#624A3E] dark:text-[#FAF7F0]">
            <Receipt className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-black text-stone-900 dark:text-stone-100 uppercase tracking-tight font-sans">
              Terminal de Caja y Tickets
            </h1>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-medium">
              Cobros, pagos y tickets internos de salón • {restaurante.nombreComercial}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowTicketsAuditModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-[10px] uppercase font-black text-amber-900 dark:text-amber-200 cursor-pointer shadow-xs transition-all active:scale-95"
            title="Descargar reporte completo en PDF con todos los tickets y facturas (con y sin ARCA) para auditoría del dueño"
          >
            <FileText className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
            Reporte de Tickets (PDF)
          </button>

          <button
            onClick={() => setEditRestauranteMode(!editRestauranteMode)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-stone-50 text-[10px] uppercase font-extrabold text-stone-600 hover:bg-stone-100 cursor-pointer transition-colors"
          >
            <Settings className="w-3.5 h-3.5" />
            Configurar Restaurant
          </button>
          
          <button
            onClick={() => setShowPrinterSettings(!showPrinterSettings)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-stone-50 text-[10px] uppercase font-extrabold text-stone-600 hover:bg-stone-100 cursor-pointer transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            Configuración Ticketera
          </button>
        </div>
      </div>

      {/* RESTAURANTE EDIT FORM */}
      {editRestauranteMode && (
        <div className="bg-[#F5F1E9]/80 border border-stone-200 p-5 rounded-2xl animate-fadeIn space-y-4">
          <h3 className="text-xs font-black text-[#624A3E] uppercase flex items-center gap-1.5">
            <Settings className="w-4 h-4" /> Editorial de Datos de Emisión (Cambios en Comprobantes)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Nombre Fantasía</label>
              <input 
                type="text" 
                value={restaurante.nombreComercial} 
                onChange={e => setRestaurante(prev => ({ ...prev, nombreComercial: e.target.value }))}
                className="w-full p-2 text-xs bg-white border border-stone-200 rounded-lg text-stone-800 font-semibold"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Razón Social</label>
              <input 
                type="text" 
                value={restaurante.razonSocial} 
                onChange={e => setRestaurante(prev => ({ ...prev, razonSocial: e.target.value }))}
                className="w-full p-2 text-xs bg-white border border-stone-200 rounded-lg text-stone-800"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">CUIT Comercial</label>
              <input 
                type="text" 
                value={restaurante.cuit} 
                onChange={e => setRestaurante(prev => ({ ...prev, cuit: e.target.value }))}
                className="w-full p-2 text-xs bg-white border border-stone-200 rounded-lg text-stone-800 font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Dirección Física</label>
              <input 
                type="text" 
                value={restaurante.direccion} 
                onChange={e => setRestaurante(prev => ({ ...prev, direccion: e.target.value }))}
                className="w-full p-2 text-xs bg-white border border-stone-200 rounded-lg text-stone-800"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Teléfono</label>
              <input 
                type="text" 
                value={restaurante.telefono} 
                onChange={e => setRestaurante(prev => ({ ...prev, telefono: e.target.value }))}
                className="w-full p-2 text-xs bg-white border border-stone-200 rounded-lg text-stone-800"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Email Soporte factura</label>
              <input 
                type="text" 
                value={restaurante.email} 
                onChange={e => setRestaurante(prev => ({ ...prev, email: e.target.value }))}
                className="w-full p-2 text-xs bg-white border border-stone-200 rounded-lg text-stone-800"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Pie de Comprobante</label>
              <input 
                type="text" 
                value={restaurante.mensajePie} 
                onChange={e => setRestaurante(prev => ({ ...prev, mensajePie: e.target.value }))}
                className="w-full p-2 text-xs bg-white border border-stone-200 rounded-lg text-stone-800"
              />
            </div>
            <div className="flex items-end">
              <button
                onClick={() => setEditRestauranteMode(false)}
                className="w-full py-2 bg-[#624A3E] hover:bg-[#503C32] text-white text-[10px] uppercase font-black rounded-lg cursor-pointer"
              >
                Guardar Configuración
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINTER SETTINGS MODULE FOR ESC/POS */}
      {showPrinterSettings && (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 rounded-2xl animate-fadeIn space-y-3.5">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-stone-100 dark:border-stone-800 pb-2.5">
            <h4 className="text-xs font-black text-stone-800 dark:text-stone-100 uppercase flex items-center gap-1.5">
              <Printer className="w-4 h-4 text-[#624A3E] dark:text-[#E8B800]" /> Configuración de Ticketera Térmica (Global TP-POS58-USB)
            </h4>
            <div className="flex items-center gap-2">
              <span className={`text-[9px] px-2.5 py-1 rounded-full font-bold flex items-center gap-1.5 border ${
                bridgeStatus?.online 
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' 
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}>
                <span className={`w-2 h-2 rounded-full ${bridgeStatus?.online ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                {bridgeStatus?.online 
                  ? `Puente USB Conectado (${bridgeStatus.resolvedPrinter || 'POS58 Printer'})` 
                  : 'Modo Impresión Navegador Activo'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPrinterConfig({
                  printerName: 'POS58 Printer',
                  paperWidth: '58mm',
                  autoCut: true,
                  openDrawer: true,
                  copies: 2
                });
                toast.success('Configuración adaptada a Global TP-POS58-USB (58 mm, 2 copias: Cliente + Dueño)');
              }}
              className="text-[10px] bg-amber-50 hover:bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer border border-amber-300 dark:border-amber-700 flex items-center gap-1.5"
            >
              ⚡ Aplicar Perfil Recomendado: Global TP-POS58-USB (58 mm, 2 Copias)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Nombre Impresora (Windows)</label>
              <input 
                type="text" 
                value={printerConfig.printerName}
                onChange={e => setPrinterConfig(prev => ({ ...prev, printerName: e.target.value }))}
                className="w-full p-2 text-xs border border-stone-200 dark:border-stone-800 rounded-lg font-mono text-stone-700 dark:text-stone-200 bg-white dark:bg-stone-950"
              />
            </div>

            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Ancho Papel</label>
              <select
                value={printerConfig.paperWidth}
                onChange={e => setPrinterConfig(prev => ({ ...prev, paperWidth: e.target.value as '58mm' | '80mm' }))}
                className="w-full p-2 text-xs border border-stone-200 dark:border-stone-800 rounded-lg bg-stone-50 dark:bg-stone-950 font-bold text-stone-800 dark:text-stone-200"
              >
                <option value="58mm">58 milímetros (Global TP-POS58-USB)</option>
                <option value="80mm">80 milímetros (Estándar grande)</option>
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold text-stone-500 block mb-1">Copias de Ticket</label>
              <select
                value={printerConfig.copies}
                onChange={e => setPrinterConfig(prev => ({ ...prev, copies: parseInt(e.target.value) || 2 }))}
                className="w-full p-2 text-xs border border-stone-200 dark:border-stone-800 rounded-lg bg-white dark:bg-stone-950 font-bold text-stone-800 dark:text-stone-200"
              >
                <option value="2">2 Copias (Predeterminado: 1 Cliente + 1 Dueño)</option>
                <option value="1">1 Copia única (Solo Cliente)</option>
                <option value="3">3 Copias (Cliente + Dueño + Archivo)</option>
              </select>
              <span className="text-[8px] text-stone-400 block mt-0.5">Identifica Original y Duplicado</span>
            </div>

            <div className="flex items-center gap-2 pt-4">
              <input 
                type="checkbox" 
                id="autoCutCheck" 
                checked={printerConfig.autoCut}
                onChange={e => setPrinterConfig(prev => ({ ...prev, autoCut: e.target.checked }))}
                className="w-4 h-4 accent-[#624A3E]"
              />
              <label htmlFor="autoCutCheck" className="text-[10px] font-bold text-stone-600 dark:text-stone-300 block cursor-pointer">Avance / Corte Papel</label>
            </div>

            <div className="flex items-center gap-2 pt-4">
              <input 
                type="checkbox" 
                id="openDrawerCheck" 
                checked={printerConfig.openDrawer}
                onChange={e => setPrinterConfig(prev => ({ ...prev, openDrawer: e.target.checked }))}
                className="w-4 h-4 accent-[#624A3E]"
              />
              <label htmlFor="openDrawerCheck" className="text-[10px] font-bold text-stone-600 dark:text-stone-300 block cursor-pointer">Abre Cajón Dinero</label>
            </div>
          </div>

          <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              disabled={isTestingPrinter}
              onClick={async () => {
                setIsTestingPrinter(true);
                try {
                  const res = await printerService.printTestTicket(printerConfig);
                  if (res.success) {
                    toast.success(res.message);
                  } else {
                    toast.warning(res.message);
                  }
                } catch (e: any) {
                  toast.error(`Error al probar impresora: ${e.message}`);
                } finally {
                  setIsTestingPrinter(false);
                }
              }}
              className="py-2 px-3.5 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-[10px] font-black uppercase rounded-lg border border-stone-300 dark:border-stone-700 cursor-pointer flex items-center gap-1.5 transition-all"
            >
              {isTestingPrinter ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5 text-[#624A3E] dark:text-[#E8B800]" />}
              {isTestingPrinter ? 'Imprimiendo prueba...' : 'Imprimir Ticket de Prueba (58 mm)'}
            </button>

            <button
              onClick={() => {
                printerService.saveConfig(printerConfig);
                setShowPrinterSettings(false);
                toast.success('Ajustes de ticketera guardados correctamente.');
              }}
              className="py-2 px-4 bg-[#624A3E] hover:bg-[#503C32] text-white text-[10px] font-black uppercase rounded-lg cursor-pointer transition-all"
            >
              Guardar y Cerrar
            </button>
          </div>
        </div>
      )}

      {/* CORE SPLIT SCREEN LAYOUT */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* LEFT COLUMN: ACTIVE DRAWER & ACTIVE COMMANDS (LG: Span 4) */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* DAILY DRAWER SHIFT COMPONENT */}
          <div className="glass-panel rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-[9px] uppercase font-black text-stone-400 dark:text-stone-300 block tracking-wider">Flujo Contable Diario</span>
                <h3 className="font-extrabold text-stone-900 dark:text-stone-100 text-sm tracking-tight font-sans">Estado de Caja Diaria</h3>
              </div>
              
              <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase flex items-center gap-1 border ${
                cajaSession 
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-100 animate-pulse' 
                  : 'bg-stone-50 dark:bg-stone-900/60 text-stone-400 dark:text-stone-300 border-stone-200 dark:border-stone-800'
              }`}>
                {cajaSession ? <Unlock className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                {cajaSession ? 'Abierta' : 'Cerrada'}
              </span>
            </div>

            {/* Display detailed figures inside shift */}
            {cajaSession ? (
              <div className="space-y-2">
                <div className="p-3 bg-[#F5F1E9] dark:bg-stone-950/60 rounded-xl border border-stone-200/60 dark:border-stone-800 font-sans space-y-2">
                  <div className="flex justify-between text-xs font-semibold text-stone-600 dark:text-stone-400">
                    <span>Responsable:</span>
                    <span className="text-stone-900 dark:text-stone-200">{cajaSession?.usuario_cajero || cashierNameInput || 'Cajero'}</span>
                  </div>
                  
                  <div className="flex justify-between text-xs font-semibold text-stone-600 dark:text-stone-400">
                    <span>Apertura:</span>
                    <span className="font-mono text-stone-900 dark:text-stone-200">{cajaSession.fecha_apertura}</span>
                  </div>

                  <div className="flex justify-between text-xs font-semibold text-stone-600 dark:text-stone-400">
                    <span>Supabase:</span>
                    <span className={`font-black ${
                      cajaSession.sync_status === 'pending' ? 'text-amber-700' : 'text-emerald-700'
                    }`}>
                      {cajaSession.sync_status === 'pending' ? 'Pendiente de sincronizar' : 'Sincronizado'}
                    </span>
                  </div>

                  <div className="flex justify-between text-xs font-semibold text-stone-600 dark:text-stone-400 pt-1 border-t border-stone-150 dark:border-stone-800">
                    <span>Monto Inicial:</span>
                    <span className="font-mono text-stone-900 dark:text-stone-200">${cajaSession.monto_apertura.toLocaleString('es-AR')}</span>
                  </div>

                  <div className="flex justify-between text-[13px] font-black text-[#624A3E] dark:text-amber-500 pt-1 border-t border-stone-150 dark:border-stone-800">
                    <span>Ventas registradas:</span>
                    <span className="font-mono">${cajaSession.monto_ventas.toLocaleString('es-AR')}</span>
                  </div>

                  <div className="flex justify-between text-xs font-bold text-stone-900 dark:text-stone-100 pt-1 font-mono border-t border-stone-150 dark:border-stone-800 border-dotted">
                    <span>Caja Chica (Neto):</span>
                    <span className={sumIngresosManuales - sumEgresosManuales >= 0 ? 'text-emerald-700' : 'text-rose-750'}>
                      ${(sumIngresosManuales - sumEgresosManuales).toLocaleString('es-AR')}
                    </span>
                  </div>

                  <div className="flex justify-between text-xs font-black text-emerald-700 dark:text-emerald-400 pt-1 font-mono border-t border-emerald-100 dark:border-emerald-900/60">
                    <span>Caja esperada:</span>
                    <span>${cajaEsperadaTotal.toLocaleString('es-AR')}</span>
                  </div>
                </div>

                {/* Turn revenue detailed tags */}
                {cajaSession.registros_totales && (
                  <div className="p-3 bg-stone-50 dark:bg-stone-900/50 border border-stone-200 dark:border-stone-800 rounded-xl space-y-2.5">
                    <span className="text-[8px] font-black uppercase text-stone-400 dark:text-stone-300 block tracking-wider">Distribución de Cobros & Propinas</span>
                    <div className="space-y-2 text-[10px]">
                      {(() => {
                        const totals = cajaSession.registros_totales;
                        const efVal = Number(cajaSession.efectivo ?? totals.efectivo ?? 0);
                        const propVal = Number(cajaSession.propina ?? totals.propina ?? 0);
                        const transVal = Number(cajaSession.transferencia ?? totals.transferencia ?? 0);
                        const debVal = Number(totals.debito || 0);
                        const credVal = Number(totals.credito || 0);
                        const mpVal = Number(totals.mercadopago || 0);
                        const sum = efVal + debVal + credVal + transVal + mpVal;
                        const getPct = (val: number) => sum > 0 ? (val / sum) * 100 : 0;
                        
                        const items = [
                          { label: 'Efectivo', val: efVal, color: 'bg-[#E8B800]', text: 'text-[#E8B800]' },
                          { label: 'Transferencia', val: transVal, color: 'bg-purple-500', text: 'text-purple-600' },
                          { label: 'Propinas', val: propVal, color: 'bg-amber-500', text: 'text-amber-600' },
                          { label: 'Débito', val: debVal, color: 'bg-indigo-500', text: 'text-indigo-600' },
                          { label: 'Crédito', val: credVal, color: 'bg-blue-500', text: 'text-blue-600' },
                          { label: 'QR / MP', val: mpVal, color: 'bg-teal-500', text: 'text-teal-600' }
                        ];
                        
                        return (
                          <>
                            {/* Horizontal visual progress row */}
                            <div className="w-full h-2 bg-stone-200 dark:bg-stone-800 rounded-full flex overflow-hidden border border-stone-250/20">
                              {items.filter(it => it.label !== 'Propinas').map((it, i) => {
                                const pct = getPct(it.val);
                                if (pct <= 0) return null;
                                return (
                                  <div 
                                    key={i} 
                                    className={`h-full ${it.color}`} 
                                    style={{ width: `${pct}%` }} 
                                    title={`${it.label}: ${pct.toFixed(1)}%`}
                                  />
                                );
                              })}
                            </div>
                            {/* Legend list */}
                            <div className="grid grid-cols-2 gap-2 text-[9px] font-mono">
                              {items.map((it, i) => (
                                <div key={i} className="flex items-center justify-between font-bold border-b border-stone-150/40 pb-1">
                                  <span className="flex items-center gap-1">
                                    <span className={`w-1.5 h-1.5 rounded-full ${it.color}`} />
                                    {it.label}
                                  </span>
                                  <span className="text-stone-700 dark:text-stone-300">${it.val.toLocaleString('es-AR')}</span>
                                </div>
                              ))}
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5 pt-1">
                  <button
                    onClick={() => setShowMovimientoModal(true)}
                    className="w-full py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-[10px] uppercase font-black transition-all cursor-pointer border border-[#ddd7ce] flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#624A3E]" />
                    Registrar Movimiento de Caja Chica
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuditFilterScope('turno_actual');
                      setShowTicketsAuditModal(true);
                    }}
                    className="w-full py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/30 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 rounded-xl text-[10px] uppercase font-black transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1.5"
                  >
                    <FileText className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                    Descargar Tickets del Turno (PDF)
                  </button>

                  <button
                    onClick={() => {
                      if (!closingPhysicalCashInput && cajaSession) {
                        const efVentas = Number(cajaSession.efectivo ?? cajaSession.registros_totales?.efectivo ?? 0);
                        const esperado = Math.max(0, (Number(cajaSession.monto_apertura) || 0) + efVentas + sumIngresosManuales - sumEgresosManuales);
                        setClosingPhysicalCashInput(String(esperado));
                      }
                      setShowCloseModal(true);
                    }}
                    className="w-full py-2.5 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-[10px] uppercase font-black transition-all cursor-pointer shadow-xs border border-[#ddd7ce] flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-300" />
                    Cierre de Turno comercial
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-4 rounded-xl border border-dashed border-stone-200 text-center bg-stone-50/50">
                  <span className="text-stone-400 text-[11px] block font-medium">No se registran turnos fiscales abiertos</span>
                  <span className="text-stone-400 text-[9px] block font-normal mt-0.5">Es indispensable abrir el turno para cobrar e imprimir tickets.</span>
                </div>
                
                <button
                  onClick={() => setShowOpenModal(true)}
                  className="w-full py-2 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black transition-all shadow cursor-pointer uppercase flex items-center justify-center gap-2"
                >
                  <Unlock className="w-3.5 h-3.5 text-amber-300" />
                  Abrir Caja Diaria
                </button>
              </div>
            )}

            {/* Print queue retry card */}
            {failedPrintsCount > 0 && (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 rounded-xl space-y-2 mt-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 animate-pulse text-amber-500" />
                    <span className="text-[10px] font-black uppercase tracking-wider">Cola de Impresión</span>
                  </div>
                  <span className="text-[9px] font-bold px-2 py-0.5 bg-amber-200/60 dark:bg-amber-800/40 text-amber-900 dark:text-amber-200 rounded-full font-mono">
                    {failedPrintsCount} {failedPrintsCount === 1 ? 'ticket' : 'tickets'}
                  </span>
                </div>
                <p className="text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                  Hay <strong>{failedPrintsCount}</strong> {failedPrintsCount === 1 ? 'ticket pendiente' : 'tickets pendientes'} de impresión física local acumulados.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    onClick={async () => {
                      try {
                        const res = await printerService.retryFailedPrints(printerConfig);
                        refreshFailedPrintsCount();
                        if (res.successCount > 0) {
                          toast.success(`¡Se imprimieron con éxito ${res.successCount} ticket(s) de la cola!`);
                        } else if (res.failedCount > 0) {
                          toast.error(`No se pudo imprimir. Siguen pendientes ${res.failedCount} ticket(s). Verifique la conexión del bridge local en el puerto 8012.`);
                        }
                      } catch (err: any) {
                        toast.error(`Error al reintentar impresión: ${err.message}`);
                      }
                    }}
                    className="py-2 px-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-[10px] uppercase font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-xs border border-amber-500"
                  >
                    <Printer className="w-3.5 h-3.5 text-amber-200" />
                    Reintentar ({failedPrintsCount})
                  </button>
                  <button
                    onClick={() => {
                      printerService.clearFailedPrints();
                      refreshFailedPrintsCount();
                      toast.info('Se descartaron los tickets pendientes de la cola local.');
                    }}
                    className="py-2 px-2 bg-stone-200 hover:bg-stone-300 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 rounded-xl text-[10px] uppercase font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 border border-stone-300 dark:border-stone-700"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400" />
                    Limpiar Cola
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* ACTIVE UNBILLED COMMANDS LIST */}
          <div className="glass-panel rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex justify-between items-center pb-2 border-b border-stone-100 dark:border-stone-800/80">
              <h4 className="font-black text-stone-800 dark:text-stone-100 font-sans tracking-tight text-xs uppercase flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-[#624A3E] dark:text-stone-300" />
                Comandas en Salón
              </h4>
              <span className="text-[9px] font-bold bg-[#F5F1E9] dark:bg-[#FAF7F0]/10 text-[#624A3E] dark:text-stone-300 border border-stone-150 dark:border-stone-800 rounded-full px-2 py-0.5 font-mono">
                {activeBills.length} pendientes
              </span>
            </div>

            {/* Quick search input */}
            {activeBills.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Buscar mesa o mozo..."
                  value={tableSearchFilter}
                  onChange={e => setTableSearchFilter(e.target.value)}
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-lg text-stone-800 dark:text-stone-200 placeholder-stone-400 focus:outline-none focus:ring-1 focus:ring-[#624A3E]"
                />
                {tableSearchFilter && (
                  <button
                    type="button"
                    onClick={() => setTableSearchFilter('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 border-none bg-transparent cursor-pointer p-0"
                    title="Limpiar filtro"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1">
              {activeBills.length === 0 ? (
                <div className="text-center p-8 border border-dashed border-stone-200 dark:border-stone-800 rounded-xl bg-stone-50/50 dark:bg-stone-900/30">
                  <CheckCircle className="w-7 h-7 text-emerald-500 mx-auto mb-2" />
                  <p className="text-[11px] text-stone-600 dark:text-stone-300 font-black uppercase">¡Salón al día!</p>
                  <p className="text-[10px] text-stone-400 mt-0.5">No hay comandas de mesas pendientes de cobro.</p>
                </div>
              ) : filteredActiveBills.length === 0 ? (
                <div className="text-center p-6 border border-dashed border-stone-200 dark:border-stone-800 rounded-xl bg-stone-50/50 dark:bg-stone-900/30">
                  <p className="text-xs font-bold text-stone-600 dark:text-stone-400">No se encontraron comandas</p>
                  <p className="text-[10px] text-stone-400 mt-0.5">No hay resultados para "{tableSearchFilter}".</p>
                  <button
                    type="button"
                    onClick={() => setTableSearchFilter('')}
                    className="mt-2 text-[10px] font-bold text-[#624A3E] dark:text-[#C8956A] hover:underline cursor-pointer border-none bg-transparent"
                  >
                    Ver todas las comandas ({activeBills.length})
                  </button>
                </div>
              ) : (
                filteredActiveBills.map(b => {
                  const itemsCountSum = b.items.reduce((sum, current) => sum + current.cantidad, 0);
                  const totalPrice = calculatePedidoTotal(b, productosMenu);

                  const isSelected = b.id_pedido === selectedPedidoId;
                  const isCuenta = Boolean((b as any).isEsperandoCuenta || (b as any).estado_comanda === 'esperando_cuenta');
                  const isReady = b.estado_comanda === 'listo';

                  return (
                    <button
                      key={b.id_pedido}
                      onClick={() => {
                        if (!cajaSession) {
                          toast.info('Recuerde abrir la caja para registrar cobros con ticket.');
                        }
                        setSelectedPedidoId(isSelected ? null : b.id_pedido);
                        setSplitPayerCount(1);
                        setActivePayerIndex(0);
                      }}
                      className={`w-full p-3.5 rounded-xl border text-left flex justify-between items-center gap-3 transition-all cursor-pointer ${
                        isSelected 
                          ? 'border-stone-900 bg-stone-950/5 font-extrabold shadow-2xs' 
                          : isCuenta
                            ? 'border-amber-300 dark:border-amber-800/80 bg-amber-50/40 dark:bg-amber-950/20 hover:bg-amber-50/80 text-stone-700 dark:text-stone-200'
                            : 'border-stone-200 dark:border-stone-800 hover:bg-stone-50 text-stone-600 dark:text-stone-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-extrabold text-stone-900 dark:text-stone-100 text-xs font-sans">
                            {formatTableDisplayTitle(b.numero_mesa)}
                          </span>
                          {isCuenta ? (
                            <span className="text-[8px] font-black px-2 py-0.5 rounded-full uppercase bg-amber-500 text-white flex items-center gap-0.5 animate-pulse shadow-xs">
                              <Bell className="w-2.5 h-2.5" /> Pide Cuenta
                            </span>
                          ) : isReady ? (
                            <span className="text-[8px] font-black px-1.5 py-0.2 rounded-full uppercase bg-emerald-100 text-emerald-800">
                              Listo
                            </span>
                          ) : (
                            <span className="text-[8px] font-black px-1.5 py-0.2 rounded-full uppercase bg-stone-150 text-stone-500">
                              {b.estado_comanda}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-stone-400 mt-1 font-medium font-sans flex items-center gap-1.5 flex-wrap">
                          <span>Mozo: {b.mozo}</span>
                          {b.fecha_hora && (
                            <span className="flex items-center gap-0.5 text-stone-500 font-mono">
                              <Clock className="w-2.5 h-2.5" />
                              {formatArgentinaTime(b.fecha_hora)}
                            </span>
                          )}
                          <span>• {itemsCountSum} items</span>
                        </p>
                      </div>

                      <div className="text-right">
                        <span className="font-mono text-stone-900 dark:text-stone-100 block text-xs font-black">${totalPrice.toLocaleString('es-AR')}</span>
                        <span className="text-[8px] font-bold text-stone-400 block font-mono">#{b.id_pedido}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* ÚLTIMOS COMPROBANTES EMITIDOS */}
          <div className="glass-panel rounded-2xl p-5 shadow-xs space-y-3 font-sans">
            <div className="flex justify-between items-center pb-2 border-b border-stone-100 dark:border-stone-800/80">
              <h4 className="font-black text-stone-800 dark:text-stone-100 font-sans tracking-tight text-xs uppercase flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-[#624A3E] dark:text-stone-300" />
                Últimos Comprobantes Emitidos
              </h4>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => refreshFacturas()}
                  disabled={isRefreshingFacturas}
                  className="p-1 rounded-md text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/5 transition-all cursor-pointer disabled:opacity-50"
                  title="Sincronizar comprobantes con Google Sheets"
                >
                  <RefreshCw className={`w-3 h-3 ${isRefreshingFacturas ? 'animate-spin text-amber-600' : ''}`} />
                </button>
                <span className="text-[9px] font-bold bg-[#F5F1E9] dark:bg-[#FAF7F0]/10 text-[#624A3E] dark:text-stone-300 border border-stone-200 dark:border-stone-800 rounded-full px-2 py-0.5 font-mono">
                  {lastFacturas.length} {lastFacturas.length === 1 ? 'ticket' : 'tickets'}
                </span>
              </div>
            </div>

            {lastFacturas.length > 0 ? (
              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {lastFacturas.map(factura => (
                  <div 
                    key={factura.id_factura} 
                    className="p-2.5 rounded-xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/40 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono font-black text-stone-800 dark:text-stone-200 truncate">
                          {factura.nro_ticket}
                        </span>
                        {factura.tipo && (
                          <span className="text-[8px] font-bold px-1.5 py-0.2 bg-[#624A3E]/10 text-[#624A3E] dark:text-[#C8956A] rounded">
                            {factura.tipo === 'ticket' ? 'Ticket' : `Factura ${factura.tipo}`}
                          </span>
                        )}
                        <span className="text-[9px] font-bold text-stone-700 dark:text-stone-300 bg-amber-500/10 dark:bg-amber-400/10 border border-amber-600/20 dark:border-amber-400/20 px-1.5 py-0.5 rounded flex items-center gap-1 font-mono">
                          <Clock className="w-2.5 h-2.5 text-amber-700 dark:text-amber-400 shrink-0" />
                          {formatArgentinaDateTime(factura.fecha_completa || factura.fecha || Date.now())}
                        </span>
                      </div>
                      <p className="text-[9px] text-stone-400 truncate">
                        {factura.cliente || 'Consumidor Final'} • ${factura.total.toLocaleString('es-AR')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => printFacturaHistorialTermica(factura)}
                        className="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 text-[9px] font-black uppercase cursor-pointer border border-stone-200 dark:border-stone-700 transition-all shadow-2xs flex items-center gap-1"
                        title="Imprimir comprobante en ticketera térmica"
                      >
                        <Printer className="w-3 h-3" /> Ticket
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadFacturaHistorialPdf(factura)}
                        className="px-2.5 py-1 rounded-lg bg-[#624A3E] hover:bg-[#503C32] text-white text-[9px] font-black uppercase shrink-0 cursor-pointer border-none transition-all shadow-2xs"
                        title="Descargar comprobante en PDF"
                      >
                        PDF
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[10px] text-stone-400 italic text-center py-3">
                Aún no hay comprobantes emitidos en el historial de caja.
              </p>
            )}
          </div>

        </div>

        {/* RIGHT COLUMN: MAIN CHECKOUT WORKSPACE (LG: Span 8) */}
        <div className="lg:col-span-8">
          {selectedPedido ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              
              {/* INTERACTIVE FORMULERS (MD: Span 7) */}
              <div className="md:col-span-7 bg-white dark:bg-stone-900/40 p-5 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-sm space-y-4">
                
                <div className="flex justify-between items-center bg-[#F5F1E9] dark:bg-[#8C6239]/40 p-3 border border-stone-200/50 dark:border-stone-800/80 rounded-xl">
                  <div>
                    <span className="text-[8px] font-black uppercase text-[#624A3E] dark:text-[#C8956A] block">Cuenta Activa</span>
                    <h4 className="font-extrabold text-stone-900 dark:text-stone-100 text-xs font-sans">{formatTableDisplayTitle(selectedPedido.numero_mesa)}</h4>
                  </div>
                  
                  <div className="text-right">
                    <span className="text-[8px] font-black uppercase text-stone-400 block">Subtotal Carta</span>
                    <p className="font-mono text-stone-900 dark:text-stone-100 font-extrabold text-xs">${orderBreakdowns.subtotal.toLocaleString('es-AR')}</p>
                  </div>
                </div>

                {/* Customer Loyalty Search / Register */}
                <div className="bg-stone-50 dark:bg-stone-900/50 p-3.5 rounded-xl border border-stone-200/80 dark:border-stone-800/80 space-y-3 font-sans">
                  <span className="text-[9px] font-black text-stone-500 dark:text-stone-400 uppercase block tracking-wider">
                    Programa de Fidelización (Clientes Club El Patrón)
                  </span>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Buscar por DNI o CUIT..."
                      value={dniCuitBuscar}
                      onChange={e => setDniCuitBuscar(e.target.value)}
                      className="flex-1 text-xs p-2 border border-stone-200 dark:border-stone-800 rounded-lg bg-white dark:bg-stone-950 font-mono text-stone-850 dark:text-stone-150 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleBuscarCliente}
                      className="px-3 py-2 bg-[#624A3E] hover:bg-[#523e34] text-white text-xs font-black uppercase rounded-lg cursor-pointer transition-all active:scale-95 shrink-0 border-none"
                    >
                      Buscar
                    </button>
                  </div>

                  {selectedCliente ? (
                    <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/30 p-3 rounded-lg flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300">
                      <div>
                        <p className="font-extrabold flex items-center gap-1">
                          <CheckCircle className="w-4 h-4 text-emerald-600" />
                          {selectedCliente.nombre}
                        </p>
                        <p className="text-[10px] text-stone-500 dark:text-stone-400 mt-0.5">
                          DNI/CUIT: {selectedCliente.dni_cuit} • Tel: {selectedCliente.telefono || 'N/A'}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold block uppercase tracking-wider text-stone-500">Puntos Club</span>
                        <span className="font-mono text-base font-extrabold text-emerald-700 dark:text-emerald-400">{selectedCliente.puntos} pts</span>
                        {selectedCliente.puntos > 0 && (
                          <div className="mt-1 flex items-center gap-1.5 justify-end">
                            <span className="text-[8px] font-bold text-stone-500">Redimir:</span>
                            <input
                              type="number"
                              min="0"
                              max={selectedCliente.puntos}
                              value={puntosRedimidos || ''}
                              onChange={e => setPuntosRedimidos(Math.min(selectedCliente.puntos, Math.max(0, parseInt(e.target.value) || 0)))}
                              className="p-1 border border-stone-200 dark:border-stone-800 rounded w-16 text-xs text-center font-mono font-bold text-stone-800 dark:text-stone-100 bg-white dark:bg-stone-900"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    dniCuitBuscar.trim() && (
                      <div className="bg-stone-100/80 dark:bg-stone-950/40 border border-stone-200 dark:border-stone-800 p-3.5 rounded-lg space-y-2.5">
                        <p className="text-[10px] text-stone-500 dark:text-stone-400 font-bold italic">
                          Cliente no encontrado. Complete los datos si desea registrarlo en el club:
                        </p>
                        <form onSubmit={handleRegistrarCliente} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <div>
                            <label className="text-[8px] font-bold text-stone-400 block mb-0.5">Nombre *</label>
                            <input
                              type="text"
                              required
                              value={nombreNuevoCliente}
                              onChange={e => setNombreNuevoCliente(e.target.value)}
                              className="w-full p-2 border border-stone-200 dark:border-stone-800 rounded-lg bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200"
                              placeholder="Ej. José López"
                            />
                          </div>
                          <div>
                            <label className="text-[8px] font-bold text-stone-400 block mb-0.5">Email</label>
                            <input
                              type="email"
                              value={emailNuevoCliente}
                              onChange={e => setEmailNuevoCliente(e.target.value)}
                              className="w-full p-2 border border-stone-200 dark:border-stone-800 rounded-lg bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200"
                              placeholder="Ej. jose@mail.com"
                            />
                          </div>
                          <div>
                            <label className="text-[8px] font-bold text-stone-400 block mb-0.5">Teléfono</label>
                            <input
                              type="text"
                              value={telNuevoCliente}
                              onChange={e => setTelNuevoCliente(e.target.value)}
                              className="w-full p-2 border border-stone-200 dark:border-stone-800 rounded-lg bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200"
                              placeholder="Ej. +54 9..."
                            />
                          </div>
                          <div className="flex items-end">
                            <button
                              type="submit"
                              className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase rounded-lg cursor-pointer border-none"
                            >
                              Registrar Cliente
                            </button>
                          </div>
                        </form>
                      </div>
                    )
                  )}
                </div>

                {/* Caja registra el cobro y emite solo un ticket interno. La autorización fiscal vive en Facturación. */}
                <div className="p-3.5 bg-amber-50/70 dark:bg-amber-950/15 border border-amber-200 dark:border-amber-900/50 rounded-xl font-sans flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-left">
                    <Receipt className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="text-[10px] font-black uppercase text-amber-900 dark:text-amber-300 block">Ticket normal de consumo</span>
                      <p className="text-[9px] text-amber-800/80 dark:text-amber-300/80 mt-0.5 leading-relaxed">
                        Caja cobra e imprime un ticket interno centrado de {printerConfig.paperWidth || '58mm'}, sin CAE ni QR fiscal. Si el cliente necesita Factura C, emitila después desde Facturación usando este cobro.
                      </p>
                    </div>
                  </div>
                  {onOpenFacturacion && (
                    <button
                      type="button"
                      onClick={onOpenFacturacion}
                      className="shrink-0 px-3 py-2 rounded-lg bg-white dark:bg-stone-900 border border-amber-300 dark:border-amber-800 text-[9px] font-black uppercase text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/30 cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Ir a Facturación
                    </button>
                  )}
                </div>

                {/* Divide account options */}
                <div className="p-3.5 bg-stone-50/80 dark:bg-stone-900/30 border border-stone-200 dark:border-stone-800 rounded-xl space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase text-stone-600 dark:text-stone-300 tracking-wider">
                      Modalidad de Cobro & División
                    </span>
                    <div className="flex gap-1 bg-stone-200/60 dark:bg-stone-800/80 p-0.5 rounded-lg text-[9px] font-bold self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setSplitByProducts(false);
                          setSelectedProductsForSplit([]);
                        }}
                        className={`px-2.5 py-1 rounded-md transition-all cursor-pointer border-none ${
                          !splitByProducts
                            ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-2xs font-black'
                            : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 bg-transparent'
                        }`}
                      >
                        Partes Iguales (Personas)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSplitByProducts(true);
                          setSplitPayerCount(1);
                          setActivePayerIndex(0);
                          if (selectedPedido && selectedProductsForSplit.length === 0) {
                            setSelectedProductsForSplit(selectedPedido.items.map(it => it.id_producto));
                          }
                        }}
                        className={`px-2.5 py-1 rounded-md transition-all cursor-pointer border-none ${
                          splitByProducts
                            ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-2xs font-black'
                            : 'text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 bg-transparent'
                        }`}
                      >
                        Por Platos / Ítems
                      </button>
                    </div>
                  </div>

                  {splitByProducts ? (
                    <div className="space-y-2 bg-white dark:bg-stone-900 p-3 rounded-xl border border-stone-200 dark:border-stone-800">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-[10px] font-black uppercase text-[#624A3E] dark:text-[#C8956A]">
                          Tilde los platos que abona este comensal:
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedProductsForSplit.length === selectedPedido.items.length) {
                              setSelectedProductsForSplit([]);
                            } else {
                              setSelectedProductsForSplit(selectedPedido.items.map(it => it.id_producto));
                            }
                          }}
                          className="text-[9px] font-black uppercase text-[#624A3E] dark:text-[#C8956A] hover:underline cursor-pointer border-none bg-transparent"
                        >
                          {selectedProductsForSplit.length === selectedPedido.items.length ? 'Deseleccionar todos' : 'Tildar todos'}
                        </button>
                      </div>

                      <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                        {selectedPedido.items.map((it, idx) => {
                          const isChecked = selectedProductsForSplit.includes(it.id_producto);
                          const unitPrice = resolvePedidoItemUnitPrice(it, productosMenu);
                          const lineTotal = unitPrice * it.cantidad;

                          return (
                            <label
                              key={idx}
                              className={`flex items-center justify-between p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                isChecked
                                  ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-300 dark:border-amber-800/60 font-bold text-stone-850 dark:text-stone-100'
                                  : 'bg-stone-50 dark:bg-stone-950 border-stone-200 dark:border-stone-800 text-stone-400'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedProductsForSplit([...selectedProductsForSplit, it.id_producto]);
                                    } else {
                                      setSelectedProductsForSplit(selectedProductsForSplit.filter(id => id !== it.id_producto));
                                    }
                                  }}
                                  className="rounded text-[#624A3E] focus:ring-[#624A3E] cursor-pointer"
                                />
                                <span>{it.cantidad}x {it.nombre}</span>
                              </div>
                              <span className="font-mono">${lineTotal.toLocaleString('es-AR')}</span>
                            </label>
                          );
                        })}
                      </div>

                      {selectedProductsForSplit.length === 0 && (
                        <p className="text-[9px] text-amber-700 dark:text-amber-400 font-bold italic text-center">
                          * Tilde al menos un producto para calcular el total parcial a cobrar.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      <div className="p-3 bg-[#F5F1E9]/50 dark:bg-[#8C6239]/10 border border-stone-200 dark:border-stone-800 rounded-xl space-y-2">
                        <h5 className="text-[10px] font-black text-stone-600 dark:text-stone-300 flex items-center gap-1 uppercase tracking-wider">
                          <Users className="w-3.5 h-3.5 text-[#624A3E] dark:text-stone-300" /> Partes Comensales (Partes Iguales)
                        </h5>
                        
                        <div className="flex items-center justify-between gap-2 bg-[#FAF7F0] dark:bg-[#8C6239]/40 border border-stone-200/50 p-1.5 rounded-lg">
                          <button
                            onClick={() => {
                              setSplitPayerCount(prev => Math.max(1, prev - 1));
                              setActivePayerIndex(0);
                            }}
                            className="w-7 h-7 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold flex items-center justify-center cursor-pointer transition-all active:scale-95 rounded-lg border-none"
                          >
                            -
                          </button>
                          <span className="text-xs font-mono font-black text-stone-900 dark:text-stone-100">
                            {splitPayerCount} {splitPayerCount === 1 ? 'persona' : 'personas'}
                          </span>
                          <button
                            onClick={() => {
                              setSplitPayerCount(prev => prev + 1);
                              setActivePayerIndex(0);
                            }}
                            className="w-7 h-7 bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold flex items-center justify-center cursor-pointer transition-all active:scale-95 rounded-lg border-none"
                          >
                            +
                          </button>
                        </div>

                        {splitPayerCount > 1 && (
                          <div className="text-[10px] text-stone-600 leading-normal bg-white p-2 rounded border border-stone-150 space-y-0.5 text-center">
                            <p className="font-bold">Monto partes iguales:</p>
                            <p className="text-emerald-700 text-xs font-black font-mono">
                              ${(orderBreakdowns.finalTotal / splitPayerCount).toLocaleString('es-AR', { maximumFractionDigits: 1 })} c/u
                            </p>
                            <span className="bg-[#624A3E]/10 text-[#624A3E] px-1.5 py-0.2 rounded font-extrabold text-[8px] tracking-wider uppercase inline-block">
                              Pagador Actual: {activePayerIndex + 1} de {splitPayerCount}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Manual discounts & tip adjustments */}
                      <div className="p-3 bg-stone-50 dark:bg-[#FAF7F0]/5 border border-stone-200 dark:border-stone-800 rounded-xl space-y-2.5">
                        <h5 className="text-[10px] font-black text-stone-600 dark:text-stone-300 flex items-center gap-1 uppercase tracking-wider">
                          <Percent className="w-3.5 h-3.5 text-[#624A3E] dark:text-stone-300" /> Bonificación & Propinas
                        </h5>
                        
                        <div className="grid grid-cols-2 gap-2.5">
                          {/* Descuento Manual */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[8px] font-bold text-stone-500 uppercase">Manual Desc %</label>
                              {orderBreakdowns.manualDeduction > 0 && (
                                <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400">
                                  -${orderBreakdowns.manualDeduction.toLocaleString('es-AR')}
                                </span>
                              )}
                            </div>
                            <div className="relative">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                value={descuentoPorcentaje === 0 ? '' : descuentoPorcentaje}
                                placeholder="0"
                                onChange={e => {
                                  const raw = e.target.value;
                                  if (raw === '') {
                                    setDescuentoPorcentaje(0);
                                    return;
                                  }
                                  const val = parseFloat(raw);
                                  setDescuentoPorcentaje(isNaN(val) ? 0 : Math.min(100, Math.max(0, val)));
                                }}
                                className="w-full text-xs p-1.5 pr-6 border border-stone-200 dark:border-stone-800 rounded bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 font-bold font-sans focus:outline-none focus:ring-1 focus:ring-[#624A3E]"
                              />
                              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-400 pointer-events-none">%</span>
                            </div>
                            <div className="flex gap-1">
                              {[0, 5, 10, 15, 20].map(pct => (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => setDescuentoPorcentaje(pct)}
                                  className={`flex-1 py-0.5 text-[8px] font-bold rounded transition-colors ${
                                    descuentoPorcentaje === pct
                                      ? 'bg-[#624A3E] text-white shadow-xs'
                                      : 'bg-stone-200/70 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-300 dark:hover:bg-stone-700'
                                  }`}
                                >
                                  {pct}%
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Propina Manual */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-[8px] font-bold text-stone-500 uppercase">Propina %</label>
                              {orderBreakdowns.propinaValue > 0 && (
                                <span className="text-[9px] font-black text-amber-600 dark:text-amber-400">
                                  +${orderBreakdowns.propinaValue.toLocaleString('es-AR')}
                                </span>
                              )}
                            </div>
                            <div className="relative">
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                value={propinaPorcentaje === 0 ? '' : propinaPorcentaje}
                                placeholder="0"
                                onChange={e => {
                                  const raw = e.target.value;
                                  if (raw === '') {
                                    setPropinaPorcentaje(0);
                                    return;
                                  }
                                  const val = parseFloat(raw);
                                  setPropinaPorcentaje(isNaN(val) ? 0 : Math.min(100, Math.max(0, val)));
                                }}
                                className="w-full text-xs p-1.5 pr-6 border border-stone-200 dark:border-stone-800 rounded bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 font-bold font-sans focus:outline-none focus:ring-1 focus:ring-[#624A3E]"
                              />
                              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-400 pointer-events-none">%</span>
                            </div>
                            <div className="flex gap-1">
                              {[0, 5, 10, 15, 20].map(pct => (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => setPropinaPorcentaje(pct)}
                                  className={`flex-1 py-0.5 text-[8px] font-bold rounded transition-colors ${
                                    propinaPorcentaje === pct
                                      ? 'bg-[#624A3E] text-white shadow-xs'
                                      : 'bg-stone-200/70 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-300 dark:hover:bg-stone-700'
                                  }`}
                                >
                                  {pct}%
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {splitByProducts && (
                    <div className="p-3 bg-stone-50 dark:bg-[#FAF7F0]/5 border border-stone-200 dark:border-stone-800 rounded-xl space-y-2.5">
                      <h5 className="text-[10px] font-black text-stone-600 dark:text-stone-300 flex items-center gap-1 uppercase tracking-wider">
                        <Percent className="w-3.5 h-3.5 text-[#624A3E] dark:text-stone-300" /> Bonificación & Propinas
                      </h5>
                      <div className="grid grid-cols-2 gap-2.5">
                        {/* Descuento Manual */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[8px] font-bold text-stone-500 uppercase">Manual Desc %</label>
                            {orderBreakdowns.manualDeduction > 0 && (
                              <span className="text-[9px] font-black text-emerald-600 dark:text-emerald-400">
                                -${orderBreakdowns.manualDeduction.toLocaleString('es-AR')}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="any"
                              value={descuentoPorcentaje === 0 ? '' : descuentoPorcentaje}
                              placeholder="0"
                              onChange={e => {
                                const raw = e.target.value;
                                if (raw === '') {
                                  setDescuentoPorcentaje(0);
                                  return;
                                }
                                const val = parseFloat(raw);
                                setDescuentoPorcentaje(isNaN(val) ? 0 : Math.min(100, Math.max(0, val)));
                              }}
                              className="w-full text-xs p-1.5 pr-6 border border-stone-200 dark:border-stone-800 rounded bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 font-bold font-sans focus:outline-none focus:ring-1 focus:ring-[#624A3E]"
                            />
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-400 pointer-events-none">%</span>
                          </div>
                          <div className="flex gap-1">
                            {[0, 5, 10, 15, 20].map(pct => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setDescuentoPorcentaje(pct)}
                                className={`flex-1 py-0.5 text-[8px] font-bold rounded transition-colors ${
                                  descuentoPorcentaje === pct
                                    ? 'bg-[#624A3E] text-white shadow-xs'
                                    : 'bg-stone-200/70 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-300 dark:hover:bg-stone-700'
                                }`}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Propina Manual */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[8px] font-bold text-stone-500 uppercase">Propina %</label>
                            {orderBreakdowns.propinaValue > 0 && (
                              <span className="text-[9px] font-black text-amber-600 dark:text-amber-400">
                                +${orderBreakdowns.propinaValue.toLocaleString('es-AR')}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="any"
                              value={propinaPorcentaje === 0 ? '' : propinaPorcentaje}
                              placeholder="0"
                              onChange={e => {
                                const raw = e.target.value;
                                if (raw === '') {
                                  setPropinaPorcentaje(0);
                                  return;
                                }
                                const val = parseFloat(raw);
                                setPropinaPorcentaje(isNaN(val) ? 0 : Math.min(100, Math.max(0, val)));
                              }}
                              className="w-full text-xs p-1.5 pr-6 border border-stone-200 dark:border-stone-800 rounded bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-300 font-bold font-sans focus:outline-none focus:ring-1 focus:ring-[#624A3E]"
                            />
                            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-400 pointer-events-none">%</span>
                          </div>
                          <div className="flex gap-1">
                            {[0, 5, 10, 15, 20].map(pct => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setPropinaPorcentaje(pct)}
                                className={`flex-1 py-0.5 text-[8px] font-bold rounded transition-colors ${
                                  propinaPorcentaje === pct
                                    ? 'bg-[#624A3E] text-white shadow-xs'
                                    : 'bg-stone-200/70 dark:bg-stone-800 text-stone-600 dark:text-stone-400 hover:bg-stone-300 dark:hover:bg-stone-700'
                                }`}
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* PAYMENT TYPE / MIXED PAYMENTS LAYOUT */}
                <div className="glass-panel p-4 rounded-xl space-y-3.5">
                  <div>
                    <label className="text-[10px] font-black text-stone-500 uppercase tracking-widest block mb-1.5">
                      Método de Liquidación Caja
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {[
                        { key: 'efectivo', label: 'Efectivo', icon: <Coins className="w-3.5 h-3.5 text-[#E8B800]" /> },
                        { key: 'debito', label: 'Tarjeta Débito', icon: <CreditCard className="w-3.5 h-3.5 text-blue-600" /> },
                        { key: 'tarjeta', label: 'Tarjeta Crédito', icon: <CreditCard className="w-3.5 h-3.5 text-indigo-600" /> },
                        { key: 'transferencia', label: 'Transferencia', icon: <Landmark className="w-3.5 h-3.5 text-purple-600" /> },
                        { key: 'mp_qr', label: 'MercadoPago QR', icon: <Smartphone className="w-3.5 h-3.5 text-teal-600" /> },
                        { key: 'mixto', label: 'Pago Mixto (Varios)', icon: <TrendingUp className="w-3.5 h-3.5 text-emerald-600" /> }
                      ].map(m => (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => {
                            setMetodoPago(m.key as any);
                            setMixedPayments([]);
                            setMontoEntregadoEfectivo('');
                          }}
                          className={`p-2.5 rounded-xl text-xs font-black flex items-center justify-start gap-2 border transition-all cursor-pointer ${
                            metodoPago === m.key 
                              ? 'btn-premium-primary glow-gold border-[#E8B800]'
                              : 'btn-premium-secondary'
                          }`}
                        >
                          {m.icon}
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Cash change dynamic helper */}
                  {metodoPago === 'efectivo' && (
                    <div className="space-y-2 bg-[#F5F1E9]/40 dark:bg-stone-900/40 p-3 rounded-xl border border-stone-200/50 dark:border-stone-850">
                      <div className="flex justify-between items-center text-xs font-bold text-stone-650 dark:text-stone-300">
                        <label className="uppercase text-[9px]">Efectivo Entregado por Cliente</label>
                        {calculatedChange > 0 && (
                          <span className="text-[#22C55E] font-black uppercase text-[9px] animate-pulse">Vuelto Sugerido</span>
                        )}
                      </div>

                      <div className="flex gap-2 items-center">
                        <input 
                          type="number" 
                          placeholder="Ingrese monto ej: $5000"
                          value={montoEntregadoEfectivo}
                          onChange={e => setMontoEntregadoEfectivo(e.target.value)}
                          className="flex-1 p-2 text-xs border border-stone-200 dark:border-stone-800 rounded bg-white dark:bg-stone-950 font-mono font-bold text-stone-800 dark:text-stone-100 focus:outline-none"
                        />
                        {calculatedChange > 0 && (
                          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 text-[#22C55E] font-mono font-black text-sm">
                            ${calculatedChange.toLocaleString('es-AR')}
                          </span>
                        )}
                      </div>

                      {/* Quick cash denomination buttons */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[8px] font-bold text-stone-400 uppercase">Atajos:</span>
                        <button
                          type="button"
                          onClick={() => setMontoEntregadoEfectivo(String(orderBreakdowns.finalTotal))}
                          className="px-2 py-0.5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 rounded text-[9px] font-bold cursor-pointer border border-stone-200 dark:border-stone-700 transition-colors"
                        >
                          Exacto (${orderBreakdowns.finalTotal.toLocaleString('es-AR')})
                        </button>
                        {[10000, 20000, 50000, 100000].map(amt => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setMontoEntregadoEfectivo(String(amt))}
                            className="px-2 py-0.5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 rounded text-[9px] font-mono font-bold cursor-pointer border border-stone-200 dark:border-stone-700 transition-colors"
                          >
                            ${amt.toLocaleString('es-AR')}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* MercadoPago dynamic QR code placeholder */}
                  {metodoPago === 'mp_qr' && (
                    <div className="bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-900/40 p-4 rounded-xl space-y-3 animate-fadeIn">
                      <div className="flex items-center gap-2 text-teal-800 dark:text-teal-300">
                        <Smartphone className="w-4 h-4 text-teal-600 animate-pulse" />
                        <span className="text-[10px] font-black uppercase tracking-wider">Código QR de Pago MercadoPago</span>
                      </div>
                      <div className="flex flex-col sm:flex-row items-center gap-4 bg-white dark:bg-stone-900 p-3 rounded-lg border border-teal-150/50 dark:border-teal-900/30">
                        <div className="w-24 h-24 bg-white p-1 rounded-lg border border-stone-250/60 flex items-center justify-center shrink-0">
                          <svg viewBox="0 0 100 100" className="w-full h-full text-stone-900">
                            <rect x="0" y="0" width="100" height="100" fill="white" />
                            <rect x="5" y="5" width="25" height="25" fill="black" />
                            <rect x="8" y="8" width="19" height="19" fill="white" />
                            <rect x="12" y="12" width="11" height="11" fill="black" />
                            
                            <rect x="70" y="5" width="25" height="25" fill="black" />
                            <rect x="73" y="8" width="19" height="19" fill="white" />
                            <rect x="77" y="12" width="11" height="11" fill="black" />
                            
                            <rect x="5" y="70" width="25" height="25" fill="black" />
                            <rect x="8" y="73" width="19" height="19" fill="white" />
                            <rect x="12" y="77" width="11" height="11" fill="black" />
                            
                            <rect x="42" y="42" width="16" height="16" fill="black" rx="3" />
                            <rect x="45" y="45" width="10" height="10" fill="white" rx="1.5" />
                            <circle cx="50" cy="50" r="3" fill="#009EE3" />
                            
                            <rect x="35" y="10" width="5" height="15" fill="black" />
                            <rect x="45" y="5" width="10" height="5" fill="black" />
                            <rect x="60" y="15" width="5" height="10" fill="black" />
                            <rect x="10" y="35" width="15" height="5" fill="black" />
                            <rect x="15" y="45" width="5" height="10" fill="black" />
                            <rect x="30" y="30" width="10" height="10" fill="black" />
                            <rect x="35" y="45" width="5" height="5" fill="black" />
                            
                            <rect x="70" y="35" width="15" height="5" fill="black" />
                            <rect x="80" y="45" width="10" height="5" fill="black" />
                            <rect x="85" y="55" width="10" height="10" fill="black" />
                            <rect x="65" y="60" width="5" height="15" fill="black" />
                            <rect x="75" y="70" width="15" height="5" fill="black" />
                            <rect x="70" y="80" width="5" height="10" fill="black" />
                            <rect x="85" y="80" width="10" height="5" fill="black" />
                            
                            <rect x="35" y="65" width="5" height="15" fill="black" />
                            <rect x="45" y="75" width="15" height="5" fill="black" />
                            <rect x="55" y="65" width="5" height="10" fill="black" />
                            <rect x="35" y="85" width="20" height="5" fill="black" />
                          </svg>
                        </div>
                        <div className="flex-1 text-xs text-stone-600 dark:text-stone-300 space-y-1 text-left">
                          <p className="font-extrabold text-[#624A3E] dark:text-[#C8956A]">Código QR de Cobro</p>
                          <p className="text-[10px] leading-relaxed">Presente este código QR al comensal para abonar desde cualquier billetera virtual (MercadoPago, MODO, etc.). El importe de <strong className="font-mono text-emerald-600">${orderBreakdowns.finalTotal.toLocaleString('es-AR')}</strong> se cargará automáticamente al escanear.</p>
                          <span className="inline-block bg-teal-100 text-teal-800 px-2 py-0.5 rounded font-black text-[8px] uppercase tracking-wider mt-1">Sincronizado vía MercadoPago API</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mixed Payment Rows interface */}
                  {metodoPago === 'mixto' && (
                    <div className="space-y-4 bg-stone-50/90 dark:bg-stone-950/80 p-4 rounded-xl border border-stone-200 dark:border-stone-800 shadow-xs">
                      {/* Header with progress and remaining count */}
                      <div className="space-y-2 border-b border-stone-200 dark:border-stone-800 pb-3">
                        <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs">
                          <span className="font-extrabold uppercase text-[#624A3E] dark:text-[#C8956A] flex items-center gap-1.5">
                            <TrendingUp className="w-4 h-4 text-emerald-600" /> Desglose de Pago Mixto
                          </span>
                          <div className="flex items-center gap-2 font-mono">
                            <span className="text-stone-500 text-[11px]">
                              Total Cuenta: <strong className="text-stone-900 dark:text-stone-100">${orderBreakdowns.finalTotal.toLocaleString('es-AR')}</strong>
                            </span>
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                              rawRemainingMixedBalance === 0 
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' 
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                            }`}>
                              {rawRemainingMixedBalance === 0 ? '✓ Total Cubierto' : `Faltan $${rawRemainingMixedBalance.toLocaleString('es-AR')}`}
                            </span>
                          </div>
                        </div>
                        
                        {/* Visual Progress Bar */}
                        <div className="w-full bg-stone-200 dark:bg-stone-800 h-2 rounded-full overflow-hidden">
                          <div 
                            className={`h-full transition-all duration-300 ${
                              rawRemainingMixedBalance === 0 ? 'bg-emerald-500' : 'bg-[#624A3E]'
                            }`}
                            style={{ width: `${Math.min(100, Math.round((mixedSum / (orderBreakdowns.finalTotal || 1)) * 100))}%` }}
                          />
                        </div>
                      </div>

                      {/* List of currently added payments */}
                      {mixedPayments.length > 0 ? (
                        <div className="space-y-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-stone-500 dark:text-stone-400 block">
                            Medios Asignados ({mixedPayments.length}):
                          </span>
                          {mixedPayments.map((p, idx) => (
                            <div key={idx} className="flex justify-between items-center bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 px-3 py-2.5 rounded-xl text-xs font-bold text-stone-800 dark:text-stone-200 shadow-2xs">
                              <span className="flex items-center gap-2">
                                {p.metodo === 'efectivo' && <Coins className="w-4 h-4 text-emerald-600" />}
                                {p.metodo === 'debito' && <CreditCard className="w-4 h-4 text-blue-600" />}
                                {(p.metodo === 'tarjeta' || p.metodo === 'credito') && <CreditCard className="w-4 h-4 text-indigo-600" />}
                                {p.metodo === 'transferencia' && <Landmark className="w-4 h-4 text-purple-600" />}
                                {p.metodo === 'mp_qr' && <Smartphone className="w-4 h-4 text-teal-600" />}
                                <span>
                                  {p.metodo === 'efectivo' ? 'Efectivo' :
                                   p.metodo === 'debito' ? 'Tarjeta Débito' :
                                   p.metodo === 'tarjeta' || p.metodo === 'credito' ? 'Tarjeta Crédito' :
                                   p.metodo === 'transferencia' ? 'Transferencia' :
                                   p.metodo === 'mp_qr' ? 'MercadoPago QR' : p.metodo}
                                </span>
                              </span>
                              <div className="flex items-center gap-3">
                                <span className="font-mono text-sm font-extrabold text-stone-900 dark:text-stone-100">
                                  ${p.monto.toLocaleString('es-AR')}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveMixedPayment(idx)}
                                  className="p-1 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer border-none bg-transparent"
                                  title="Quitar este pago"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="p-3 text-center bg-white/60 dark:bg-stone-900/60 rounded-xl border border-dashed border-stone-200 dark:border-stone-800">
                          <p className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                            Aún no ingresaste pagos parciales. Selecciona el medio y el monto a continuación:
                          </p>
                        </div>
                      )}

                      {/* Add partial form */}
                      {rawRemainingMixedBalance > 0 ? (
                        <form onSubmit={handleAddMixedPayment} className="space-y-3 bg-white dark:bg-stone-900 p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 shadow-2xs">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* Selector de Medio */}
                            <div>
                              <label className="text-[10px] font-black uppercase text-stone-500 dark:text-stone-400 block mb-1">
                                Medio de Pago
                              </label>
                              <select
                                value={mixedMetodoInput}
                                onChange={e => setMixedMetodoInput(e.target.value)}
                                className="w-full bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 text-xs p-2.5 rounded-lg text-stone-800 dark:text-stone-200 font-bold focus:outline-none focus:ring-1 focus:ring-[#624A3E]"
                              >
                                <option value="efectivo">💵 Efectivo</option>
                                <option value="debito">💳 Tarjeta Débito</option>
                                <option value="tarjeta">💳 Tarjeta Crédito</option>
                                <option value="transferencia">🏦 Transferencia</option>
                                <option value="mp_qr">📱 MercadoPago QR</option>
                              </select>
                            </div>

                            {/* Input de Monto */}
                            <div>
                              <div className="flex justify-between items-center mb-1">
                                <label className="text-[10px] font-black uppercase text-stone-500 dark:text-stone-400 block">
                                  Monto a Asignar
                                </label>
                                <span className="text-[10px] text-stone-400 font-mono">
                                  Máx: ${rawRemainingMixedBalance.toLocaleString('es-AR')}
                                </span>
                              </div>
                              <div className="relative">
                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 font-bold text-xs">$</span>
                                <input
                                  type="number"
                                  min="1"
                                  max={rawRemainingMixedBalance}
                                  step="any"
                                  placeholder="0"
                                  value={mixedMontoInput}
                                  onChange={e => {
                                    setMixedMontoInput(e.target.value);
                                    if (mixedMetodoInput === 'efectivo') {
                                      setMontoEntregadoEfectivo(e.target.value);
                                    }
                                  }}
                                  className="w-full bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 pl-6 pr-3 py-2 text-xs rounded-lg font-mono font-extrabold text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#624A3E]"
                                />
                              </div>
                            </div>
                          </div>

                          {/* Quick fill shortcuts and Add button */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-stone-100 dark:border-stone-800">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[9px] font-bold text-stone-400 uppercase">Cargar:</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setMixedMontoInput(String(rawRemainingMixedBalance));
                                  if (mixedMetodoInput === 'efectivo') {
                                    setMontoEntregadoEfectivo(String(rawRemainingMixedBalance));
                                  }
                                }}
                                className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800/80 rounded-lg text-[10px] font-black cursor-pointer transition-all active:scale-95"
                              >
                                Restante (${rawRemainingMixedBalance.toLocaleString('es-AR')})
                              </button>
                              {rawRemainingMixedBalance > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const half = Math.round(rawRemainingMixedBalance / 2);
                                    setMixedMontoInput(String(half));
                                    if (mixedMetodoInput === 'efectivo') {
                                      setMontoEntregadoEfectivo(String(half));
                                    }
                                  }}
                                  className="px-2 py-1 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 rounded-lg text-[10px] font-bold cursor-pointer"
                                >
                                  50% (${Math.round(rawRemainingMixedBalance / 2).toLocaleString('es-AR')})
                                </button>
                              )}
                            </div>

                            <button
                              type="submit"
                              className="px-4 py-2 bg-[#624A3E] hover:bg-[#503C32] text-white text-xs font-black uppercase rounded-lg cursor-pointer flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all border-none ml-auto"
                            >
                              <Plus className="w-4 h-4" /> Agregar Pago
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-xs font-bold">
                          <span className="flex items-center gap-1.5">
                            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                            Total asignado por completo (${mixedSum.toLocaleString('es-AR')})
                          </span>
                          <span className="text-[10px] uppercase font-black px-2 py-0.5 bg-emerald-600 text-white rounded-md">
                            Listo para cobrar
                          </span>
                        </div>
                      )}

                      {/* Cash change for mixed cash payments */}
                      {mixedPayments.some(p => p.metodo === 'efectivo') && (
                        <div className="bg-white dark:bg-stone-900 p-3 rounded-xl border border-stone-200 dark:border-stone-800 space-y-2">
                          <div className="flex justify-between items-center text-xs">
                            <span className="text-stone-600 dark:text-stone-300 font-bold uppercase text-[10px] flex items-center gap-1">
                              <Coins className="w-3.5 h-3.5 text-emerald-600" /> Vuelto para parte en Efectivo (
                              ${(mixedPayments.find(p => p.metodo === 'efectivo')?.monto || 0).toLocaleString('es-AR')}
                              )
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 font-bold text-xs">$</span>
                              <input 
                                type="number" 
                                value={montoEntregadoEfectivo}
                                onChange={e => setMontoEntregadoEfectivo(e.target.value)}
                                placeholder="Efectivo entregado por cliente"
                                className="w-full pl-6 pr-3 py-1.5 border border-stone-200 dark:border-stone-800 rounded-lg text-xs text-stone-900 dark:text-stone-100 font-mono font-bold bg-stone-50 dark:bg-stone-950 focus:outline-none"
                              />
                            </div>
                            {calculatedChange > 0 && (
                              <div className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-mono font-black text-xs shrink-0 flex items-center gap-1 border border-emerald-200 dark:border-emerald-800">
                                <span>Vuelto:</span>
                                <span>${calculatedChange.toLocaleString('es-AR')}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* EMISSION ACTIONS BAR */}
              <div className="md:col-span-5 space-y-4">
                
                <div className="space-y-2">
                  {splitPayerCount > 1 ? (
                    <button
                      onClick={async () => {
                        if (isCheckoutProcessing) return;
                        toast.success(`Se ha procesado y validado el cobro de la parte #${activePayerIndex + 1} por $${(orderBreakdowns.finalTotal / splitPayerCount).toLocaleString('es-AR')}`);
                        if (activePayerIndex + 1 >= splitPayerCount) {
                          await handleConfirmCheckout();
                        } else {
                          setActivePayerIndex(prev => prev + 1);
                        }
                      }}
                      disabled={isCheckoutProcessing}
                      className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 hover:scale-[1.01] active:scale-95 text-white text-xs uppercase tracking-wider font-extrabold rounded-xl transition-all shadow-md cursor-pointer flex items-center justify-center gap-2 border-none disabled:opacity-60 disabled:cursor-wait"
                    >
                      {isCheckoutProcessing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                      {isCheckoutProcessing ? 'Procesando cobro...' : `Cobrar parte #${activePayerIndex + 1} de ${splitPayerCount} ($${(orderBreakdowns.finalTotal / splitPayerCount).toLocaleString('es-AR', { maximumFractionDigits: 1 })})`}
                    </button>
                  ) : (
                    <button
                      onClick={handleConfirmCheckout}
                      disabled={isCheckoutProcessing}
                      className="btn-premium-primary w-full py-3 text-xs uppercase tracking-wider font-extrabold rounded-xl flex items-center justify-center gap-2 glow-gold cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                    >
                      {isCheckoutProcessing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5 text-[#E8B800]" />}
                      {isCheckoutProcessing ? 'Procesando cobro...' : `Cobrar e Imprimir Ticket Normal ($${orderBreakdowns.finalTotal.toLocaleString('es-AR')} ${restaurante.moneda})`}
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={triggerPDFDownloadOnly}
                      className="btn-premium-secondary py-2 text-[10px] uppercase font-extrabold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#C8956A]" />
                      Descargar Ticket PDF
                    </button>
                    
                    <button
                      onClick={triggerManualPrint}
                      className="btn-premium-secondary py-2 text-[10px] uppercase font-extrabold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-[#C8956A]" />
                      Imprimir Ticket / Enviar
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const mesaLabel = formatTableDisplayTitle(selectedPedido.numero_mesa);
                      const idToFree = selectedPedido.id_pedido;
                      setSelectedPedidoId(null);
                      setSplitPayerCount(1);
                      setActivePayerIndex(0);
                      onFacturarMesa(idToFree, true);
                      toast.success(`${mesaLabel} cerrada y liberada correctamente.`);
                    }}
                    className="w-full py-2 px-3 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 rounded-xl text-[10px] uppercase font-black transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cerrar / Liberar Mesa Directamente
                  </button>

                  <button
                    onClick={() => {
                      setSelectedPedidoId(null);
                      setSplitPayerCount(1);
                      setActivePayerIndex(0);
                    }}
                    className="w-full text-center py-2 text-stone-500 hover:text-stone-850 dark:hover:text-stone-200 text-[10px] uppercase font-extrabold cursor-pointer border-none bg-transparent"
                  >
                    ← Volver a Comandas
                  </button>
                </div>

                {/* EPSON TICKET PREVIEW SIMULATOR */}
                <div className="bg-stone-100/40 dark:bg-stone-900/30 border border-stone-200/30 dark:border-stone-800/40 p-4 rounded-xl flex flex-col items-center justify-start">
                  <span className="text-[10px] font-black text-stone-400 dark:text-stone-300 uppercase tracking-widest mb-3 flex items-center gap-1">
                    <Printer className="w-3.5 h-3.5 text-[#E8B800]" /> Simulación de Salida Térmica ({printerConfig.paperWidth || '58mm'})
                  </span>

                  {/* Simulated thermal roll in 3D container */}
                  <div style={{ perspective: 1200 }} className="w-full max-w-[300px] mx-auto overflow-hidden">
                    <motion.div
                      key={selectedPedido.id_pedido}
                      initial={{ rotateX: -30, y: -100, opacity: 0, scaleY: 0.1 }}
                      animate={{ rotateX: 0, y: 0, opacity: 1, scaleY: 1 }}
                      transition={{ type: 'spring', damping: 18, stiffness: 70 }}
                      style={{ transformOrigin: 'top center', transformStyle: 'preserve-3d' }}
                      className="w-full bg-white text-stone-800 p-4 shadow-md font-mono text-[9px] leading-relaxed border border-stone-200 relative"
                    >
                    
                    {/* Zig-zag top edge design */}
                    <div className="absolute top-0 inset-x-0 h-1 bg-stone-300 flex overflow-hidden">
                      {Array.from({ length: 40 }).map((_, i) => (
                        <div key={i} className="w-1.5 h-1.5 shrink-0 bg-stone-200 rotate-45 transform -translate-y-0.5 border border-stone-200" />
                      ))}
                    </div>

                    <div className="text-center pt-2.5 pb-1 border-b border-dotted border-stone-300 space-y-0.5">
                      <span className="font-bold text-[10px] block uppercase tracking-tight">{restaurante.nombreComercial}</span>
                      <span className="block text-[8px] text-stone-500">Raz. Soc: {restaurante.razonSocial}</span>
                      <span className="block text-[8px] text-stone-500">CUIT: {restaurante.cuit}</span>
                      <span className="block text-[8px] text-stone-500">{restaurante.direccion}</span>
                      <span className="block text-[8px] text-stone-500">{restaurante.telefono}</span>
                    </div>

                    <div className="py-2 border-b border-dotted border-stone-300 space-y-0.5 text-[8.5px]">
                      <p className="font-bold text-center">TICKET DE CONSUMO - NO VALIDO COMO FACTURA</p>
                      <p>CLIENTE: {(selectedCliente?.nombre || 'CONSUMIDOR FINAL').toUpperCase()}</p>
                      <p>FECHA: {new Date().toLocaleDateString('es-AR')} {new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}hs</p>
                      <p>MESA: {formatTicketTableName(selectedPedido.numero_mesa)} • MOZO: {selectedPedido.mozo}</p>
                      <p>CAJERO: {(cajaSession?.usuario_cajero || cashierNameInput || 'CAJA').toUpperCase()}</p>
                    </div>

                    {/* List of items */}
                    <div className="py-2 border-b border-dotted border-stone-300 space-y-1">
                      <div className="flex justify-between font-bold">
                        <span>DESCRIPCIÓN / CANT.</span>
                        <span>TOTAL ($)</span>
                      </div>

                      {(splitByProducts && selectedProductsForSplit.length > 0
                        ? selectedPedido.items.filter(it => selectedProductsForSplit.includes(it.id_producto))
                        : selectedPedido.items
                      ).map((it, idx) => {
                        const unit = resolvePedidoItemUnitPrice(it, productosMenu);
                        return (
                          <div key={idx} className="flex justify-between font-sans">
                            <span>{it.cantidad}x {it.nombre}</span>
                            <span className="font-mono">${(it.cantidad * unit).toLocaleString('es-AR')}</span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Pricing summaries */}
                    <div className="py-2 border-b border-dotted border-stone-300 space-y-1 font-sans">
                      <div className="flex justify-between">
                        <span>Subtotal Neto:</span>
                        <span className="font-mono">${orderBreakdowns.subtotal.toLocaleString('es-AR')}</span>
                      </div>

                      {(orderBreakdowns.promoDeduction > 0 || orderBreakdowns.manualDeduction > 0) && (
                        <div className="flex justify-between text-emerald-700 font-bold">
                          <span>Descuentos:</span>
                          <span className="font-mono">-${(orderBreakdowns.promoDeduction + orderBreakdowns.manualDeduction).toLocaleString('es-AR')}</span>
                        </div>
                      )}

                      {puntosRedimidos > 0 && (
                        <div className="flex justify-between text-indigo-750 font-bold">
                          <span>Puntos Canjeados:</span>
                          <span className="font-mono">-${puntosRedimidos.toLocaleString('es-AR')}</span>
                        </div>
                      )}

                      {orderBreakdowns.propinaValue > 0 && (
                        <div className="flex justify-between text-stone-500">
                          <span>Propina ({propinaPorcentaje}%):</span>
                          <span className="font-mono">${orderBreakdowns.propinaValue.toLocaleString('es-AR')}</span>
                        </div>
                      )}

                      <div className="flex justify-between font-bold text-stone-900 border-t border-dashed mt-1 pt-1">
                        <span>TOTAL CUENTA:</span>
                        <span className="font-mono font-black">${orderBreakdowns.finalTotal.toLocaleString('es-AR')}</span>
                      </div>

                      {/* Payment method breakdown in thermal ticket preview */}
                      <div className="py-1 border-t border-dotted border-stone-300 space-y-0.5 text-[8px]">
                        <div className="flex justify-between font-bold">
                          <span>FORMA DE PAGO:</span>
                          <span className="uppercase">
                            {metodoPago === 'efectivo' ? 'EFECTIVO' :
                             metodoPago === 'debito' ? 'TARJETA DÉBITO' :
                             metodoPago === 'tarjeta' ? 'TARJETA CRÉDITO' :
                             metodoPago === 'transferencia' ? 'TRANSFERENCIA' :
                             metodoPago === 'mp_qr' ? 'MERCADOPAGO QR' : 'PAGO MIXTO'}
                          </span>
                        </div>
                        {metodoPago === 'mixto' && mixedPayments.length > 0 && (
                          <div className="pl-1 space-y-0.5 text-[7.5px] text-stone-600">
                            {mixedPayments.map((p, idx) => (
                              <div key={idx} className="flex justify-between">
                                <span>• {
                                  p.metodo === 'efectivo' ? 'EFECTIVO' :
                                  p.metodo === 'debito' ? 'T. DÉBITO' :
                                  p.metodo === 'tarjeta' || p.metodo === 'credito' ? 'T. CRÉDITO' :
                                  p.metodo === 'transferencia' ? 'TRANSFERENCIA' :
                                  p.metodo === 'mp_qr' ? 'MERCADOPAGO QR' : p.metodo.toUpperCase()
                                }:</span>
                                <span className="font-mono font-bold">${p.monto.toLocaleString('es-AR')}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {calculatedChange > 0 && (
                          <div className="flex justify-between text-emerald-700 font-bold">
                            <span>VUELTO:</span>
                            <span className="font-mono">${calculatedChange.toLocaleString('es-AR')}</span>
                          </div>
                        )}
                      </div>

                      <div className="text-[7.5px] italic text-stone-400 mt-1 text-center">
                        Ticket interno expresado en pesos argentinos.
                      </div>
                    </div>

                    <div className="text-center pt-2 space-y-1 border-t border-stone-200">
                      <p className="text-[7px] font-bold text-stone-500 font-sans uppercase leading-tight">
                        Sin CAE - Sin QR fiscal
                      </p>
                      <p className="text-[6.5px] text-stone-400 font-sans leading-tight">
                        Para Factura C, continúe desde el módulo Facturación.
                      </p>
                    </div>

                    <p className="text-[8px] text-center text-stone-500 font-sans mt-2 pt-1 border-t border-dotted border-stone-300">
                      {restaurante.mensajePie}
                    </p>

                    </motion.div>
                  </div>

                  <div className="mt-3 text-[10px] text-stone-500 dark:text-stone-400 max-w-xs text-center font-bold">
                    ✓ El Patrón POS emitirá este ticket y enviará el string compilado en bytes ESC/POS.
                  </div>
                </div>

              </div>

            </div>
          ) : (
            <div className="glass-panel rounded-2xl p-10 shadow-xs text-center flex flex-col justify-center items-center min-h-[450px]">
              <div className="p-4 bg-[#F5F1E9] dark:bg-stone-900/60 rounded-2xl text-[#624A3E] dark:text-stone-200 mb-4 border dark:border-stone-800">
                <Receipt className="w-10 h-10" />
              </div>
              <h3 className="font-black text-[#624A3E] dark:text-stone-100 text-lg uppercase tracking-tight">
                Terminal de Cobro El Patrón Pro
              </h3>
              <p className="text-stone-500 dark:text-stone-300 text-xs mt-2 max-w-md leading-relaxed font-semibold">
                Seleccione una mesa ocupada desde la lista lateral para cobrar, dividir pagos y emitir un ticket interno en PDF o rollo térmico. Las facturas electrónicas con CAE se emiten exclusivamente desde Facturación.
              </p>
              
              {!cajaSession && (
                <div className="mt-6 p-4 bg-amber-50 border border-amber-250 rounded-xl text-[11px] text-amber-800 max-w-sm flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-left">
                    <p className="font-bold uppercase tracking-wide">Caja Cerrada</p>
                    <p className="mt-0.5 text-stone-600 font-medium leading-relaxed">Inicie el turno con <strong>"Abrir Caja Diaria"</strong> antes de registrar cobros e imprimir tickets.</p>
                  </div>
                </div>
              )}
            </div>
          )}

        </div>

      </div>

      {/* SHIFT OPEN MODAL Dialog */}
      {showOpenModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#1e1b18] rounded-2xl border border-stone-200 dark:border-stone-800 max-w-md w-full p-6 animate-scaleIn space-y-4 shadow-lg font-sans">
            <h3 className="text-sm font-black text-stone-900 dark:text-stone-100 uppercase tracking-tight flex items-center gap-2">
              <Unlock className="w-5 h-5 text-emerald-600" />
              Apertura de Caja Diaria
            </h3>
            
            <p className="text-[11px] text-stone-600 dark:text-stone-400 leading-normal font-medium">
              Por favor, ingrese el saldo inicial físico depositado en el cajón portamonedas para el cambio comercial, y su nombre de operador de caja.
            </p>

            <form onSubmit={handleOpenShift} className="space-y-3">
              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-[10px] font-black text-stone-700 dark:text-stone-300 uppercase block">Monto Inicial ($ ARS)</label>
                  <button
                    type="button"
                    onClick={() => {
                      setBillCounts({ 20000: 0, 10000: 0, 2000: 0, 1000: 0, 500: 0, 200: 0, 100: 0, 50: 0 });
                      setShowBillCounter(showBillCounter === 'open' ? null : 'open');
                    }}
                    className="text-[9px] font-black uppercase text-[#624A3E] dark:text-[#C8956A] hover:underline cursor-pointer flex items-center gap-1"
                  >
                    🪙 Calculadora de Billetes
                  </button>
                </div>
                <input 
                  type="number"
                  required
                  value={openingCashInput}
                  onChange={e => setOpeningCashInput(e.target.value)}
                  className="w-full text-xs p-2.5 rounded-xl border border-stone-200 dark:border-stone-800 font-mono font-extrabold focus:ring-1 focus:ring-[#624A3E] focus:outline-none bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  placeholder="Ej. 25000"
                />
              </div>

              {showBillCounter === 'open' && (
                <div className="bg-stone-50 dark:bg-stone-950 p-3.5 rounded-xl border border-stone-200 dark:border-stone-850 space-y-3 animate-fadeIn text-left">
                  <span className="text-[9px] font-black text-[#624A3E] dark:text-amber-500 uppercase block">Conteo Físico por Denominación</span>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    {[20000, 10000, 2000, 1000, 500, 200, 100, 50].map(denom => (
                      <div key={denom} className="flex items-center justify-between bg-white dark:bg-stone-900 p-1.5 rounded border border-stone-150 dark:border-stone-800">
                        <span className="font-mono font-bold text-stone-600 dark:text-stone-300">${denom.toLocaleString('es-AR')}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setBillCounts(prev => ({ ...prev, [denom]: Math.max(0, (prev[denom] || 0) - 1) }))}
                            className="w-5 h-5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 font-bold text-xs flex items-center justify-center rounded cursor-pointer border-none"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={billCounts[denom] || ''}
                            onChange={e => setBillCounts(prev => ({ ...prev, [denom]: Math.max(0, parseInt(e.target.value) || 0) }))}
                            className="w-8 text-center text-xs font-mono font-bold border-none bg-transparent focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setBillCounts(prev => ({ ...prev, [denom]: (prev[denom] || 0) + 1 }))}
                            className="w-5 h-5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 font-bold text-xs flex items-center justify-center rounded cursor-pointer border-none"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-stone-150 dark:border-stone-800">
                    <span className="text-[10px] font-black uppercase text-stone-500">Total Arqueado:</span>
                    <span className="font-mono text-sm font-black text-emerald-700 dark:text-emerald-400">${billTotal.toLocaleString('es-AR')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOpeningCashInput(String(billTotal));
                      setShowBillCounter(null);
                    }}
                    className="w-full py-1.5 bg-[#624A3E] hover:bg-[#503C32] text-white text-[10px] font-black uppercase rounded-lg cursor-pointer transition-colors"
                  >
                    Aplicar Total de Arqueo
                  </button>
                </div>
              )}

              <div>
                <label className="text-[10px] font-black text-stone-700 dark:text-stone-300 uppercase block mb-1">Operador Responsable (Cajero)</label>
                <input 
                  type="text"
                  required
                  value={cashierNameInput}
                  readOnly
                  className="w-full text-xs p-2.5 rounded-xl border border-stone-200 dark:border-stone-800 focus:ring-1 focus:ring-[#624A3E] focus:outline-none bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  title="El responsable se obtiene de la sesión autenticada"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOpenModal(false)}
                  className="w-1/2 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-black uppercase rounded-xl border-none cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black uppercase rounded-xl shadow cursor-pointer border-none"
                >
                  Confirmar Apertura
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SHIFT CLOSE MODAL Dialog */}
      {showCloseModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#1e1b18] rounded-2xl border border-stone-200 dark:border-stone-800 max-w-md w-full p-6 animate-scaleIn space-y-4 shadow-lg font-sans">
            <h3 className="text-sm font-black text-stone-900 dark:text-stone-100 uppercase tracking-tight flex items-center gap-2">
              <Lock className="w-5 h-5 text-stone-900 dark:text-stone-100" />
              Cierre de turno & Conciliación (Arqueo)
            </h3>
            
            <p className="text-[11px] text-stone-600 dark:text-stone-400 leading-normal font-medium">
              Al procesar este cierre se sumarán las ventas totales de este turno. Por favor cuente físicamente el dinero de caja e ingréselo a continuación. El sistema computará el descuadre o diferencia automáticamente.
            </p>

            {cajaSession && (() => {
              const efVentas = Number(cajaSession.efectivo ?? cajaSession.registros_totales?.efectivo ?? 0);
              const propVentas = Number(cajaSession.propina ?? cajaSession.registros_totales?.propina ?? 0);
              const transVentas = Number(cajaSession.transferencia ?? cajaSession.registros_totales?.transferencia ?? 0);
              const efCajonEsperado = cajaSession.monto_apertura + efVentas + sumIngresosManuales - sumEgresosManuales;
              return (
                <div className="space-y-2.5">
                  {/* Destacado de Efectivo, Propina y Transferencia */}
                  <div className="grid grid-cols-3 gap-2 text-center font-mono">
                    <div className="bg-amber-500/10 dark:bg-amber-500/20 border border-amber-500/30 p-2.5 rounded-xl">
                      <span className="text-[9px] font-sans font-black uppercase text-amber-800 dark:text-amber-300 block">💵 Efectivo</span>
                      <span className="text-xs font-black text-amber-900 dark:text-amber-200">${efVentas.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="bg-emerald-500/10 dark:bg-emerald-500/20 border border-emerald-500/30 p-2.5 rounded-xl">
                      <span className="text-[9px] font-sans font-black uppercase text-emerald-800 dark:text-emerald-300 block">💸 Propina</span>
                      <span className="text-xs font-black text-emerald-900 dark:text-emerald-200">${propVentas.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="bg-purple-500/10 dark:bg-purple-500/20 border border-purple-500/30 p-2.5 rounded-xl">
                      <span className="text-[9px] font-sans font-black uppercase text-purple-800 dark:text-purple-300 block">🏦 Transf.</span>
                      <span className="text-xs font-black text-purple-900 dark:text-purple-200">${transVentas.toLocaleString('es-AR')}</span>
                    </div>
                  </div>

                  <div className="bg-stone-50 dark:bg-stone-950 p-3 rounded-xl border border-stone-150 dark:border-stone-850 text-[10px] font-mono space-y-1.5 text-stone-600 dark:text-stone-400">
                    <div className="flex justify-between">
                      <span>Monto inicial (fondo de cambio):</span>
                      <span>${cajaSession.monto_apertura.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Ventas en efectivo (cajón):</span>
                      <span className="text-emerald-700 font-bold">${efVentas.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Propinas acumuladas turno:</span>
                      <span className="text-amber-700 font-bold">${propVentas.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Transferencias bancarias:</span>
                      <span className="text-purple-700 font-bold">${transVentas.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Caja Chica (Ingresos):</span>
                      <span className="text-emerald-700">+${sumIngresosManuales.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Caja Chica (Gastos/Egresos):</span>
                      <span className="text-rose-750">-${sumEgresosManuales.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between font-bold text-amber-900 dark:text-amber-300 pt-1 border-t border-stone-200 dark:border-stone-800 border-dotted text-xs font-sans">
                      <span>Efectivo Físico Esperado en Cajón:</span>
                      <span>${efCajonEsperado.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="flex justify-between text-stone-500 dark:text-stone-400 text-[9px] pt-0.5 border-t border-stone-200/50 dark:border-stone-800/50">
                      <span>Total Recaudado en Turno (Tickets de Salón):</span>
                      <span>${cajaEsperadaTotal.toLocaleString('es-AR')}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <form onSubmit={handleCloseShift} className="space-y-3">
              <div>
                <div className="flex justify-between items-center mb-1 gap-2 flex-wrap">
                  <label className="text-[10px] font-black text-stone-700 dark:text-stone-300 uppercase block">Monto Real Físico de Arqueo ($ ARS)</label>
                  <div className="flex items-center gap-2">
                    {cajaSession && (
                      <button
                        type="button"
                        onClick={() => {
                          const efVentas = Number(cajaSession.efectivo ?? cajaSession.registros_totales?.efectivo ?? 0);
                          const esperado = Math.max(0, (Number(cajaSession.monto_apertura) || 0) + efVentas + sumIngresosManuales - sumEgresosManuales);
                          setClosingPhysicalCashInput(String(esperado));
                        }}
                        className="text-[9px] font-black uppercase text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        ✓ Usar Esperado
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setBillCounts({ 20000: 0, 10000: 0, 2000: 0, 1000: 0, 500: 0, 200: 0, 100: 0, 50: 0 });
                        setShowBillCounter(showBillCounter === 'close' ? null : 'close');
                      }}
                      className="text-[9px] font-black uppercase text-[#624A3E] dark:text-[#C8956A] hover:underline cursor-pointer flex items-center gap-1"
                    >
                      🪙 Calculadora de Billetes
                    </button>
                  </div>
                </div>
                <input 
                  type="number"
                  min="0"
                  step="any"
                  value={closingPhysicalCashInput}
                  onChange={e => setClosingPhysicalCashInput(e.target.value)}
                  className="w-full text-xs p-2.5 rounded-xl border border-stone-200 dark:border-stone-800 font-mono font-extrabold focus:ring-1 focus:ring-[#624A3E] focus:outline-none bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  placeholder="Ej. 120000 (o deje en blanco para usar esperado)"
                />
              </div>

              {showBillCounter === 'close' && (
                <div className="bg-stone-50 dark:bg-stone-950 p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 space-y-3 animate-fadeIn text-left">
                  <span className="text-[9px] font-black text-[#624A3E] dark:text-amber-500 uppercase block">Conteo Físico por Denominación</span>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    {[20000, 10000, 2000, 1000, 500, 200, 100, 50].map(denom => (
                      <div key={denom} className="flex items-center justify-between bg-white dark:bg-stone-900 p-1.5 rounded border border-stone-150 dark:border-stone-800">
                        <span className="font-mono font-bold text-stone-600 dark:text-stone-300">${denom.toLocaleString('es-AR')}</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setBillCounts(prev => ({ ...prev, [denom]: Math.max(0, (prev[denom] || 0) - 1) }))}
                            className="w-5 h-5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 font-bold text-xs flex items-center justify-center rounded cursor-pointer border-none"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            value={billCounts[denom] || ''}
                            onChange={e => setBillCounts(prev => ({ ...prev, [denom]: Math.max(0, parseInt(e.target.value) || 0) }))}
                            className="w-8 text-center text-xs font-mono font-bold border-none bg-transparent focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setBillCounts(prev => ({ ...prev, [denom]: (prev[denom] || 0) + 1 }))}
                            className="w-5 h-5 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 font-bold text-xs flex items-center justify-center rounded cursor-pointer border-none"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between items-center pt-2 border-t border-stone-150 dark:border-stone-800">
                    <span className="text-[10px] font-black uppercase text-stone-500">Total Arqueado:</span>
                    <span className="font-mono text-sm font-black text-emerald-700 dark:text-emerald-400">${billTotal.toLocaleString('es-AR')}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setClosingPhysicalCashInput(String(billTotal));
                      setShowBillCounter(null);
                    }}
                    className="w-full py-1.5 bg-[#624A3E] hover:bg-[#503C32] text-white text-[10px] font-black uppercase rounded-lg cursor-pointer transition-colors"
                  >
                    Aplicar Total de Arqueo
                  </button>
                </div>
              )}

              <div>
                <label className="text-[10px] font-black text-stone-700 dark:text-stone-300 uppercase block mb-1">Observaciones Finales</label>
                <textarea 
                  value={closingObservationsInput}
                  onChange={e => setClosingObservationsInput(e.target.value)}
                  className="w-full h-16 text-xs p-2.5 rounded-xl border border-stone-200 dark:border-stone-800 focus:ring-1 focus:ring-[#624A3E] focus:outline-none bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  placeholder="Ex. Todo perfectamente conciliado"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCloseModal(false)}
                  className="w-1/2 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-black uppercase rounded-xl border-none cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-stone-200 text-white dark:text-stone-900 text-xs font-black uppercase rounded-xl shadow cursor-pointer border border-[#ddd7ce] dark:border-stone-800"
                >
                  Confirmar Arqueo & Cerrar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PETTY CASH MOVEMENT MODAL */}
      {showMovimientoModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#1e1b18] rounded-2xl border border-stone-200 dark:border-stone-800 max-w-md w-full p-6 animate-scaleIn space-y-4 shadow-lg font-sans">
            <h3 className="text-sm font-black text-stone-900 dark:text-stone-100 uppercase tracking-tight flex items-center gap-2">
              <Coins className="w-5 h-5 text-[#624A3E] dark:text-[#C8956A]" />
              Movimiento de Caja Chica
            </h3>
            <p className="text-[11px] text-stone-600 dark:text-stone-400 leading-normal font-medium">
              Registre una entrada o salida de dinero en efectivo de la caja chica para gastos operativos o ingresos extraordinarios.
            </p>

            <form onSubmit={handleRegistrarMovimientoCajaChica} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-black text-stone-700 dark:text-stone-300 uppercase block mb-1">Tipo</label>
                  <select
                    value={movimientoTipo}
                    onChange={e => setMovimientoTipo(e.target.value as 'ingreso' | 'egreso')}
                    className="w-full text-xs p-2.5 rounded-xl border border-stone-200 dark:border-stone-800 focus:ring-1 focus:ring-[#624A3E] focus:outline-none bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-bold"
                  >
                    <option value="egreso">Egreso (Salida / Gasto)</option>
                    <option value="ingreso">Ingreso (Entrada / Cambio)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-black text-stone-700 dark:text-stone-300 uppercase block mb-1">Monto ($ ARS)</label>
                  <input
                    type="number"
                    required
                    value={movimientoMonto}
                    onChange={e => setMovimientoMonto(e.target.value)}
                    className="w-full text-xs p-2.5 rounded-xl border border-stone-200 dark:border-stone-800 font-mono font-extrabold focus:ring-1 focus:ring-[#624A3E] focus:outline-none bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                    placeholder="Ej. 1500"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-black text-stone-700 dark:text-stone-300 uppercase block mb-1">Concepto / Justificación</label>
                <input
                  type="text"
                  required
                  value={movimientoConcepto}
                  onChange={e => setMovimientoConcepto(e.target.value)}
                  className="w-full text-xs p-2.5 rounded-xl border border-stone-200 dark:border-stone-800 focus:ring-1 focus:ring-[#624A3E] focus:outline-none bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                  placeholder="Ej. Compra de perejil / Carga de cambio"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowMovimientoModal(false)}
                  className="w-1/2 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-black uppercase rounded-xl border-none cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-2.5 bg-[#624A3E] hover:bg-[#523e34] text-white text-xs font-black uppercase rounded-xl shadow cursor-pointer border-none"
                >
                  Registrar Movimiento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* HISTORICAL SHIFTS LIST */}
      <div className="glass-panel p-5 rounded-2xl shadow-xs space-y-4 font-sans">
        <h4 className="text-xs font-black text-stone-800 dark:text-stone-100 uppercase tracking-tight flex items-center gap-1.5 pb-2 border-b border-stone-100 dark:border-stone-800/80">
          <Calendar className="w-4 h-4 text-[#624A3E] dark:text-stone-300" /> Registro de Auditoría de Cierres de Caja Homologados ({sessionInsumos.length})
        </h4>

        {sessionInsumos.length > 0 ? (
          <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
            {sessionInsumos.map((cs, idx) => {
              const hasDiff = cs.diferencia !== null;
              const hasDiffErr = hasDiff && (cs.diferencia || 0) !== 0;

              return (
                <div key={idx} className="p-3 bg-stone-50 dark:bg-stone-950 border border-stone-200/60 dark:border-stone-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <p className="font-extrabold text-[#624A3E] dark:text-amber-500 flex items-center gap-1">
                      Cierre de Caja {cs?.usuario_cajero || 'Cajero'}
                      {cs.sync_status === 'pending' && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[8px] font-black uppercase text-amber-700">
                          Pendiente de sincronizar
                        </span>
                      )}
                    </p>
                    <p className="text-[10px] text-stone-500 font-medium">
                      Apertura: {formatArgentinaDateTime(cs.fecha_apertura)} • Cierre: {cs.fecha_cierre ? formatArgentinaDateTime(cs.fecha_cierre) : 'En curso'}
                    </p>
                    <div className="flex flex-wrap gap-1.5 text-[9px] font-mono font-bold pt-0.5">
                      <span className="text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-900/40">
                        Efectivo: ${(cs.efectivo ?? cs.registros_totales?.efectivo ?? 0).toLocaleString('es-AR')}
                      </span>
                      <span className="text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-900/40">
                        Propina: ${(cs.propina ?? cs.registros_totales?.propina ?? 0).toLocaleString('es-AR')}
                      </span>
                      <span className="text-purple-800 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/30 px-1.5 py-0.5 rounded border border-purple-200 dark:border-purple-900/40">
                        Transf: ${(cs.transferencia ?? cs.registros_totales?.transferencia ?? 0).toLocaleString('es-AR')}
                      </span>
                    </div>
                    <p className="text-[10px] font-medium text-stone-600 dark:text-stone-400 italic">
                      Observaciones: "{cs.observaciones}"
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:text-right shrink-0">
                    <div className="bg-white dark:bg-stone-900 p-2 rounded border border-stone-150 dark:border-stone-800 min-w-[100px] text-center">
                      <span className="text-[8px] text-stone-400 block font-black uppercase">Ventas Turno</span>
                      <span className="font-mono font-bold text-stone-900 dark:text-stone-100">${cs.monto_ventas.toLocaleString('es-AR')}</span>
                    </div>

                    <div className="bg-white dark:bg-stone-900 p-2 rounded border border-stone-150 dark:border-stone-800 min-w-[100px] text-center">
                      <span className="text-[8px] text-stone-400 block font-black uppercase">Monto Real</span>
                      <span className="font-mono font-bold text-stone-900 dark:text-stone-100">${(cs.monto_real || 0).toLocaleString('es-AR')}</span>
                    </div>

                    {hasDiff && (
                      <div className={`p-2 rounded border min-w-[90px] text-center ${
                        hasDiffErr ? 'bg-rose-50 text-rose-700 border-rose-100 dark:bg-rose-950/20 dark:text-rose-400 dark:border-rose-900/30' : 'bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/30'
                      }`}>
                        <span className="text-[8px] block font-black uppercase">Diferencia</span>
                        <span className="font-mono font-bold">
                          {cs.diferencia && cs.diferencia > 0 ? '+' : ''}{cs.diferencia?.toLocaleString('es-AR')}
                        </span>
                      </div>
                    )}

                    <button
                      onClick={() => setSelectedShiftForDetail(cs)}
                      className="px-3 py-2 bg-[#624A3E] hover:bg-[#523e34] dark:bg-[#C8956A] dark:hover:bg-[#b8855a] text-white dark:text-[#8C6239] text-[10px] font-black uppercase rounded-xl transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 border-none"
                    >
                      Detalle
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[10px] text-stone-400 italic text-center py-4">No se registran históricos de cierres almacenados.</p>
        )}
      </div>

      {selectedShiftForDetail && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="glass-panel rounded-[20px] p-6 w-full max-w-2xl shadow-2xl border border-stone-200/40 dark:border-stone-800/40 text-stone-850 dark:text-stone-100 bg-white dark:bg-stone-900 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-start border-b border-stone-200/50 dark:border-stone-800/60 pb-3 mb-4">
              <div>
                <h3 className="font-serif font-black text-lg text-[#624A3E] dark:text-[#C8956A]">Detalle de Turno y Cierre</h3>
                <p className="text-[10px] text-stone-500 font-bold uppercase mt-0.5">ID Sesión: {selectedShiftForDetail.id_cierre}</p>
              </div>
              <button 
                onClick={() => setSelectedShiftForDetail(null)}
                className="p-1.5 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-full text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 transition-colors border-none bg-transparent cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5 bg-stone-50 dark:bg-stone-950 p-3.5 rounded-xl border border-stone-100 dark:border-stone-800">
                <span className="text-[9px] font-black text-stone-400 uppercase block">Información General</span>
                <p className="font-bold">Cajero: <span className="font-normal text-stone-700 dark:text-stone-300">{selectedShiftForDetail?.usuario_cajero || 'Cajero'}</span></p>
                <p className="font-bold">Apertura: <span className="font-mono font-normal text-stone-700 dark:text-stone-300">{new Date(selectedShiftForDetail.fecha_apertura).toLocaleString('es-AR')}</span></p>
                <p className="font-bold">Cierre: <span className="font-mono font-normal text-stone-700 dark:text-stone-300">{selectedShiftForDetail.fecha_cierre ? new Date(selectedShiftForDetail.fecha_cierre).toLocaleString('es-AR') : 'SESIÓN ABIERTA'}</span></p>
              </div>

              <div className="space-y-1.5 bg-stone-50 dark:bg-stone-950 p-3.5 rounded-xl border border-stone-100 dark:border-stone-800">
                <span className="text-[9px] font-black text-stone-400 uppercase block">Arqueo Financiero</span>
                <p className="font-bold">Caja Inicial: <span className="font-mono font-normal text-stone-700 dark:text-stone-300">${selectedShiftForDetail.monto_apertura.toLocaleString('es-AR')}</span></p>
                <p className="font-bold">Ventas Registradas: <span className="font-mono font-normal text-stone-700 dark:text-stone-300">${selectedShiftForDetail.monto_ventas.toLocaleString('es-AR')}</span></p>
                {selectedShiftForDetail.monto_real !== null && (
                  <>
                    <p className="font-bold">Efectivo Físico Arqueado: <span className="font-mono font-normal text-stone-700 dark:text-stone-300">${selectedShiftForDetail.monto_real.toLocaleString('es-AR')}</span></p>
                    <p className="font-bold">Diferencia detectada: <span className={`font-mono font-extrabold ${selectedShiftForDetail.diferencia && selectedShiftForDetail.diferencia < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>${selectedShiftForDetail.diferencia?.toLocaleString('es-AR')}</span></p>
                  </>
                )}
              </div>
            </div>

            {selectedShiftForDetail.registros_totales && (() => {
              const reg = selectedShiftForDetail.registros_totales;
              const ef = Number(selectedShiftForDetail.efectivo ?? reg.efectivo ?? 0);
              const prop = Number(selectedShiftForDetail.propina ?? reg.propina ?? 0);
              const trans = Number(selectedShiftForDetail.transferencia ?? reg.transferencia ?? 0);
              return (
                <div className="mt-4 bg-stone-50 dark:bg-stone-950 p-3.5 rounded-xl text-xs space-y-2 border border-stone-100 dark:border-stone-800">
                  <span className="text-[9px] font-black text-stone-400 uppercase block">Desglose de Medios de Pago & Propinas</span>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 font-mono">
                    <div className="bg-white dark:bg-stone-900 p-2 rounded text-center border border-stone-200/50 dark:border-stone-800">
                      <span className="text-[8px] text-amber-700 dark:text-amber-400 block uppercase font-sans font-bold">Efectivo</span>
                      <span>${ef.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="bg-white dark:bg-stone-900 p-2 rounded text-center border border-stone-200/50 dark:border-stone-800">
                      <span className="text-[8px] text-emerald-700 dark:text-emerald-400 block uppercase font-sans font-bold">Propina</span>
                      <span>${prop.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="bg-white dark:bg-stone-900 p-2 rounded text-center border border-stone-200/50 dark:border-stone-800">
                      <span className="text-[8px] text-purple-700 dark:text-purple-400 block uppercase font-sans font-bold">Transf.</span>
                      <span>${trans.toLocaleString('es-AR')}</span>
                    </div>
                    <div className="bg-white dark:bg-stone-900 p-2 rounded text-center border border-stone-200/50 dark:border-stone-800">
                      <span className="text-[8px] text-stone-400 block uppercase font-sans font-bold">Débito</span>
                      <span>${(reg.debito || 0).toLocaleString('es-AR')}</span>
                    </div>
                    <div className="bg-white dark:bg-stone-900 p-2 rounded text-center border border-stone-200/50 dark:border-stone-800">
                      <span className="text-[8px] text-stone-400 block uppercase font-sans font-bold">Crédito</span>
                      <span>${(reg.credito || 0).toLocaleString('es-AR')}</span>
                    </div>
                    <div className="bg-white dark:bg-stone-900 p-2 rounded text-center border border-stone-200/50 dark:border-stone-800">
                      <span className="text-[8px] text-stone-400 block uppercase font-sans font-bold">QR / MP</span>
                      <span>${(reg.mercadopago || 0).toLocaleString('es-AR')}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Manual movements table */}
            <div className="mt-4 text-xs space-y-2">
              <span className="text-[9px] font-black text-stone-400 uppercase block">Movimientos de Caja Chica</span>
              {(selectedShiftForDetail.movimientos_manuales || []).length > 0 ? (
                <div className="border border-stone-200/60 dark:border-stone-800 rounded-xl overflow-x-auto shadow-2xs">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="bg-stone-50 dark:bg-stone-950 text-stone-500 font-bold border-b border-stone-200/60 dark:border-stone-800">
                        <th className="py-2 px-3 text-left">Hora</th>
                        <th className="py-2 px-3 text-left">Tipo</th>
                        <th className="py-2 px-3 text-left">Concepto</th>
                        <th className="py-2 px-3 text-right">Monto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(selectedShiftForDetail.movimientos_manuales || []).map((m: any, mIdx: number) => (
                        <tr key={mIdx} className="border-b border-stone-100 dark:border-stone-900 last:border-none hover:bg-stone-50/50 dark:hover:bg-stone-950/30">
                          <td className="py-2 px-3 font-mono text-stone-505 text-stone-500">{new Date(m.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs</td>
                          <td className="py-2 px-3 uppercase font-extrabold" style={{ color: m.tipo === 'ingreso' ? '#10B981' : '#EF4444' }}>{m.tipo}</td>
                          <td className="py-2 px-3 truncate max-w-[200px] text-stone-700 dark:text-stone-300" title={m.concepto}>{m.concepto}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-stone-900 dark:text-stone-100">${m.monto.toLocaleString('es-AR')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-[10px] text-stone-400 italic bg-stone-50 dark:bg-stone-950 p-3.5 rounded-xl text-center border border-dashed border-stone-200/60 dark:border-stone-850">No se registraron entradas ni salidas de caja chica.</p>
              )}
            </div>

            {selectedShiftForDetail.observaciones && (
              <div className="mt-4 text-xs space-y-1 bg-amber-500/5 border border-amber-500/25 p-3.5 rounded-xl">
                <span className="text-[9px] font-black text-amber-600 dark:text-amber-450 uppercase block font-sans">Observaciones del Cajero</span>
                <p className="italic text-stone-600 dark:text-stone-300">"{selectedShiftForDetail.observaciones}"</p>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-4 border-t border-stone-200/50 dark:border-stone-800 mt-5">
              <button
                onClick={() => pdfService.exportCierreCajaPDF(selectedShiftForDetail, restaurante)}
                className="px-4 py-2.5 bg-[#624A3E] hover:bg-[#523e34] dark:bg-[#C8956A] dark:hover:bg-[#b8855a] text-white dark:text-[#8C6239] text-xs font-black uppercase rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95 transition-all border-none"
              >
                <Download className="w-4 h-4" /> Exportar PDF
              </button>
              {(selectedShiftForDetail.movimientos_manuales || []).length > 0 && (
                <button
                  onClick={() => handleExportCSV(selectedShiftForDetail)}
                  className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-black uppercase rounded-xl flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all border-none"
                >
                  <FileText className="w-4 h-4" /> Exportar CSV
                </button>
              )}
              <button
                onClick={() => setSelectedShiftForDetail(null)}
                className="ml-auto px-4 py-2.5 bg-stone-200 hover:bg-stone-250 dark:bg-stone-850 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-200 text-xs font-black uppercase rounded-xl cursor-pointer border-none"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TICKET EMISSION SUCCESS MODAL */}
      {showSuccessModal && successDetails && (
        <div className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#1e1b18] rounded-2xl border border-stone-200 dark:border-stone-800 max-w-sm w-full p-6 animate-scaleIn text-center space-y-4 shadow-lg font-sans">
            <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-black text-stone-900 dark:text-stone-100 uppercase tracking-tight">
                ¡Cobro Exitoso!
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                La mesa fue liberada y el ticket interno quedó emitido.
              </p>
            </div>

            <div className="bg-stone-50 dark:bg-stone-950 p-3 rounded-xl border border-stone-150 dark:border-stone-850 font-mono text-xs text-stone-700 dark:text-stone-300 space-y-1">
              <div className="flex justify-between">
                <span>Ticket:</span>
                <span className="font-bold">{successDetails.nro}</span>
              </div>
              <div className="flex justify-between">
                <span>Total Cobrado:</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">${successDetails.total.toLocaleString('es-AR')}</span>
              </div>
              {successDetails.vuelto > 0 && (
                <div className="flex justify-between border-t border-stone-200 dark:border-stone-800 pt-1 mt-1 text-[#22C55E] font-bold">
                  <span>Vuelto:</span>
                  <span>${successDetails.vuelto.toLocaleString('es-AR')}</span>
                </div>
              )}
            </div>

            <button
              onClick={() => setShowSuccessModal(false)}
              className="w-full py-2.5 bg-[#624A3E] hover:bg-[#523e34] text-white text-xs font-black uppercase rounded-xl shadow cursor-pointer border-none"
            >
              Aceptar
            </button>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMACIÓN DE CIERRE DE MESA / COMANDA */}
      {showConfirmCerrarMesaModal && pendingCloseMesaData && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white dark:bg-[#1e1b18] rounded-2xl border border-stone-200 dark:border-stone-800 max-w-md w-full p-6 space-y-4 shadow-2xl font-sans">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/60 flex items-center justify-center shrink-0 text-amber-600 dark:text-amber-400">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-black text-stone-900 dark:text-stone-100 uppercase tracking-tight">
                  ¿Confirmar comanda cobrada y cerrar mesa?
                </h3>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  El ticket fue enviado a la tiquetera. Seleccione qué desea hacer con la mesa en el salón:
                </p>
              </div>
            </div>

            {/* Resumen de la comanda */}
            <div className="bg-stone-50 dark:bg-stone-900/60 p-3.5 rounded-xl border border-stone-200/80 dark:border-stone-800 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-stone-500 dark:text-stone-400 font-bold uppercase text-[10px]">Mesa:</span>
                <span className="font-extrabold text-stone-900 dark:text-stone-100">
                  {formatTableDisplayTitle(pendingCloseMesaData.numeroMesa)}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-stone-500 dark:text-stone-400 font-bold uppercase text-[10px]">Total a cobrar:</span>
                <span className="font-mono text-base font-black text-emerald-600 dark:text-emerald-400">
                  ${pendingCloseMesaData.finalTotal.toLocaleString('es-AR')}
                </span>
              </div>
              <div className="flex justify-between items-center text-[11px]">
                <span className="text-stone-500 dark:text-stone-400 font-bold uppercase text-[10px]">Medio de pago:</span>
                <span className="font-bold text-stone-700 dark:text-stone-300 uppercase">
                  {pendingCloseMesaData.mappedMedio}
                </span>
              </div>
              {pendingCloseMesaData.pagos && pendingCloseMesaData.pagos.length > 1 && (
                <div className="pl-2 border-l-2 border-amber-400 space-y-0.5 text-[10px] text-stone-600 dark:text-stone-300 font-mono pt-1">
                  {pendingCloseMesaData.pagos.map((p, pIdx) => (
                    <div key={pIdx} className="flex justify-between">
                      <span>• {
                        p.metodo === 'efectivo' ? 'Efectivo' :
                        p.metodo === 'debito' ? 'Tarjeta Débito' :
                        p.metodo === 'tarjeta' || p.metodo === 'credito' ? 'Tarjeta Crédito' :
                        p.metodo === 'transferencia' ? 'Transferencia' :
                        p.metodo === 'mp_qr' ? 'MercadoPago QR' : p.metodo
                      }:</span>
                      <span className="font-bold text-stone-900 dark:text-stone-100">${p.monto.toLocaleString('es-AR')}</span>
                    </div>
                  ))}
                </div>
              )}
              {pendingCloseMesaData.calculatedChange > 0 && (
                <div className="flex justify-between items-center text-[11px] text-emerald-600 font-bold pt-1 border-t border-stone-200 dark:border-stone-800">
                  <span>Vuelto:</span>
                  <span className="font-mono">${pendingCloseMesaData.calculatedChange.toLocaleString('es-AR')}</span>
                </div>
              )}
            </div>

            {/* Explicación amigable */}
            <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 rounded-xl text-[10px] text-stone-600 dark:text-stone-300 space-y-1.5 leading-relaxed">
              <p>
                <strong className="text-emerald-700 dark:text-emerald-400">✓ Confirmar Cobro:</strong> Asienta la venta en caja, retira la comanda del salón y libera la mesa para nuevos clientes.
              </p>
              <p>
                <strong className="text-stone-700 dark:text-stone-200">✕ Cancelar Cobro:</strong> Cancela la operación. La comanda y la mesa permanecen abiertas e intactas en el salón por si hubo una confusión.
              </p>
            </div>

            {/* Acciones */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleKeepMesaOpen}
                disabled={isFinalizingClose}
                className="w-full sm:w-1/2 py-2.5 px-3 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 text-xs font-black uppercase rounded-xl border border-stone-300/80 dark:border-stone-700 cursor-pointer transition-all text-center flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
                Cancelar Cobro (Mantener Mesa Abierta)
              </button>

              <button
                type="button"
                onClick={handleConfirmCerrarMesa}
                disabled={isFinalizingClose}
                className="w-full sm:w-1/2 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-black uppercase rounded-xl shadow-md cursor-pointer transition-all border-none flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-wait"
              >
                {isFinalizingClose ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-white" />
                    Cerrando Mesa...
                  </>
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4 text-white" />
                    Confirmar Cobro y Cerrar Mesa
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TICKETS AUDIT REPORT MODAL (CONTROL DEL DUEÑO) */}
      {showTicketsAuditModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#1e1b18] rounded-2xl border border-stone-200 dark:border-stone-800 max-w-lg w-full p-6 animate-scaleIn space-y-4 shadow-xl font-sans">
            <div className="flex justify-between items-start border-b border-stone-200/50 dark:border-stone-800 pb-3">
              <div>
                <h3 className="text-sm font-black text-stone-900 dark:text-stone-100 uppercase tracking-tight flex items-center gap-2">
                  <FileText className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  Control de Caja & Auditoría de Tickets (PDF)
                </h3>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                  Descarga oficial para el dueño con todos los cobros (con ARCA y sin ARCA) sincronizados con Google Sheets.
                </p>
              </div>
              <button
                onClick={() => setShowTicketsAuditModal(false)}
                className="p-1 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-full text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 transition-colors border-none bg-transparent cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scope Filter */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase text-stone-500 tracking-wider block">
                1. Período / Alcance del Reporte:
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: 'todos', label: 'Histórico Completo' },
                  { key: 'turno_actual', label: 'Turno Actual' },
                  { key: 'hoy', label: 'Solo Hoy' }
                ].map(opt => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setAuditFilterScope(opt.key as any)}
                    className={`py-2 px-2.5 rounded-xl text-xs font-black uppercase transition-all cursor-pointer border ${
                      auditFilterScope === opt.key
                        ? 'bg-[#624A3E] text-white border-[#624A3E] shadow-xs'
                        : 'bg-stone-50 dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-800 hover:bg-stone-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Type Filter (Con ARCA / Sin ARCA / Todos) */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase text-stone-500 tracking-wider block">
                2. Tipo de Comprobantes a Incluir:
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: 'todos', label: 'Todos (Con y Sin ARCA)' },
                  { key: 'arca', label: 'Solo ARCA (Fact. C)' },
                  { key: 'sin_arca', label: 'Solo Tickets Consumo' }
                ].map(opt => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setAuditArcaFilter(opt.key as any)}
                    className={`py-2 px-2 text-[10px] font-black uppercase transition-all cursor-pointer border ${
                      auditArcaFilter === opt.key
                        ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                        : 'bg-stone-50 dark:bg-stone-900 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-800 hover:bg-stone-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Count & Preview summary */}
            {(() => {
              let fList = [...lastFacturas];
              if (auditFilterScope === 'turno_actual') {
                if (cajaSession?.fecha_apertura) {
                  const tOpen = new Date(cajaSession.fecha_apertura).getTime();
                  fList = fList.filter(f => !f.fecha_completa || new Date(f.fecha_completa).getTime() >= tOpen);
                }
              } else if (auditFilterScope === 'hoy') {
                const today = new Date().toISOString().slice(0, 10);
                fList = fList.filter(f => !f.fecha_completa || f.fecha_completa.startsWith(today));
              }

              if (auditArcaFilter === 'arca') {
                fList = fList.filter(f => Boolean(f.afip_cae || (f.tipo && f.tipo !== 'ticket' && f.tipo !== 'X')));
              } else if (auditArcaFilter === 'sin_arca') {
                fList = fList.filter(f => !f.afip_cae && (!f.tipo || f.tipo === 'ticket' || f.tipo === 'X'));
              }

              const countArca = fList.filter(f => Boolean(f.afip_cae || (f.tipo && f.tipo !== 'ticket' && f.tipo !== 'X'))).length;
              const countNoArca = fList.length - countArca;
              const totalTicketsCaja = fList
                .filter(f => !f.afip_cae && (!f.tipo || f.tipo === 'ticket' || f.tipo === 'X'))
                .reduce((acc, f) => acc + (Number(f.total) || 0), 0);
              const totalFacturasArca = fList
                .filter(f => Boolean(f.afip_cae || (f.tipo && f.tipo !== 'ticket' && f.tipo !== 'X')))
                .reduce((acc, f) => acc + (Number(f.total) || 0), 0);

              // Las facturas con CAE son comprobantes fiscales y no se suman a la caja para evitar duplicaciones
              const sumMonto = auditArcaFilter === 'arca' ? totalFacturasArca : totalTicketsCaja;

              return (
                <div className="p-3.5 bg-[#F5F1E9] dark:bg-stone-950/80 rounded-xl border border-stone-200 dark:border-stone-800 space-y-2 text-xs">
                  <div className="flex justify-between items-center font-bold text-stone-700 dark:text-stone-300">
                    <span>Comprobantes encontrados:</span>
                    <span className="font-mono text-sm font-black text-stone-900 dark:text-stone-100">{fList.length}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] font-medium text-stone-600 dark:text-stone-400 pt-1 border-t border-stone-200 dark:border-stone-800">
                    <div>
                      <span>Con ARCA (CAE): </span>
                      <strong className="text-emerald-700 dark:text-emerald-400 font-mono">{countArca} (${totalFacturasArca.toLocaleString('es-AR')})</strong>
                    </div>
                    <div>
                      <span>Sin ARCA (Caja): </span>
                      <strong className="text-amber-700 dark:text-amber-400 font-mono">{countNoArca} (${totalTicketsCaja.toLocaleString('es-AR')})</strong>
                    </div>
                  </div>
                  <div className="flex justify-between items-center pt-1 border-t border-stone-200 dark:border-stone-800 font-bold text-sm">
                    <span className="text-stone-800 dark:text-stone-200">
                      {auditArcaFilter === 'arca' ? 'Monto Total Facturado (ARCA):' : 'Monto Total Recaudado en Caja:'}
                    </span>
                    <span className="font-mono text-base font-black text-[#624A3E] dark:text-amber-400">
                      ${sumMonto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  {countArca > 0 && auditArcaFilter !== 'arca' && (
                    <p className="text-[10px] text-stone-500 dark:text-stone-400 italic">
                      * Las facturas con CAE figuran en el historial pero no se agregan al monto de la caja para evitar duplicaciones.
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Actions */}
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowTicketsAuditModal(false)}
                className="w-1/3 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 text-xs font-black uppercase rounded-xl border-none cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isExportingTicketsPdf}
                onClick={() => handleDownloadTicketsAuditPDF()}
                className="w-2/3 py-2.5 bg-[#624A3E] hover:bg-[#503C32] dark:bg-amber-600 dark:hover:bg-amber-500 text-white text-xs font-black uppercase rounded-xl shadow cursor-pointer border-none flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
              >
                {isExportingTicketsPdf ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-amber-300" />
                    Generando PDF...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 text-amber-300" />
                    Descargar PDF Oficial
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

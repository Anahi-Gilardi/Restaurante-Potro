import QRCode from 'qrcode';
import { TicketData, PrinterConfig } from '../types';
import { formatTicketTableName } from '../lib/tableUnions';

export const formatCuit = (cuit: string | number | undefined): string => {
  if (!cuit) return '-';
  const clean = String(cuit).replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 2)}-${clean.slice(2, 10)}-${clean.slice(10)}`;
  }
  return clean || '-';
};

export const formatArcaDate = (value?: string): string => {
  if (!value) return '-';
  if (/^\d{8}$/.test(value)) {
    return `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
  }
  return value;
};

export const getAfipVoucherInfo = (tipoComprobante?: string): { letter: string; code: string; label: string } => {
  const t = (tipoComprobante || '').toLowerCase();
  if (t.includes('nota_credito') || t.includes('credito') || t === 'nc') {
    if (t.includes('a')) return { letter: 'A', code: '003', label: 'NOTA DE CRÉDITO A' };
    if (t.includes('b')) return { letter: 'B', code: '008', label: 'NOTA DE CRÉDITO B' };
    return { letter: 'C', code: '013', label: 'NOTA DE CRÉDITO C' };
  }
  if (t.includes('factura_a') || t === 'a') return { letter: 'A', code: '001', label: 'FACTURA A' };
  if (t.includes('factura_b') || t === 'b') return { letter: 'B', code: '006', label: 'FACTURA B' };
  return { letter: 'C', code: '011', label: 'FACTURA C' };
};

export const isFiscalTicket = (data: TicketData): boolean => {
  const tipo = (data.tipoComprobante || '').toLowerCase();
  return tipo.startsWith('factura') || tipo.startsWith('nota_credito') || Boolean(data.cae);
};

export const loadQrDataUrl = async (qrDataText: string | undefined): Promise<string | null> => {
  if (!qrDataText) return null;
  try {
    let qrUrl = qrDataText;
    if (qrDataText.startsWith('{')) {
      try {
        const base64 = typeof btoa !== 'undefined'
          ? btoa(unescape(encodeURIComponent(qrDataText)))
          : Buffer.from(qrDataText).toString('base64');
        qrUrl = `https://www.afip.gob.ar/fe/qr/?p=${base64}`;
      } catch (e) {
        console.warn('Error convirtiendo QR JSON a Base64:', e);
      }
    }
    return await QRCode.toDataURL(qrUrl, { errorCorrectionLevel: 'M', margin: 1, width: 256 });
  } catch (err) {
    console.warn('No se pudo generar QR ARCA:', err);
    return null;
  }
};


export interface BridgeStatus {
  online: boolean;
  service?: string;
  defaultPrinter?: string;
  resolvedPrinter?: string;
  availablePrinters?: string[];
  paperWidth?: string;
  charWidth?: number;
}

let isPrintingLock = false;
let bridgeOnlineCache: boolean | null = null;
let lastBridgeCheckTime = 0;
const BRIDGE_CACHE_TTL = 30000;

function canProbeLocalBridge(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem('el_patron_enable_local_bridge') === 'true') return true;
  } catch {}
  const host = window.location?.hostname || '';
  const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.');
  return isLocalHost || window.location?.protocol !== 'https:';
}

async function isBridgeOnlineFast(): Promise<boolean> {
  if (!canProbeLocalBridge()) {
    bridgeOnlineCache = false;
    return false;
  }
  const now = Date.now();
  if (bridgeOnlineCache !== null && now - lastBridgeCheckTime < BRIDGE_CACHE_TTL) {
    return bridgeOnlineCache;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 200);
    const res = await fetch('http://127.0.0.1:8012/status', {
      method: 'GET',
      signal: controller.signal
    });
    clearTimeout(timer);
    bridgeOnlineCache = res.ok;
    lastBridgeCheckTime = now;
    return bridgeOnlineCache;
  } catch {
    bridgeOnlineCache = false;
    lastBridgeCheckTime = now;
    return false;
  }
}

async function generateFiscalThermalHtml(data: TicketData, config: PrinterConfig): Promise<{ success: boolean; message: string }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { success: false, message: 'Entorno sin ventana disponible para impresión.' };
  }

  try {
    const is58 = config.paperWidth === '58mm';
    const printableWidth = is58 ? '48mm' : '72mm';

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.id = 'thermal-print-iframe-fiscal';

    document.body.appendChild(iframe);

    const iframeDoc = iframe.contentWindow?.document;
    if (!iframeDoc) {
      throw new Error('No se pudo acceder al documento de impresión.');
    }

    const itemsHtml = data.items.map(it => {
      const unit = it.precio_unitario ?? it.precioUnitario ?? 0;
      return `
        <div style="margin-bottom: 3px;">
          <div style="font-weight: bold; word-break: break-word;">${it.descripcion}</div>
          <div class="row" style="font-size: 10px; color: #222;">
            <span>&nbsp;&nbsp;${it.cantidad} x $${Math.round(unit).toLocaleString('es-AR')}</span>
            <span class="amount">$${Math.round(it.subtotal).toLocaleString('es-AR')}</span>
          </div>
        </div>
      `;
    }).join('');

    const pagosHtml = data.metodosPago.map(mp => `
      <div class="row" style="font-size: 10px;">
        <span>${mp.metodo.toUpperCase()}:</span>
        <span class="amount">$${Math.round(mp.monto).toLocaleString('es-AR')}</span>
      </div>
    `).join('');

    const copies = Math.max(1, config.copies ?? 2);

    const voucherInfo = getAfipVoucherInfo(data.tipoComprobante);
    const qrUrlCandidate = data.qrData || (data.cae ? JSON.stringify({
      ver: 1,
      fecha: data.fechaEmision || new Date().toISOString().split('T')[0],
      cuit: Number(String(data.cuit || '27426946136').replace(/\D/g, '')),
      ptoVta: data.puntoVenta || 4,
      tipoCmp: voucherInfo.code === '001' ? 1 : voucherInfo.code === '006' ? 6 : voucherInfo.code === '013' ? 13 : 11,
      nroCmp: data.numeroFiscal || 1,
      importe: data.total,
      moneda: 'PES',
      ctz: 1,
      tipoDocRec: data.clienteDocumentoTipo === 'CUIT' ? 80 : data.clienteDocumentoTipo === 'DNI' ? 96 : 99,
      nroDocRec: Number(String(data.clienteCuit || data.clienteDniCuit || 0).replace(/\D/g, '')) || 0,
      tipoCodAut: 'E',
      codAut: Number(data.cae)
    }) : undefined);
    const qrDataUrl = await loadQrDataUrl(qrUrlCandidate);

    const renderFiscalTicketBody = (copyType: 'cliente' | 'dueno' | 'standard') => {
      let copyBadge = '';
      if (copyType === 'cliente') {
        copyBadge = '<div class="center subtitle bold" style="font-size: 10px; margin: 3px 0; border: 1px dashed #000; padding: 2px 0;">*** ORIGINAL - CLIENTE ***</div>';
      } else if (copyType === 'dueno') {
        copyBadge = '<div class="center subtitle bold" style="font-size: 10px; margin: 3px 0; border: 1px dashed #000; padding: 2px 0; background: #eee;">*** DUPLICADO - CONTROL DUEÑO ***</div>';
      }

      const ptoVta = data.puntoVenta ? String(data.puntoVenta).padStart(4, '0') : '';
      const cbteNro = data.numeroFiscal ? String(data.numeroFiscal).padStart(8, '0') : '';
      const compLabel = (ptoVta && cbteNro) ? `PUNTO VTA: ${ptoVta}  NRO: ${cbteNro}` : data.nroComprobante;

      const docVal = data.clienteCuit || data.clienteDniCuit;
      const docTipo = data.clienteDocumentoTipo || (data.clienteCuit ? 'CUIT' : 'DNI');

      return `
        <div class="ticket-instance" style="margin-bottom: 6mm;">
          <div class="center">
            <div class="title" style="font-size: 16px; font-weight: 900; letter-spacing: 0.5px;">EL PATRÓN</div>
            <div style="font-size: 9px; font-weight: 900; text-transform: uppercase;">${data.razonSocial || 'BELLA ORIANA'}</div>
            <div style="font-size: 9px;">CUIT: ${formatCuit(data.cuit || '27-42694613-6')}</div>
            <div style="font-size: 8px;">${data.direccion || 'Fotheringham 33, CP 5800, Río Cuarto, Córdoba'}</div>
            ${data.telefono ? `<div style="font-size: 8px;">TEL: ${data.telefono}</div>` : ''}
            <div style="font-size: 8px; font-weight: 900; text-transform: uppercase;">${data.condicionIvaEmisor || 'IVA MONOTRIBUTO'}</div>
            ${data.inicioActividades ? `<div style="font-size: 8px;">Inicio de Actividades: ${data.inicioActividades}</div>` : ''}
            ${data.ingresosBrutos ? `<div style="font-size: 8px;">Ingresos Brutos: ${data.ingresosBrutos}</div>` : ''}
          </div>

          <div class="double-divider"></div>

          <div class="center" style="margin: 4px 0;">
            <div style="display: inline-block; border: 2px solid #000; padding: 2px 14px; text-align: center;">
              <div style="font-size: 20px; font-weight: 900; line-height: 1;">${voucherInfo.letter}</div>
              <div style="font-size: 8px; font-weight: 900; margin-top: 2px;">COD. ${voucherInfo.code}</div>
            </div>
          </div>

          <div class="double-divider"></div>

          <div class="center bold" style="font-size: 13px; margin-bottom: 2px;">${voucherInfo.label}</div>
          <div class="row">
            <span>COMPROBANTE:</span>
            <span class="bold">${compLabel}</span>
          </div>
          <div class="row"><span>FECHA:</span><span>${data.fechaHora}</span></div>
          ${data.mesa ? `<div class="row"><span>MESA:</span><span class="bold">${formatTicketTableName(data.mesa).toUpperCase()}</span></div>` : ''}
          ${data.mozo ? `<div class="row"><span>MOZO:</span><span>${data.mozo}</span></div>` : ''}
          ${copyBadge}

          <div class="divider"></div>
          <div class="row"><span class="bold">SEÑOR/ES:</span><span class="bold" style="text-align: right; max-width: 65%; word-break: break-word;">${(data.clienteNombre || 'A CONSUMIDOR FINAL').toUpperCase()}</span></div>
          ${docVal ? `<div class="row"><span>${docTipo}:</span><span>${formatCuit(docVal)}</span></div>` : ''}
          <div class="row"><span>COND. IVA:</span><span>${(data.condicionIvaReceptor || 'CONSUMIDOR FINAL').toUpperCase()}</span></div>
          <div class="row"><span>COND. VENTA:</span><span>CONTADO</span></div>
          ${data.clienteDomicilio ? `<div class="row"><span>DOMICILIO:</span><span>${data.clienteDomicilio}</span></div>` : ''}

          <div class="divider"></div>
          <div class="row bold"><span>CANT PRODUCTO</span><span>SUBTOTAL</span></div>
          <div class="divider"></div>

          ${itemsHtml}

          <div class="divider"></div>
          <div class="row"><span>Subtotal Neto:</span><span>$${Math.round(data.subtotal).toLocaleString('es-AR')}</span></div>
          ${data.descuento > 0 ? `<div class="row"><span>Bonificación:</span><span>-$${Math.round(data.descuento).toLocaleString('es-AR')}</span></div>` : ''}

          <div class="double-divider"></div>
          <div class="total-row"><span>TOTAL:</span><span>$${Math.round(data.total).toLocaleString('es-AR')}</span></div>
          <div class="double-divider"></div>

          ${data.metodosPago && data.metodosPago.length > 0 ? `
            <div class="center bold" style="font-size: 10px; margin-top: 3px;">MEDIOS DE PAGO</div>
            ${pagosHtml}
            <div class="divider"></div>
          ` : ''}

          ${qrDataUrl ? `
            <div class="center" style="margin: 6px 0 2px 0;">
              <img src="${qrDataUrl}" alt="ARCA QR" style="width: 130px; height: 130px; display: block; margin: 0 auto;" />
            </div>
          ` : ''}

          ${data.cae ? `
            <div class="center bold" style="font-size: 11px; margin-top: 2px;">ARCA - Comprobante Autorizado</div>
            <div class="center bold" style="font-size: 10px; margin-top: 1px;">CAE Nº: ${data.cae}</div>
            <div class="center bold" style="font-size: 10px; margin-top: 1px;">Fecha Vto. CAE: ${formatArcaDate(data.vto)}</div>
            <div class="center" style="font-size: 8px; margin-top: 2px; color: #444;">
              Comprobante autorizado por ARCA<br>
              www.afip.gob.ar/fe/qr/
            </div>
            <div class="divider"></div>
          ` : ''}

          ${data.mensajePie ? `<div class="center" style="font-size: 9px; margin: 2px 0;">${data.mensajePie}</div>` : ''}

          <div class="center" style="margin-top: 4px; font-size: 10px;">
            ${copyType === 'dueno' ? '-- COPIA CONTROL CAJA / DUEÑO --<br><strong>El Patron Restaurante</strong>' : '¡Muchas gracias por su compra!<br><strong>El Patron Restaurante</strong>'}
          </div>
          <div class="double-divider"></div>
        </div>
      `;
    };

    let bodyTicketsHtml = '';
    if (copies === 1) {
      bodyTicketsHtml = renderFiscalTicketBody('standard');
    } else {
      const cutSeparator = `
        <div style="text-align: center; margin: 5mm 0; border-top: 1px dashed #000; padding-top: 2mm; font-size: 8px; font-weight: bold; letter-spacing: 1px;">
          ✂ - - - CORTE MANUAL DE TICKET - - - ✂
        </div>
      `;
      bodyTicketsHtml = renderFiscalTicketBody('cliente') + cutSeparator + renderFiscalTicketBody('dueno');
      for (let i = 3; i <= copies; i++) {
        bodyTicketsHtml += cutSeparator + renderFiscalTicketBody('standard');
      }
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Ticket Fiscal ${data.nroComprobante}</title>
        <style>
          @page {
            size: auto;
            margin: 0mm;
          }
          * {
            box-sizing: border-box;
            font-weight: 900 !important;
            color: #000 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          html, body {
            width: 100%;
            margin: 0;
            padding: 0;
            background: #fff;
            color: #000;
          }
          body {
            font-family: 'Courier New', Courier, monospace;
            font-weight: 900;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: flex-start;
            font-size: 11px;
            line-height: 1.25;
          }
          .ticket-sheet {
            width: 100%;
            max-width: ${printableWidth};
            margin: 0 auto;
            padding: 2mm 1.5mm;
            text-align: left;
          }
          .center { text-align: center; }
          .right { text-align: right; }
          .bold { font-weight: 900; }
          .amount { white-space: nowrap; text-align: right; font-weight: 900; }
          .title { font-size: 14px; font-weight: 900; margin-bottom: 2px; }
          .subtitle { font-size: 10px; font-weight: 900; }
          .divider { border-bottom: 1px dashed #000; margin: 4px 0; width: 100%; }
          .double-divider { border-bottom: 2px solid #000; margin: 4px 0; width: 100%; }
          .row { display: flex; justify-content: space-between; align-items: baseline; gap: 4px; width: 100%; font-size: 10px; font-weight: 900; }
          .total-row { display: flex; justify-content: space-between; align-items: baseline; gap: 4px; width: 100%; font-size: 13px; font-weight: 900; margin: 4px 0; }
        </style>
      </head>
      <body>
        <div class="ticket-sheet">
          ${bodyTicketsHtml}
          <div style="height: 4mm;"></div>
        </div>
      </body>
      </html>
    `;

    iframeDoc.open();
    iframeDoc.write(htmlContent);
    iframeDoc.close();

    await new Promise(resolve => setTimeout(resolve, 60));
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();

    setTimeout(() => {
      try {
        document.body.removeChild(iframe);
      } catch {
        // ignore
      }
    }, 3000);

    return { success: true, message: `Ticket fiscal ${data.nroComprobante} enviado al motor de impresión del navegador.` };
  } catch (err: any) {
    return { success: false, message: `Error en impresión fiscal de navegador: ${err.message}` };
  }
}

export const printerService = {
  getDefaultConfig(): PrinterConfig {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('el_patron_printer_config') : null;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const loadedCopies = Number(parsed.copies);
          // Si el navegador tenía 1 copia guardada de versiones previas, migrar automáticamente a 2 copias
          const finalCopies = (!loadedCopies || loadedCopies < 2) ? 2 : loadedCopies;
          const config: PrinterConfig = {
            printerName: parsed.printerName || 'POS58 Printer',
            paperWidth: parsed.paperWidth || '58mm',
            autoCut: parsed.autoCut ?? true,
            openDrawer: parsed.openDrawer ?? true,
            copies: finalCopies
          };
          if (typeof localStorage !== 'undefined' && (!loadedCopies || loadedCopies < 2)) {
            localStorage.setItem('el_patron_printer_config', JSON.stringify(config));
          }
          return config;
        }
      } catch {
        // ignore
      }
    }
    // Global TP-POS58-USB conectada por defecto en USB001 (2 copias: Cliente + Dueño)
    return {
      printerName: 'POS58 Printer',
      paperWidth: '58mm',
      autoCut: true,
      openDrawer: true,
      copies: 2
    };
  },

  saveConfig(config: PrinterConfig): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem('el_patron_printer_config', JSON.stringify(config));
  },

  /**
   * Consulta el estado del servicio puente local en http://127.0.0.1:8012/status
   */
  async checkBridgeStatus(): Promise<BridgeStatus> {
    if (!canProbeLocalBridge()) {
      bridgeOnlineCache = false;
      lastBridgeCheckTime = Date.now();
      return { online: false };
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 300);
      const res = await fetch('http://127.0.0.1:8012/status', {
        method: 'GET',
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        bridgeOnlineCache = true;
        lastBridgeCheckTime = Date.now();
        return { online: true, ...data };
      }
    } catch {
      // safe bypass
    }
    bridgeOnlineCache = false;
    lastBridgeCheckTime = Date.now();
    return { online: false };
  },

  /**
   * Genera el texto ESC/POS para una copia individual de ticket (cliente, dueño o estándar).
   */
  generateSingleTicketEscPos(
    data: TicketData,
    config: PrinterConfig,
    copyType: 'cliente' | 'dueno' | 'standard' = 'standard',
    openDrawer: boolean = config.openDrawer,
  ): string {
    const is80 = config.paperWidth === '80mm';
    const charWidth = is80 ? 42 : 32;
    const doubleCharWidth = Math.floor(charWidth / 2);

    const padLeftRight = (left: string, right: string, width: number = charWidth): string => {
      const neededSpaces = width - left.length - right.length;
      if (neededSpaces <= 0) {
        const truncatedLeft = left.slice(0, Math.max(0, width - right.length - 1));
        return `${truncatedLeft} ${right}`;
      }
      return left + ' '.repeat(neededSpaces) + right;
    };

    const wrapText = (text: string, width: number = charWidth): string[] => {
      const clean = String(text ?? '').trim();
      if (!clean) return [''];
      if (clean.length <= width) return [clean];
      const words = clean.split(/\s+/);
      const lines: string[] = [];
      let current = '';
      for (const word of words) {
        if (!current) {
          if (word.length <= width) {
            current = word;
          } else {
            for (let i = 0; i < word.length; i += width) {
              const chunk = word.slice(i, i + width);
              if (chunk.length === width && i + width < word.length) {
                lines.push(chunk);
              } else {
                current = chunk;
              }
            }
          }
        } else if (current.length + 1 + word.length <= width) {
          current += ' ' + word;
        } else {
          lines.push(current);
          current = '';
          if (word.length <= width) {
            current = word;
          } else {
            for (let i = 0; i < word.length; i += width) {
              const chunk = word.slice(i, i + width);
              if (chunk.length === width && i + width < word.length) {
                lines.push(chunk);
              } else {
                current = chunk;
              }
            }
          }
        }
      }
      if (current) lines.push(current);
      return lines;
    };

    const blockLine = (text: string, width: number = charWidth): string =>
      wrapText(text, width)
        .map(line => line.padEnd(width, ' '))
        .join('\n') + '\n';

    const centeredWrappedLine = (text: string, width: number = charWidth): string =>
      wrapText(text, width).join('\n') + '\n';

    const formatDoubleSizeTotal = (totalAmount: number): string => {
      const formattedTotal = `$${Math.round(totalAmount).toLocaleString('es-AR')}`;
      if ('TOTAL:'.length + 1 + formattedTotal.length <= doubleCharWidth) {
        return padLeftRight('TOTAL:', formattedTotal, doubleCharWidth) + '\n';
      }
      return `TOTAL:\n${formattedTotal}\n`;
    };

    const separator = '-'.repeat(charWidth);
    const doubleSeparator = '='.repeat(charWidth);

    // Si es comprobante fiscal (Factura C / A / B / Nota de Crédito / ARCA con CAE)
    if (isFiscalTicket(data)) {
      const voucher = getAfipVoucherInfo(data.tipoComprobante);
      let esc = '';
      if (openDrawer) {
        esc += '[ESC/POS: KICK OUT DRAWER_PORT1]\n';
      }

      esc += '[ESC/POS: ALIGN CENTER]\n';
      esc += '[ESC/POS: TEXT FONT_DOUBLE_SIZE]\n';
      esc += 'EL PATRON\n';
      esc += '[ESC/POS: TEXT FONT_NORMAL]\n';
      esc += centeredWrappedLine((data.razonSocial || 'BELLA ORIANA').toUpperCase());
      esc += `CUIT: ${formatCuit(data.cuit || '27-42694613-6')}\n`;
      esc += centeredWrappedLine(data.direccion || 'Fotheringham 33, CP 5800, Río Cuarto, Córdoba');
      if (data.telefono) esc += centeredWrappedLine(`TEL: ${data.telefono}`);
      esc += centeredWrappedLine((data.condicionIvaEmisor || 'IVA MONOTRIBUTO').toUpperCase());
      if (data.inicioActividades) esc += centeredWrappedLine(`INICIO ACTIVIDADES: ${data.inicioActividades}`);
      if (data.ingresosBrutos) esc += centeredWrappedLine(`IIBB: ${data.ingresosBrutos}`);

      esc += `${doubleSeparator}\n`;
      esc += `[ ${voucher.letter} ]  COD. ${voucher.code}\n`;
      esc += `${doubleSeparator}\n`;

      esc += '[ESC/POS: TEXT FONT_DOUBLE_SIZE]\n';
      esc += centeredWrappedLine(voucher.label, doubleCharWidth);
      esc += '[ESC/POS: TEXT FONT_NORMAL]\n';

      const ptoVta = data.puntoVenta ? String(data.puntoVenta).padStart(4, '0') : '';
      const cbteNro = data.numeroFiscal ? String(data.numeroFiscal).padStart(8, '0') : '';
      const compLabel = (ptoVta && cbteNro) ? `PUNTO VTA: ${ptoVta}  NRO: ${cbteNro}` : `NRO: ${data.nroComprobante}`;
      esc += `${compLabel}\n`;
      esc += `FECHA: ${data.fechaHora}\n`;
      if (data.mesa) esc += `MESA: ${formatTicketTableName(data.mesa).toUpperCase()}\n`;
      if (data.mozo) esc += `MOZO: ${data.mozo}\n`;

      if (copyType === 'cliente') {
        esc += '*** ORIGINAL - CLIENTE ***\n';
      } else if (copyType === 'dueno') {
        esc += '*** DUPLICADO - CONTROL DUEÑO ***\n';
      }

      // Mantenemos ALIGN CENTER con bloque fijo de charWidth columnas para que el cuerpo
      // quede centrado simétricamente tanto en cabezales de 58 mm como de 80 mm.
      esc += `${separator}\n`;
      const clienteName = (data.clienteNombre || 'A CONSUMIDOR FINAL').toUpperCase();
      esc += blockLine(`SEÑOR/ES: ${clienteName}`);
      const docVal = data.clienteCuit || data.clienteDniCuit;
      if (docVal) {
        const docTipo = data.clienteDocumentoTipo || (data.clienteCuit ? 'CUIT' : 'DNI');
        esc += blockLine(`${docTipo}: ${formatCuit(docVal)}`);
      }
      esc += blockLine(`COND. IVA: ${(data.condicionIvaReceptor || 'CONSUMIDOR FINAL').toUpperCase()}`);
      esc += blockLine('COND. VENTA: CONTADO');
      if (data.clienteDomicilio) {
        esc += blockLine(`DOMICILIO: ${data.clienteDomicilio}`);
      }

      esc += `${separator}\n`;
      esc += padLeftRight('CANT  PRODUCTO', 'SUBTOTAL') + '\n';
      esc += `${separator}\n`;

      data.items.forEach(it => {
        esc += blockLine(it.descripcion);
        const unitPrice = it.precio_unitario ?? it.precioUnitario ?? 0;
        const qtyStr = `  ${it.cantidad} x $${Math.round(unitPrice).toLocaleString('es-AR')}`;
        const subtotalStr = `$${Math.round(it.subtotal).toLocaleString('es-AR')}`;
        esc += padLeftRight(qtyStr, subtotalStr) + '\n';
      });

      esc += `${separator}\n`;
      esc += padLeftRight('Subtotal Neto:', `$${Math.round(data.subtotal).toLocaleString('es-AR')}`) + '\n';
      if (data.descuento > 0) {
        esc += padLeftRight('Bonificación:', `-$${Math.round(data.descuento).toLocaleString('es-AR')}`) + '\n';
      }
      esc += `${doubleSeparator}\n`;
      esc += '[ESC/POS: TEXT FONT_DOUBLE_SIZE]\n';
      esc += formatDoubleSizeTotal(data.total);
      esc += '[ESC/POS: TEXT FONT_NORMAL]\n';
      esc += `${doubleSeparator}\n`;

      if (data.metodosPago && data.metodosPago.length > 0) {
        esc += '[ESC/POS: ALIGN CENTER]\n';
        esc += 'MEDIOS DE PAGO:\n';
        data.metodosPago.forEach(mp => {
          esc += padLeftRight(`${mp.metodo.toUpperCase()}:`, `$${Math.round(mp.monto).toLocaleString('es-AR')}`) + '\n';
        });
        esc += `${separator}\n`;
      }

      if (data.cae) {
        esc += '[ESC/POS: ALIGN CENTER]\n';
        esc += 'ARCA - Comprobante Autorizado\n';
        esc += `CAE Nº: ${data.cae}\n`;
        esc += `Fecha Vto. CAE: ${formatArcaDate(data.vto)}\n`;
        esc += 'Comprobante autorizado por ARCA\n';
        esc += 'www.afip.gob.ar/fe/qr/\n';
        esc += `${separator}\n`;
      }

      if (data.mensajePie) {
        esc += '[ESC/POS: ALIGN CENTER]\n' + centeredWrappedLine(data.mensajePie);
      }

      esc += '[ESC/POS: ALIGN CENTER]\n';
      if (copyType === 'dueno') {
        esc += '-- COPIA CONTROL CAJA / DUEÑO --\n';
      } else {
        esc += '¡Muchas gracias por su compra!\n';
      }
      esc += 'El Patron Restaurante\n';
      esc += `${doubleSeparator}\n`;

      esc += '\n\n\n\n';
      if (config.autoCut) {
        esc += '[ESC/POS: PARTIAL_CUT_FEED_3LINES]\n';
      }
      esc += '\n';

      return esc;
    }


    let esc = '';
    
    // Apertura de gaveta: solo en la copia que lo habilita
    if (openDrawer) {
      esc += '[ESC/POS: KICK OUT DRAWER_PORT1]\n';
    }
    
    esc += '[ESC/POS: ALIGN CENTER]\n';
    esc += '[ESC/POS: TEXT FONT_DOUBLE_SIZE]\n';
    esc += centeredWrappedLine(data.nombreComercial.toUpperCase(), doubleCharWidth);
    esc += '[ESC/POS: TEXT FONT_NORMAL]\n';
    esc += 'TICKET DE CONSUMO\n';
    esc += 'DOCUMENTO NO VALIDO COMO FACTURA\n';

    if (copyType === 'cliente') {
      esc += '*** ORIGINAL - CLIENTE ***\n';
    } else if (copyType === 'dueno') {
      esc += '*** DUPLICADO - CONTROL DUEÑO ***\n';
    }

    esc += `${doubleSeparator}\n`;
    
    // Cuerpo en bloque centrado de ancho fijo charWidth para garantizar centrado horizontal perfecto
    esc += blockLine(`TICKET Nº: ${data.nroComprobante}`);
    esc += blockLine(`FECHA: ${data.fechaHora}`);
    esc += blockLine(`MESA: ${formatTicketTableName(data.mesa).toUpperCase()}`);
    esc += blockLine(`MOZO: ${data.mozo}`);
    esc += blockLine(`CAJERO: ${data.cajero}`);
    esc += blockLine(`PEDIDO ID: EP-${data.idPedido}`);

    if (copyType === 'cliente') {
      esc += blockLine('DESTINO: COMPROBANTE CLIENTE');
    } else if (copyType === 'dueno') {
      esc += blockLine('DESTINO: CONTROL CAJA / DUEÑO');
    }

    esc += `${separator}\n`;
    
    esc += padLeftRight('CANT  PRODUCTO', 'SUBTOTAL') + '\n';
    esc += `${separator}\n`;
    
    data.items.forEach(it => {
      esc += blockLine(it.descripcion);
      const unitPrice = it.precio_unitario ?? it.precioUnitario ?? 0;
      const qtyStr = `  ${it.cantidad} x $${Math.round(unitPrice).toLocaleString('es-AR')}`;
      const subtotalStr = `$${Math.round(it.subtotal).toLocaleString('es-AR')}`;
      esc += padLeftRight(qtyStr, subtotalStr) + '\n';
    });
    
    esc += `${separator}\n`;
    esc += padLeftRight('Subtotal Neto:', `$${Math.round(data.subtotal).toLocaleString('es-AR')}`) + '\n';
    if (data.descuento > 0) {
      esc += padLeftRight('Bonificación:', `-$${Math.round(data.descuento).toLocaleString('es-AR')}`) + '\n';
    }
    if (data.propina > 0) {
      esc += padLeftRight('Propina Sugerida:', `$${Math.round(data.propina).toLocaleString('es-AR')}`) + '\n';
    }
    esc += `${separator}\n`;
    
    esc += '[ESC/POS: TEXT FONT_DOUBLE_SIZE]\n';
    esc += formatDoubleSizeTotal(data.total);
    esc += '[ESC/POS: TEXT FONT_NORMAL]\n';
    
    esc += `${doubleSeparator}\n`;
    esc += '[ESC/POS: ALIGN CENTER]\n';
    esc += 'MEDIOS DE PAGO:\n';
    data.metodosPago.forEach(mp => {
      esc += padLeftRight(`${mp.metodo.toUpperCase()}:`, `$${Math.round(mp.monto).toLocaleString('es-AR')}`) + '\n';
    });
    if (data.vuelto > 0) {
      esc += padLeftRight('VUELTO:', `$${Math.round(data.vuelto).toLocaleString('es-AR')}`) + '\n';
    }
    esc += `${separator}\n`;
    if (data.mensajePie) {
      esc += centeredWrappedLine(data.mensajePie);
    }

    if (copyType === 'dueno') {
      esc += '-- COPIA CONTROL CAJA / DUEÑO --\n';
    } else {
      esc += '¡Muchas gracias por su visita!\n';
    }

    esc += 'El Patron Restaurante\n';
    esc += `${doubleSeparator}\n`;
    
    // Avance de líneas calibrado para que el ticket supere la barra de corte manual de 58 mm
    esc += '\n\n\n\n';
    if (config.autoCut) {
      esc += '[ESC/POS: PARTIAL_CUT_FEED_3LINES]\n';
    }
    esc += '\n';
    
    return esc;
  },

  /**
   * Genera texto formateado a 32 columnas (58 mm) o 42 columnas (80 mm)
   * con etiquetas virtuales ESC/POS compatibles con el bridge USB.
   * Si copies >= 2, emite 1 ticket para el cliente y 1 ticket para el dueño.
   */
  generateEscPosText(data: TicketData, config: PrinterConfig): string {
    const copies = config.copies !== undefined ? Number(config.copies) : 2;
    if (copies === 1) {
      return this.generateSingleTicketEscPos(data, config, 'standard', config.openDrawer);
    }

    // Copia 1: Cliente (dispara cajón si está configurado)
    const ticketCliente = this.generateSingleTicketEscPos(data, config, 'cliente', config.openDrawer);
    // Copia 2: Dueño (no vuelve a disparar cajón)
    const ticketDueno = this.generateSingleTicketEscPos(data, config, 'dueno', false);

    let fullEsc = ticketCliente + '\n\n' + ticketDueno;

    for (let i = 3; i <= copies; i++) {
      fullEsc += '\n\n' + this.generateSingleTicketEscPos(data, config, 'standard', false);
    }

    return fullEsc;
  },

  /**
   * Respaldo nativo de navegador: inyecta un documento HTML optimizado para papel de 58 mm
   * y llama al diálogo de impresión del navegador seleccionando la impresora predeterminada.
   */
  async printThermalViaBrowser(data: TicketData, config: PrinterConfig): Promise<{ success: boolean; message: string }> {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return { success: false, message: 'Entorno sin ventana disponible para impresión.' };
    }

    try {
      const is58 = config.paperWidth === '58mm';
      const printableWidth = is58 ? '48mm' : '72mm';

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.id = 'thermal-print-iframe';

      document.body.appendChild(iframe);

      const iframeDoc = iframe.contentWindow?.document;
      if (!iframeDoc) {
        throw new Error('No se pudo acceder al documento de impresión.');
      }

      const itemsHtml = data.items.map(it => {
        const unit = it.precio_unitario ?? it.precioUnitario ?? 0;
        return `
          <div style="margin-bottom: 3px;">
            <div style="font-weight: bold; word-break: break-word;">${it.descripcion}</div>
            <div class="row" style="font-size: 10px; color: #222;">
              <span>&nbsp;&nbsp;${it.cantidad} x $${Math.round(unit).toLocaleString('es-AR')}</span>
              <span class="amount">$${Math.round(it.subtotal).toLocaleString('es-AR')}</span>
            </div>
          </div>
        `;
      }).join('');

      const pagosHtml = data.metodosPago.map(mp => `
        <div class="row" style="font-size: 10px;">
          <span>${mp.metodo.toUpperCase()}:</span>
          <span class="amount">$${Math.round(mp.monto).toLocaleString('es-AR')}</span>
        </div>
      `).join('');

      const copies = Math.max(1, config.copies ?? 2);

      if (isFiscalTicket(data)) {
        return await generateFiscalThermalHtml(data, config);
      }

      const renderTicketBody = (copyType: 'cliente' | 'dueno' | 'standard') => {
        let copyBadge = '';
        let destinoLine = '';
        let footerText = '¡Muchas gracias por su visita!<br><strong>El Patron Restaurante</strong>';

        if (copyType === 'cliente') {
          copyBadge = '<div class="subtitle bold" style="font-size: 10px; margin: 3px 0; border: 1px dashed #000; padding: 2px 0;">*** ORIGINAL - CLIENTE ***</div>';
          destinoLine = '<div class="row"><span>DESTINO:</span><span class="bold">COMPROBANTE CLIENTE</span></div>';
        } else if (copyType === 'dueno') {
          copyBadge = '<div class="subtitle bold" style="font-size: 10px; margin: 3px 0; border: 1px dashed #000; padding: 2px 0; background: #eee;">*** DUPLICADO - CONTROL DUEÑO ***</div>';
          destinoLine = '<div class="row"><span>DESTINO:</span><span class="bold">CONTROL CAJA / DUEÑO</span></div>';
          footerText = '-- COPIA CONTROL CAJA / DUEÑO --<br><strong>El Patron Restaurante</strong>';
        }

        return `
          <div class="ticket-instance" style="margin-bottom: 6mm;">
            <div class="center">
              <div class="title">${data.nombreComercial.toUpperCase()}</div>
              <div class="subtitle">TICKET DE CONSUMO</div>
              <div style="font-size: 8px;">DOCUMENTO NO VALIDO COMO FACTURA</div>
              ${copyBadge}
            </div>
            <div class="double-divider"></div>
            
            <div class="row"><span>TICKET Nº:</span><span class="bold">${data.nroComprobante}</span></div>
            <div class="row"><span>FECHA:</span><span>${data.fechaHora}</span></div>
            <div class="row"><span>MESA:</span><span class="bold">${formatTicketTableName(data.mesa).toUpperCase()}</span></div>
            <div class="row"><span>MOZO:</span><span>${data.mozo}</span></div>
            <div class="row"><span>CAJERO:</span><span>${data.cajero}</span></div>
            <div class="row"><span>PEDIDO ID:</span><span>EP-${data.idPedido}</span></div>
            ${destinoLine}
            
            <div class="divider"></div>
            <div class="row bold"><span>CANT PRODUCTO</span><span>SUBTOTAL</span></div>
            <div class="divider"></div>
            
            ${itemsHtml}
            
            <div class="divider"></div>
            <div class="row"><span>Subtotal Neto:</span><span>$${Math.round(data.subtotal).toLocaleString('es-AR')}</span></div>
            ${data.descuento > 0 ? `<div class="row"><span>Bonificación:</span><span>-$${Math.round(data.descuento).toLocaleString('es-AR')}</span></div>` : ''}
            ${data.propina > 0 ? `<div class="row"><span>Propina Sugerida:</span><span>$${Math.round(data.propina).toLocaleString('es-AR')}</span></div>` : ''}
            
            <div class="double-divider"></div>
            <div class="total-row"><span>TOTAL:</span><span>$${Math.round(data.total).toLocaleString('es-AR')}</span></div>
            <div class="double-divider"></div>
            
            <div class="center bold" style="font-size: 10px; margin-top: 3px;">MEDIOS DE PAGO</div>
            ${pagosHtml}
            ${data.vuelto > 0 ? `<div class="row bold"><span>VUELTO:</span><span>$${Math.round(data.vuelto).toLocaleString('es-AR')}</span></div>` : ''}
            
            <div class="divider"></div>
            ${data.mensajePie ? `<div class="center" style="font-size: 9px; margin: 2px 0;">${data.mensajePie}</div>` : ''}
            <div class="center" style="margin-top: 4px; font-size: 10px;">
              ${footerText}
            </div>
            <div class="double-divider"></div>
          </div>
        `;
      };

      let bodyTicketsHtml = '';
      if (copies === 1) {
        bodyTicketsHtml = renderTicketBody('standard');
      } else {
        const cutSeparator = `
          <div style="text-align: center; margin: 5mm 0; border-top: 1px dashed #000; padding-top: 2mm; font-size: 8px; font-weight: bold; letter-spacing: 1px;">
            ✂ - - - CORTE MANUAL DE TICKET - - - ✂
          </div>
        `;
        bodyTicketsHtml = renderTicketBody('cliente') + cutSeparator + renderTicketBody('dueno');
        for (let i = 3; i <= copies; i++) {
          bodyTicketsHtml += cutSeparator + renderTicketBody('standard');
        }
      }

      const htmlContent = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Ticket ${data.nroComprobante}</title>
          <style>
            @page {
              size: auto;
              margin: 0mm;
            }
            * {
              box-sizing: border-box;
              font-weight: 900 !important;
              color: #000 !important;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            html, body {
              width: 100%;
              margin: 0;
              padding: 0;
              background: #fff;
              color: #000;
            }
            body {
              font-family: 'Courier New', Courier, monospace;
              font-weight: 900;
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: flex-start;
              font-size: 11px;
              line-height: 1.25;
            }
            .ticket-sheet {
              width: 100%;
              max-width: ${printableWidth};
              margin: 0 auto;
              padding: 2mm 1.5mm;
              text-align: left;
            }
            .center { text-align: center; }
            .right { text-align: right; }
            .bold { font-weight: 900; }
            .amount { white-space: nowrap; text-align: right; font-weight: 900; }
            .title { font-size: 14px; font-weight: 900; margin-bottom: 2px; }
            .subtitle { font-size: 10px; font-weight: 900; }
            .divider { border-bottom: 1px dashed #000; margin: 4px 0; width: 100%; }
            .double-divider { border-bottom: 2px solid #000; margin: 4px 0; width: 100%; }
            .row { display: flex; justify-content: space-between; align-items: baseline; gap: 4px; width: 100%; font-size: 10px; font-weight: 900; }
            .total-row { display: flex; justify-content: space-between; align-items: baseline; gap: 4px; width: 100%; font-size: 13px; font-weight: 900; margin: 4px 0; }
          </style>
        </head>
        <body>
          <div class="ticket-sheet">
            ${bodyTicketsHtml}
            <div style="height: 4mm;"></div>
          </div>
        </body>
        </html>
      `;

      iframeDoc.open();
      iframeDoc.write(htmlContent);
      iframeDoc.close();

      await new Promise(resolve => setTimeout(resolve, 60));
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();

      setTimeout(() => {
        try {
          document.body.removeChild(iframe);
        } catch {
          // ignore
        }
      }, 3000);

      return { success: true, message: `Ticket térmico centrado (${config.paperWidth || '58mm'}) enviado al motor de impresión del navegador.` };
    } catch (err: any) {
      return { success: false, message: `Error en impresión de navegador: ${err.message}` };
    }
  },

  getFailedPrints(): { id: string; data: TicketData; timestamp: string }[] {
    if (typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem('el_patron_failed_prints');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const now = Date.now();
      const valid = parsed.filter(item => {
        if (!item || !item.data) return false;
        const time = new Date(item.timestamp).getTime();
        return !isNaN(time) && (now - time) < 24 * 60 * 60 * 1000;
      });
      const capped = valid.slice(-5);
      if (capped.length !== parsed.length) {
        this.saveFailedPrints(capped);
      }
      return capped;
    } catch {
      return [];
    }
  },

  saveFailedPrints(queue: any[]): void {
    if (typeof localStorage === 'undefined') return;
    const capped = Array.isArray(queue) ? queue.slice(-5) : [];
    localStorage.setItem('el_patron_failed_prints', JSON.stringify(capped));
  },

  clearFailedPrints(): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem('el_patron_failed_prints');
  },

  /**
   * Envía a la ticketera física térmica Global TP-POS58-USB.
   * Capa 1: Intenta comunicación directa por Bridge USB (win32print en puerto 8012).
   * Capa 2: Si el bridge no responde, activa la impresión térmica web por navegador en 58 mm.
   */
  async sendToPrinter(
    data: TicketData,
    config: PrinterConfig,
    isRetry: boolean = false
  ): Promise<{
    success: boolean;
    message: string;
    methodUsed: string;
    rawText: string;
  }> {
    if (isPrintingLock) {
      return {
        success: false,
        message: 'Impresión en curso. Espere un instante antes de enviar otro ticket.',
        methodUsed: 'DebounceGuard',
        rawText: ''
      };
    }
    isPrintingLock = true;

    try {
      // Garantizar que en caja siempre se impriman al menos 2 copias (Cliente + Dueño) salvo configuración superior
      const effectiveCopies = (!config.copies || Number(config.copies) < 2) ? 2 : Number(config.copies);
      const effectiveConfig: PrinterConfig = { ...config, copies: effectiveCopies };
      const rawText = this.generateEscPosText(data, effectiveConfig);

      // 1. Intentar Puente USB Local solo si está en línea (verificación ultra rápida con caché)
      const isBridgeOnline = await isBridgeOnlineFast();
      if (isBridgeOnline) {
        try {
          const controller = new AbortController();
          const id = setTimeout(() => controller.abort(), 1200);

          // Si se solicitan 2 copias (1 Cliente + 1 Dueño), despachamos dos trabajos físicos discretos
          // para que el cabezal de 58 mm corte/avance cada uno por separado y no se superpongan
          if (effectiveConfig.copies === 2) {
            const rawCliente = this.generateSingleTicketEscPos(data, effectiveConfig, 'cliente', effectiveConfig.openDrawer);
            const rawDueno = this.generateSingleTicketEscPos(data, effectiveConfig, 'dueno', false);

            const resp1 = await fetch('http://127.0.0.1:8012/print', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ rawText: rawCliente, config: effectiveConfig }),
              signal: controller.signal
            });

            if (resp1.ok) {
              // Breve pausa para que el cabezal térmico de 58 mm finalice el avance del primer ticket antes de enviar el segundo
              await new Promise(r => setTimeout(r, 200));

              await fetch('http://127.0.0.1:8012/print', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ rawText: rawDueno, config: { ...effectiveConfig, openDrawer: false } }),
                signal: controller.signal
              });

              clearTimeout(id);
              return {
                success: true,
                message: `2 tickets emitidos con éxito (1 Original Cliente + 1 Duplicado Dueño) en ${effectiveConfig.printerName}.`,
                methodUsed: 'UsbPrintBridge',
                rawText
              };
            }
          } else {
            const response = await fetch('http://127.0.0.1:8012/print', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ rawText, config: effectiveConfig }),
              signal: controller.signal
            });

            clearTimeout(id);

            if (response.ok) {
              const json = await response.json();
              return {
                success: true,
                message: `Tickets emitidos en impresora térmica USB (${json.printerUsed || effectiveConfig.printerName}).`,
                methodUsed: 'UsbPrintBridge',
                rawText
              };
            }
          }
          clearTimeout(id);
        } catch {
          bridgeOnlineCache = false;
        }
      }

      // 2. Capa 2: Respaldo Térmico de Navegador (58 mm)
      const browserPrintRes = await this.printThermalViaBrowser(data, effectiveConfig);
      if (browserPrintRes.success) {
        return {
          success: true,
          message: `2 tickets enviados a la impresora térmica mediante el navegador (${effectiveConfig.paperWidth || '58mm'}).`,
          methodUsed: 'BrowserThermal58mm',
          rawText
        };
      }

      // 3. Fallback: Registrar en cola de tickets pendientes solo si no es un reintento
      if (!isRetry) {
        const failedItem = {
          id: `print_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          data,
          timestamp: new Date().toISOString()
        };
        const queue = this.getFailedPrints();
        queue.push(failedItem);
        this.saveFailedPrints(queue);
      }

      return {
        success: false,
        message: `No se pudo comunicar con la impresora térmica ni con el navegador. Ticket guardado en cola local.`,
        methodUsed: 'QueueThermalTicket',
        rawText
      };
    } finally {
      setTimeout(() => {
        isPrintingLock = false;
      }, 500);
    }
  },

  async retryFailedPrints(config: PrinterConfig): Promise<{ successCount: number; failedCount: number }> {
    const queue = this.getFailedPrints();
    if (queue.length === 0) return { successCount: 0, failedCount: 0 };

    // Limpiar de inmediato la cola para evitar bucles concurrentes o reentradas masivas
    this.clearFailedPrints();

    let successCount = 0;
    let failedCount = 0;
    const remaining: any[] = [];

    // Por seguridad física en la impresora térmica, procesar únicamente los tickets más recientes (máximo 2)
    const toRetry = queue.slice(-2);

    for (const item of toRetry) {
      // isRetry = true evita que sendToPrinter vuelva a agregar ítems a la cola durante el bucle
      const res = await this.sendToPrinter(item.data, config, true);
      if (res.success) {
        successCount++;
        // Pausa de 800ms entre tickets para que el hardware térmico procese sin atascos
        await new Promise(r => setTimeout(r, 800));
      } else {
        failedCount++;
        remaining.push(item);
      }
    }

    if (remaining.length > 0) {
      this.saveFailedPrints(remaining);
    }

    return { successCount, failedCount };
  },

  /**
   * Genera y envía un ticket de prueba rápido para la Global TP-POS58-USB
   */
  async printTestTicket(config: PrinterConfig): Promise<{ success: boolean; message: string }> {
    const testData: TicketData = {
      nombreComercial: 'El Patron Restaurante',
      razonSocial: 'El Patron S.R.L.',
      cuit: '30-71829340-9',
      direccion: 'Ruta 148 Km 9.5',
      telefono: '+54 9 3584 37-3711',
      email: 'contacto@elpatron.com.ar',
      nroComprobante: 'TEST-58MM-001',
      idPedido: 9999,
      mesa: 'TEST 1',
      mozo: 'Sistema',
      cajero: 'Admin',
      fechaHora: new Date().toLocaleDateString('es-AR') + ' ' + new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      items: [
        { cantidad: 1, descripcion: 'Prueba Cabezal Termico 58mm', precio_unitario: 100, subtotal: 100 },
        { cantidad: 2, descripcion: 'Empanadas de Carne a Cuchillo', precio_unitario: 4500, subtotal: 9000 },
        { cantidad: 1, descripcion: 'Ojo de bife al aligot', precio_unitario: 38600, subtotal: 38600 }
      ],
      subtotal: 47700,
      descuento: 0,
      propina: 0,
      iva: 0,
      total: 47700,
      metodosPago: [{ metodo: 'efectivo', monto: 47700 }],
      vuelto: 0,
      tipoComprobante: 'ticket_consumo',
      mensajePie: 'IMPRESORA GLOBAL TP-POS58-USB OK'
    };

    return await this.sendToPrinter(testData, config);
  }
};

import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { TicketData, TicketItem } from '../types';

let logoDataUrlCache: string | null | undefined;

const BRAND = {
  brown: [98, 74, 62] as const,
  dark: [35, 31, 28] as const,
  cream: [245, 241, 233] as const,
  muted: [120, 113, 108] as const,
  line: [219, 213, 204] as const
};

const money = (value: number) => `$${Number(value || 0).toLocaleString('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})}`;

const itemUnit = (item: TicketItem) => item.precio_unitario ?? item.precioUnitario ?? 0;

const loadLogoDataUrl = async () => {
  if (logoDataUrlCache !== undefined) return logoDataUrlCache;

  try {
    if (typeof window !== 'undefined') {
      const customLogo = localStorage.getItem('el_potro_custom_logo');
      if (customLogo) {
        logoDataUrlCache = customLogo;
        return logoDataUrlCache;
      }
    }

    const response = await fetch('/logo-el-patron.jpeg?v=5');
    const blob = await response.blob();
    logoDataUrlCache = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch (err) {
    console.warn('No se pudo cargar el logo para PDF:', err);
    logoDataUrlCache = null;
  }

  return logoDataUrlCache;
};

const loadQrDataUrl = async (qrDataText: string | undefined): Promise<string | null> => {
  if (!qrDataText) return null;
  try {
    let qrUrl = qrDataText;
    if (qrDataText.startsWith('{')) {
      try {
        const base64 = btoa(unescape(encodeURIComponent(qrDataText)));
        qrUrl = `https://www.afip.gob.ar/fe/qr/?p=${base64}`;
      } catch (e) {
        console.warn('Error converting QR JSON to Base64:', e);
      }
    }
    return await QRCode.toDataURL(qrUrl, { errorCorrectionLevel: 'M', margin: 1, width: 256 });
  } catch (err) {
    console.warn('No se pudo obtener el QR de AFIP/ARCA, usando fallback:', err);
    return null;
  }
};

const addLogo = (doc: jsPDF, logo: string | null, x: number, y: number, size: number) => {
  if (!logo) return;
  try {
    const isPng = logo.includes('iVBORw');
    const format = isPng ? 'PNG' : 'JPEG';
    doc.addImage(logo, format, x, y, size, size);
  } catch (err) {
    console.warn('No se pudo insertar el logo en PDF:', err);
  }
};

const sanitizeFile = (value: string) => value.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_');

const fiscalNumberParts = (data: TicketData) => {
  const match = data.nroComprobante.match(/-(\d{1,5})-(\d{1,8})$/);
  return {
    pointOfSale: data.puntoVenta ?? (match ? Number(match[1]) : undefined),
    voucherNumber: data.numeroFiscal ?? (match ? Number(match[2]) : undefined),
  };
};

const formatFiscalDateTime = (value?: string) => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed);
};

const formatCuit = (cuit: string | number | undefined) => {
  if (!cuit) return '-';
  const clean = String(cuit).replace(/\D/g, '');
  if (clean.length === 11) {
    return `${clean.slice(0, 2)}-${clean.slice(2, 10)}-${clean.slice(10)}`;
  }
  return clean;
};

const formatArcaDate = (value?: string) => {
  if (!value) return '-';
  if (/^\d{8}$/.test(value)) {
    return `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
  }
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed);
  }
  return value;
};

export const validateFiscalTicketData = (data: TicketData) => {
  const { pointOfSale, voucherNumber } = fiscalNumberParts(data);
  const cleanCae = (data.cae || '').replace(/\D/g, '');
  if (!/^\d{14}$/.test(cleanCae)) throw new Error('La factura fiscal no tiene un CAE valido de ARCA.');
  const cleanVto = (data.vto || '').replace(/\D/g, '');
  if (!/^\d{8}$/.test(cleanVto)) throw new Error('La factura fiscal no tiene vencimiento de CAE valido.');
  if (!data.qrData) throw new Error('La factura fiscal no tiene el QR obligatorio de ARCA.');
  if (!pointOfSale || !voucherNumber) throw new Error('La factura fiscal no tiene punto de venta y numero ARCA validos.');
  if (!data.items.length) throw new Error('La factura fiscal debe conservar al menos un item.');
  const itemsTotal = Number(data.items.reduce((sum, item) => sum + Number(item.subtotal || 0), 0).toFixed(2));
  if (Math.abs(itemsTotal - Number(data.total.toFixed(2))) > 0.02) {
    throw new Error('El detalle de la factura no coincide con el total autorizado.');
  }
  return { pointOfSale, voucherNumber };
};

export const fiscalReceiverView = (data: Pick<TicketData, 'clienteNombre' | 'clienteCuit' | 'clienteDocumentoTipo'>) => {
  const isFinalConsumer = data.clienteDocumentoTipo === 'Consumidor Final' || !data.clienteCuit?.trim();
  const fallbackName = data.clienteCuit?.trim() ? `Titular CUIT ${data.clienteCuit.trim()}` : 'Cliente';
  return {
    isFinalConsumer,
    name: isFinalConsumer ? 'A CONSUMIDOR FINAL' : (data.clienteNombre && data.clienteNombre !== 'Consumidor Final' ? data.clienteNombre : fallbackName),
    documentLabel: isFinalConsumer ? 'Documento' : (data.clienteDocumentoTipo || 'CUIT/DNI'),
    documentNumber: data.clienteCuit?.trim() || 'No requerido',
  };
};

const buildQrDataFallback = (data: TicketData): string => {
  const cleanCuit = data.cuit.replace(/\D/g, '');
  const { pointOfSale, voucherNumber } = fiscalNumberParts(data);
  const compType = data.tipoComprobante as string;
  const isCreditNote = compType.includes('nota_credito');
  const tipoCmp = compType === 'factura_a' ? 1 : isCreditNote ? 13 : (compType === 'factura_c' ? 11 : 6);
  const ptoVta = pointOfSale ?? data.puntoVenta ?? 2;
  const nroCmp = voucherNumber ?? data.numeroFiscal ?? 1;
  const rawDate = data.fechaEmision || data.fechaHora || '';
  let fecha = rawDate.slice(0, 10);
  if (/^\d{2}\/\d{2}\/\d{4}/.test(rawDate)) {
    const parts = rawDate.split('/');
    fecha = `${parts[2]}-${parts[1]}-${parts[0]}`;
  }

  const receiverDocType = data.clienteDocumentoTipo === 'CUIT' ? 80 : data.clienteDocumentoTipo === 'DNI' ? 96 : 99;
  const receiverDocNum = data.clienteCuit ? Number(data.clienteCuit.replace(/\D/g, '')) : undefined;

  const qrObj: Record<string, any> = {
    ver: 1,
    fecha: fecha || new Date().toISOString().slice(0, 10),
    cuit: Number(cleanCuit) || 27426946136,
    ptoVta: Number(ptoVta),
    tipoCmp: Number(tipoCmp),
    nroCmp: Number(nroCmp),
    importe: Number(data.total),
    moneda: 'PES',
    ctz: 1,
    tipoCodAut: 'E',
    codAut: Number(data.cae?.replace(/\D/g, '')) || 0
  };
  if (receiverDocNum) {
    qrObj.tipoDocRec = receiverDocType;
    qrObj.nroDocRec = receiverDocNum;
  }
  return JSON.stringify(qrObj);
};

export const pdfService = {
  async exportToPDF(data: TicketData): Promise<void> {
    const doc = await this.generateTicketPDF(data);
    const filename = data.tipoComprobante.startsWith('factura') || data.tipoComprobante.startsWith('nota_credito')
      ? `${data.tipoComprobante.startsWith('nota_credito') ? 'nota-credito' : 'factura'}-el-patron-${sanitizeFile(data.nroComprobante)}.pdf`
      : `ticket-el-patron-${sanitizeFile(data.nroComprobante || String(data.idPedido))}.pdf`;
    doc.save(filename);
  },

  async generateTicketPDF(data: TicketData): Promise<jsPDF> {
    const logo = await loadLogoDataUrl();
    const isFiscal = data.tipoComprobante.startsWith('factura') || data.tipoComprobante.startsWith('nota_credito');

    const cleanCae = data.cae ? String(data.cae).replace(/\D/g, '') : '';
    const hasCae = cleanCae.length === 14;

    if (hasCae && !data.qrData) {
      data.qrData = buildQrDataFallback(data);
    }

    // Un QR fiscal solo puede generarse para una factura autorizada con CAE/CAEA real.
    const qrImage = isFiscal && hasCae ? await loadQrDataUrl(data.qrData) : null;

    if (isFiscal) {
      if (hasCae) {
        validateFiscalTicketData(data);
        if (!qrImage) throw new Error('No se pudo generar el QR fiscal obligatorio.');
      }
      return this.generateA4Invoice(data, logo, qrImage);
    }

    // Los tickets de Caja son internos, térmicos y nunca reciben CAE ni QR fiscal.
    return this.generateThermalTicket(data, logo);
  },

  generateA4Invoice(data: TicketData, _logo: string | null, qrImage: string | null): jsPDF {
    const doc = new jsPDF('p', 'mm', 'a4');
    const margin = 12;
    const contentWidth = 186; // 210 - 24
    let y = 8;

    // Official Black / Dark Gray colors as specified by AFIP RG 1415
    const black = [0, 0, 0] as const;
    const darkGray = [60, 60, 60] as const;
    const lightGray = [240, 240, 240] as const;

    const compType = data.tipoComprobante as string;
    const letter = compType === 'factura_a' ? 'A' : (compType === 'factura_c' || compType === 'nota_credito_c' ? 'C' : 'B');
    const isCreditNote = compType.includes('nota_credito');
    const codComp = compType === 'factura_a' ? '001' : isCreditNote ? '013' : (compType === 'factura_c' ? '011' : '006');
    const receiver = fiscalReceiverView(data);
    const { pointOfSale, voucherNumber } = fiscalNumberParts(data);
    const ptoVta = String(pointOfSale ?? data.puntoVenta ?? 2).padStart(5, '0');
    const compNro = String(voucherNumber ?? data.numeroFiscal ?? 1).padStart(8, '0');

    // 1. TOP: "ORIGINAL" / "DUPLICADO"
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...black);
    doc.text(data.copia || 'ORIGINAL', 105, y + 2, { align: 'center' });
    y += 4;

    const headerBoxY = y;
    const headerHeight = 42;

    // Outer border of header box
    doc.setDrawColor(...black);
    doc.setLineWidth(0.4);
    doc.rect(margin, headerBoxY, contentWidth, headerHeight);

    // Center Letter Box
    const letterBoxWidth = 14;
    const letterBoxHeight = 14;
    const letterBoxX = 105 - (letterBoxWidth / 2);
    doc.setFillColor(255, 255, 255);
    doc.rect(letterBoxX, headerBoxY, letterBoxWidth, letterBoxHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(...black);
    doc.text(letter, 105, headerBoxY + 8.5, { align: 'center' });

    doc.setFontSize(6.5);
    doc.text(`COD. ${codComp}`, 105, headerBoxY + 12, { align: 'center' });

    // Vertical line dividing left and right below the letter box
    doc.line(105, headerBoxY + letterBoxHeight, 105, headerBoxY + headerHeight);

    // Helper to write field with label bold and value normal
    const writeField = (label: string, value: string, startX: number, curY: number, maxWidth?: number) => {
      doc.setFont('helvetica', 'bold');
      doc.text(label, startX, curY);
      const labelW = doc.getTextWidth(label);
      doc.setFont('helvetica', 'normal');
      if (maxWidth) {
        doc.text(value, startX + labelW + 1.2, curY, { maxWidth });
      } else {
        doc.text(value, startX + labelW + 1.2, curY);
      }
    };

    // --- LEFT SIDE: EMISOR ---
    const leftX = margin + 4;
    let leftY = headerBoxY + 6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(data.razonSocial || data.nombreComercial, leftX, leftY, { maxWidth: 78 });
    leftY += 5;

    if (data.nombreComercial && data.nombreComercial !== data.razonSocial) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...darkGray);
      doc.text(data.nombreComercial, leftX, leftY, { maxWidth: 78 });
      leftY += 4.5;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...black);
    doc.text(`Razón Social: ${data.razonSocial}`, leftX, leftY, { maxWidth: 78 });
    leftY += 4.5;
    doc.text(`Domicilio Comercial: ${data.direccion}`, leftX, leftY, { maxWidth: 78 });
    leftY += 7.5;
    doc.setFont('helvetica', 'bold');
    doc.text(`Condición frente al IVA: ${data.condicionIvaEmisor || (letter === 'C' ? 'Monotributo' : 'Responsable Inscripto')}`, leftX, leftY);

    // --- RIGHT SIDE: COMPROBANTE ---
    const rightX = 118;
    let rightY = headerBoxY + 7;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(...black);
    doc.text(isCreditNote ? 'NOTA DE CRÉDITO' : 'FACTURA', rightX, rightY);
    rightY += 6;

    doc.setFontSize(9);
    doc.text(`Punto de Venta: ${ptoVta}   Comp. Nro: ${compNro}`, rightX, rightY);
    rightY += 5;

    doc.setFontSize(8);
    const emissionFormatted = formatArcaDate(data.fechaEmision || data.fechaHora);
    writeField('Fecha de Emisión: ', emissionFormatted, rightX, rightY);
    rightY += 4.5;
    writeField('CUIT: ', formatCuit(data.cuit), rightX, rightY);
    rightY += 4.5;
    writeField('Ingresos Brutos: ', String(data.ingresosBrutos || 'No informado'), rightX, rightY);
    rightY += 4.5;
    writeField('Fecha de Inicio de Actividades: ', formatArcaDate(data.inicioActividades), rightX, rightY);

    y = headerBoxY + headerHeight + 2;

    // 2. PERIODO FACTURADO BOX
    const periodBoxHeight = 6.5;
    doc.setDrawColor(...black);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentWidth, periodBoxHeight);

    doc.setFontSize(7.5);
    const pDesdeLabel = 'Período Facturado Desde: ';
    doc.setFont('helvetica', 'bold');
    doc.text(pDesdeLabel, margin + 3, y + 4.5);
    let pX = margin + 3 + doc.getTextWidth(pDesdeLabel) + 1;
    doc.setFont('helvetica', 'normal');
    doc.text(emissionFormatted, pX, y + 4.5);

    const pHastaLabel = '   Hasta: ';
    pX += doc.getTextWidth(emissionFormatted);
    doc.setFont('helvetica', 'bold');
    doc.text(pHastaLabel, pX, y + 4.5);
    pX += doc.getTextWidth(pHastaLabel);
    doc.setFont('helvetica', 'normal');
    doc.text(emissionFormatted, pX, y + 4.5);

    const pVtoLabel = 'Fecha de Vto. para el pago: ';
    doc.setFont('helvetica', 'bold');
    doc.text(pVtoLabel, margin + 115, y + 4.5);
    const pVtoX = margin + 115 + doc.getTextWidth(pVtoLabel) + 1.5;
    doc.setFont('helvetica', 'normal');
    doc.text(emissionFormatted, pVtoX, y + 4.5);

    y += periodBoxHeight + 2;

    // 3. DATOS DEL RECEPTOR BOX
    const receiverBoxHeight = 18;
    doc.rect(margin, y, contentWidth, receiverBoxHeight);

    const isCuit = receiver.documentLabel === 'CUIT' || (data.clienteCuit && data.clienteCuit.replace(/\D/g, '').length === 11);
    const docLabel = receiver.documentLabel;
    const docValue = isCuit ? formatCuit(receiver.documentNumber) : receiver.documentNumber;
    const clienteNombre = receiver.name;
    const ivaReceptor = data.condicionIvaReceptor || (receiver.isFinalConsumer ? 'Consumidor Final' : (isCuit ? 'IVA Monotributo' : 'Consumidor Final'));

    let recY = y + 4.8;
    doc.setFontSize(8);
    writeField(`${docLabel}: `, docValue, margin + 3, recY);

    const rightRecX = margin + 78;
    const nombreLabel = 'Apellido y Nombre / Razón Social: ';
    doc.setFont('helvetica', 'bold');
    doc.text(nombreLabel, rightRecX, recY);
    const nombreLabelW = doc.getTextWidth(nombreLabel);
    doc.setFont('helvetica', 'normal');
    doc.text(clienteNombre, rightRecX + nombreLabelW + 1.5, recY, { maxWidth: contentWidth - 78 - nombreLabelW - 5 });

    recY += 4.8;
    writeField('Condición frente al IVA: ', ivaReceptor, margin + 3, recY);

    const domLabel = 'Domicilio Comercial: ';
    doc.setFont('helvetica', 'bold');
    doc.text(domLabel, rightRecX, recY);
    const domLabelW = doc.getTextWidth(domLabel);
    doc.setFont('helvetica', 'normal');
    doc.text(data.clienteDomicilio || '-', rightRecX + domLabelW + 1.5, recY, { maxWidth: contentWidth - 78 - domLabelW - 5 });

    recY += 4.8;
    const medioText = data.metodosPago?.[0]?.metodo || 'Efectivo';
    writeField('Condición de venta: ', medioText.toUpperCase(), margin + 3, recY);

    if (data.comprobanteAsociado) {
      const compAsocLabel = 'Comp. Asociado: ';
      doc.setFont('helvetica', 'bold');
      doc.text(compAsocLabel, rightRecX, recY);
      const compAsocW = doc.getTextWidth(compAsocLabel);
      doc.setFont('helvetica', 'normal');
      doc.text(data.comprobanteAsociado, rightRecX + compAsocW + 1.5, recY);
    }

    y += receiverBoxHeight + 2.5;

    // 4. ITEMS TABLE
    const tableHeaderHeight = 6.5;
    doc.setFillColor(...lightGray);
    doc.rect(margin, y, contentWidth, tableHeaderHeight, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...black);

    // Columns:
    // Col 1: Código (margin to margin + 16, width 16) -> center margin + 8
    // Col 2: Cantidad (margin + 16 to margin + 34, width 18) -> center margin + 25
    // Col 3: Descripción (margin + 34 to margin + 126, width 92) -> left margin + 36, max 88
    // Col 4: Precio Unit. (margin + 126 to margin + 156, width 30) -> right margin + 153
    // Col 5: Subtotal (margin + 156 to margin + 186, width 30) -> right margin + 183

    const c1 = margin + 16;
    const c2 = margin + 34;
    const c3 = margin + 126;
    const c4 = margin + 156;

    doc.text('Código', margin + 8, y + 4.5, { align: 'center' });
    doc.text('Cantidad', margin + 25, y + 4.5, { align: 'center' });
    doc.text('Descripción / Concepto', margin + 36, y + 4.5);
    doc.text('Precio Unit.', margin + 153, y + 4.5, { align: 'right' });
    doc.text('Subtotal', margin + 183, y + 4.5, { align: 'right' });

    // Column separators in header
    doc.line(c1, y, c1, y + tableHeaderHeight);
    doc.line(c2, y, c2, y + tableHeaderHeight);
    doc.line(c3, y, c3, y + tableHeaderHeight);
    doc.line(c4, y, c4, y + tableHeaderHeight);

    y += tableHeaderHeight;

    // Table rows
    let pageTableStartY = y - tableHeaderHeight;
    const maxDescWidth = 88;

    data.items.forEach((item, index) => {
      const itemCode = String(index + 1).padStart(3, '0');
      const rawDesc = String(item.descripcion || '-').trim();
      const unitPrice = itemUnit(item) || (item.cantidad ? (item.subtotal / item.cantidad) : item.subtotal);

      const descLines: string[] = doc.splitTextToSize(rawDesc, maxDescWidth);
      const numLines = Math.max(1, descLines.length);
      const lineHeight = 3.8;
      const rowPadding = 3.2;
      const rowHeight = Math.max(6.5, numLines * lineHeight + rowPadding);

      if (y + rowHeight > 235) {
        // Close table on current page
        doc.rect(margin, pageTableStartY, contentWidth, y - pageTableStartY);
        doc.line(c1, pageTableStartY, c1, y);
        doc.line(c2, pageTableStartY, c2, y);
        doc.line(c3, pageTableStartY, c3, y);
        doc.line(c4, pageTableStartY, c4, y);

        doc.addPage();
        y = 14;

        // Repeat header
        doc.setFillColor(...lightGray);
        doc.rect(margin, y, contentWidth, tableHeaderHeight, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...black);

        doc.text('Código', margin + 8, y + 4.5, { align: 'center' });
        doc.text('Cantidad', margin + 25, y + 4.5, { align: 'center' });
        doc.text('Descripción / Concepto', margin + 36, y + 4.5);
        doc.text('Precio Unit.', margin + 153, y + 4.5, { align: 'right' });
        doc.text('Subtotal', margin + 183, y + 4.5, { align: 'right' });

        doc.line(c1, y, c1, y + tableHeaderHeight);
        doc.line(c2, y, c2, y + tableHeaderHeight);
        doc.line(c3, y, c3, y + tableHeaderHeight);
        doc.line(c4, y, c4, y + tableHeaderHeight);

        y += tableHeaderHeight;
        pageTableStartY = y - tableHeaderHeight;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...black);

      const textY = y + 4.3;
      doc.text(itemCode, margin + 8, textY, { align: 'center' });
      doc.text(String(item.cantidad), margin + 25, textY, { align: 'center' });
      doc.text(descLines, margin + 36, textY);
      doc.text(money(unitPrice), margin + 153, textY, { align: 'right' });
      doc.text(money(item.subtotal), margin + 183, textY, { align: 'right' });

      // Light horizontal divider between rows
      doc.setDrawColor(225, 225, 225);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowHeight, margin + contentWidth, y + rowHeight);
      doc.setDrawColor(...black);
      doc.setLineWidth(0.3);

      y += rowHeight;
    });

    // Close final table borders and vertical dividers
    doc.rect(margin, pageTableStartY, contentWidth, y - pageTableStartY);
    doc.line(c1, pageTableStartY, c1, y);
    doc.line(c2, pageTableStartY, c2, y);
    doc.line(c3, pageTableStartY, c3, y);
    doc.line(c4, pageTableStartY, c4, y);

    y += 2.5;

    const totalsBoxHeight = 19;
    const fiscalBoxHeight = data.cae ? 28 : 18;
    if (y + totalsBoxHeight + 3 + fiscalBoxHeight > 285) {
      doc.addPage();
      y = 14;
    }

    // 5. TOTALS SECTION
    doc.rect(margin, y, contentWidth, totalsBoxHeight);

    const totRightLabelX = margin + 144;
    const totRightValX = margin + 183;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(letter === 'C' ? 'Subtotal:' : 'Subtotal Neto:', totRightLabelX, y + 5.2, { align: 'right' });
    doc.text(money(data.subtotal), totRightValX, y + 5.2, { align: 'right' });

    doc.text('Importe Otros Tributos:', totRightLabelX, y + 10, { align: 'right' });
    doc.text(money(0), totRightValX, y + 10, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Importe Total:', totRightLabelX, y + 15.8, { align: 'right' });
    doc.text(money(data.total), totRightValX, y + 15.8, { align: 'right' });

    y += totalsBoxHeight + 3;

    // 6. OFFICIAL ARCA FISCAL FOOTER BOX
    if (data.cae) {
      doc.rect(margin, y, contentWidth, fiscalBoxHeight);

      if (qrImage) {
        try {
          doc.addImage(qrImage, 'PNG', margin + 3, y + 2.5, 23, 23);
        } catch (err) {
          console.warn('No se pudo insertar el QR fiscal en el PDF:', err);
        }
      }

      // Official ARCA logo text next to QR
      const arcaBrandX = margin + 28;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.setTextColor(15, 23, 42);
      doc.text('ARCA', arcaBrandX, y + 8);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(70, 70, 70);
      doc.text('Agencia de Recaudación y Control Aduanero', arcaBrandX, y + 11.5);

      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.5);
      doc.setTextColor(50, 50, 50);
      doc.text('Comprobante Autorizado', arcaBrandX, y + 17.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      doc.setTextColor(110, 110, 110);
      doc.text('Esta Administración Federal no se responsabiliza por los datos ingresados en el comprobante.', arcaBrandX, y + 22.5);

      // Right side: CAE and Vto CAE in official format
      const caeLabelX = margin + 110;
      const caeVtoY = y + 9;

      doc.setFontSize(10);
      doc.setTextColor(...black);
      writeField('CAE Nº: ', String(data.cae || '-'), caeLabelX, caeVtoY);

      doc.setFontSize(9);
      writeField('Fecha de Vto. de CAE: ', formatArcaDate(data.vto), caeLabelX, caeVtoY + 6.5);
    } else {
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(190, 24, 24);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, y, contentWidth, fiscalBoxHeight, 2, 2, 'FD');
      doc.setTextColor(190, 24, 24);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text('DOCUMENTO X - NO VALIDO COMO FACTURA', margin + 6, y + 7);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text('Documento interno sin autorización ni CAE de ARCA.', margin + 6, y + 13);
    }

    // Page numbering
    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p += 1) {
      doc.setPage(p);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...black);
      if (p === totalPages) {
        doc.text(`Pág. ${p} / ${totalPages}`, margin + contentWidth - 4, y + fiscalBoxHeight - 3, { align: 'right' });
      } else {
        doc.text(`Pág. ${p} / ${totalPages}`, margin + contentWidth - 4, 288, { align: 'right' });
      }
    }

    return doc;
  },

  generateThermalTicket(data: TicketData, logo: string | null): jsPDF {
    const rawConfig = typeof window !== 'undefined' ? localStorage.getItem('el_patron_printer_config') : null;
    let is58 = true;
    if (rawConfig) {
      try {
        const parsed = JSON.parse(rawConfig);
        if (parsed.paperWidth === '80mm') {
          is58 = false;
        }
      } catch (e) {
        // ignore
      }
    }

    const pageWidth = is58 ? 58 : 80;
    const margin = is58 ? 3 : 5;
    const rightAlignX = pageWidth - margin;
    const centerAlignX = pageWidth / 2;
    const wrapWidth = pageWidth - (margin * 2);

    // Dummy document to calculate dimensions precisely
    const dummy = new jsPDF('p', 'mm', [pageWidth, 300]);
    dummy.setFont('helvetica', 'bold');
    dummy.setFontSize(7.5);
    const wrappedRows = data.items.map(item => {
      const lines = dummy.splitTextToSize(item.descripcion, wrapWidth - 2) as string[];
      return lines.length;
    });

    const ticketHeight = Math.max(
      is58 ? 160 : 165,
      135 + (logo ? 24 : 0) + wrappedRows.reduce((sum, linesCount) => sum + linesCount * 3.8 + 8, 0) +
      data.metodosPago.length * 5,
    );

    const doc = new jsPDF('p', 'mm', [pageWidth, ticketHeight]);
    let y = 6;

    const center = (text: string, size = 8, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      const lines = String(text).split('\n');
      lines.forEach(lineText => {
        const wrapped = doc.splitTextToSize(lineText, wrapWidth) as string[];
        wrapped.forEach(wLine => {
          doc.text(wLine, centerAlignX, y, { align: 'center' });
          y += size * 0.45 + 1.2;
        });
      });
    };

    const line = (offset = 0) => {
      doc.setDrawColor(...BRAND.line);
      doc.setLineWidth(0.15);
      doc.line(margin, y + offset, rightAlignX, y + offset);
      y += 3;
    };

    if (logo) {
      const logoX = centerAlignX - 11;
      addLogo(doc, logo, logoX, y, 22);
      y += 24;
    } else {
      y += 2;
    }

    center(data.nombreComercial.toUpperCase(), 11, true);
    center('TICKET DE CONSUMO', 8, true);
    center('DOCUMENTO NO VALIDO COMO FACTURA', 6.5, false);
    y += 1.5;

    // El ticket interno de Caja no es un comprobante fiscal: no debe exponer
    // razon social, CUIT ni datos personales/fiscales del titular. Esos datos
    // se imprimen exclusivamente en generateA4Invoice para facturas reales.
    doc.setTextColor(...BRAND.dark);
    line();

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(`TICKET Nº: ${data.nroComprobante}`, centerAlignX, y, { align: 'center' });
    y += 4;
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...BRAND.muted);
    doc.text(`Fecha: ${data.fechaHora}`, centerAlignX, y, { align: 'center' });
    y += 4;
    doc.text(`Mesa: ${data.mesa.toUpperCase()}`, margin, y);
    doc.text(`Mozo: ${data.mozo}`, rightAlignX, y, { align: 'right' });
    y += 4;
    doc.text(`Cajero: ${data.cajero}`, margin, y);
    doc.text(`Pedido ID: EP-${data.idPedido}`, rightAlignX, y, { align: 'right' });
    y += 4.5;
    line();

    // Table Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...BRAND.dark);
    doc.text('Cant.  Producto', margin, y);
    doc.text('Importe', rightAlignX, y, { align: 'right' });
    y += 3.5;
    line(-1);

    // Items list
    doc.setFont('helvetica', 'normal');
    data.items.forEach((item) => {
      const { descripcion, cantidad, subtotal } = item;
      const unitPrice = itemUnit(item);
      
      // Draw product name
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...BRAND.dark);
      
      const itemWrapWidth = wrapWidth - 2;
      const lines = doc.splitTextToSize(descripcion, itemWrapWidth) as string[];
      lines.forEach((text, index) => {
        doc.text(text, margin, y + index * 3.8);
      });
      y += (lines.length - 1) * 3.8;

      // Draw quantity and price details
      y += 3.8;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...BRAND.muted);
      
      const priceStr = `   ${cantidad} x ${money(unitPrice)}`;
      doc.text(priceStr, margin, y);
      
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...BRAND.dark);
      doc.text(money(subtotal), rightAlignX, y, { align: 'right' });
      
      y += 5;
    });

    y += 1;
    line();

    const sum = (label: string, value: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(bold ? 8.5 : 7);
      doc.setTextColor(bold ? BRAND.brown[0] : BRAND.dark[0], bold ? BRAND.brown[1] : BRAND.dark[1], bold ? BRAND.brown[2] : BRAND.dark[2]);
      doc.text(label, margin, y);
      doc.text(value, rightAlignX, y, { align: 'right' });
      y += bold ? 5.5 : 4.5;
    };

    sum('Subtotal Neto:', money(data.subtotal));
    if (data.descuento > 0) sum('Bonificación:', `-${money(data.descuento)}`);
    if (data.propina > 0) sum('Propina Sugerida:', money(data.propina));
    y += 1;
    doc.setDrawColor(...BRAND.brown);
    doc.setLineWidth(0.4);
    doc.line(margin, y, rightAlignX, y);
    y += 4.5;
    
    sum('TOTAL GENERAL:', money(data.total), true);
    
    y += 1;
    doc.setDrawColor(...BRAND.brown);
    doc.setLineWidth(0.4);
    doc.line(margin, y, rightAlignX, y);
    y += 5;

    doc.setTextColor(...BRAND.dark);
    center('MEDIOS DE PAGO', 7, true);
    y += 1;
    
    data.metodosPago.forEach(mp => {
      sum(`  ${mp.metodo.toUpperCase()}:`, money(mp.monto));
    });
    if (data.vuelto > 0) {
      sum('  Vuelto Efectivo:', money(data.vuelto));
    }

    y += 2;
    line();

    if (data.mensajePie && data.mensajePie.toLowerCase() !== 'gracias por su visita.') {
      center(data.mensajePie, 7);
    }
    center('El Patron Restaurante', 7.5, true);
    center('¡Muchas gracias por su visita!', 6.5);

    return doc;
  },

  async exportShiftClosePDF(data: any): Promise<void> {
    const doc = new jsPDF('p', 'mm', 'a4');
    const margin = 14;
    let y = 14;

    const isReporteX = !data.fecha_cierre || data.fecha_cierre.toLowerCase().includes('curso');

    let nombreFantasia = 'El Patrón';
    let direccion = 'Fotheringham 33, Rio Cuarto, Córdoba';
    let telefono = '+54 9 3584 37-3711';
    let email = 'elpatronrc01@gmail.com';
    try {
      const saved = localStorage.getItem('el_patron_restaurante_info');
      if (saved) {
        const parsed = JSON.parse(saved);
        nombreFantasia = parsed.nombreComercial || nombreFantasia;
        direccion = parsed.direccion || direccion;
        telefono = parsed.telefono || telefono;
        email = parsed.email || email;
      }
    } catch (e) {}

    // Top Accent Line
    doc.setFillColor(...BRAND.brown);
    doc.rect(margin, y, 182, 1.5, 'F');
    y += 4;

    // Header Content
    const logo = await loadLogoDataUrl();
    if (logo) {
      addLogo(doc, logo, margin, y, 22);
    }
    
    const detailsX = logo ? margin + 26 : margin;

    doc.setTextColor(...BRAND.brown);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    const titleText = isReporteX 
      ? `${nombreFantasia.toUpperCase()} - REPORTE PARCIAL (X)` 
      : `${nombreFantasia.toUpperCase()} - CIERRE DE CAJA (Z)`;
    doc.text(titleText, detailsX, y + 5);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...BRAND.dark);
    doc.text(isReporteX ? 'ARQUEO PARCIAL DE CONTROL EN TURNO' : 'REPORTE CONTROL DE JORNADA FISCAL GASTRO', detailsX, y + 10);
    doc.setTextColor(...BRAND.muted);
    doc.text(`Generado: ${new Date().toLocaleDateString('es-AR')} ${new Date().toLocaleTimeString('es-AR')}`, detailsX, y + 14);
    doc.text(`${direccion} | Tel: ${telefono}`, detailsX, y + 18);

    // Decorative Type Indicator
    doc.setFillColor(...BRAND.cream);
    doc.rect(margin + 152, y, 30, 20, 'F');
    doc.setDrawColor(...BRAND.brown);
    doc.setLineWidth(0.3);
    doc.rect(margin + 152, y, 30, 20, 'D');

    doc.setTextColor(...BRAND.brown);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(isReporteX ? 'X' : 'Z', margin + 167, y + 12, { align: 'center' });
    doc.setTextColor(...BRAND.dark);
    doc.setFontSize(6.5);
    doc.text(isReporteX ? 'PARCIAL' : 'FISCAL', margin + 167, y + 17, { align: 'center' });

    y += 26;
    doc.setDrawColor(...BRAND.line);
    doc.setLineWidth(0.2);
    doc.line(margin, y, margin + 182, y);
    y += 6;

    // Cajero info table
    doc.setTextColor(...BRAND.dark);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('DATOS DE LA SESIÓN DE CAJA', margin, y);
    y += 5;
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...BRAND.muted);
    doc.text(`Responsable Cajero: ${data?.usuario_cajero || 'Cajero'}`, margin, y);
    doc.text(`ID Sesión: ${data.id_cierre}`, margin + 95, y);
    y += 4.5;
    doc.text(`Apertura Turno: ${data.fecha_apertura}`, margin, y);
    doc.text(`Cierre Turno: ${data.fecha_cierre || 'En curso (Reporte X)'}`, margin + 95, y);
    y += 8;

    // Balance summary
    const movimientos = data.movimientos_manuales || [];
    const sumIngresos = movimientos.filter((m: any) => m.tipo === 'ingreso').reduce((s: number, m: any) => s + m.monto, 0);
    const sumEgresos = movimientos.filter((m: any) => m.tipo === 'egreso').reduce((s: number, m: any) => s + m.monto, 0);
    const esperado = data.monto_apertura + data.monto_ventas + sumIngresos - sumEgresos;

    // Conciliación Box
    doc.setFillColor(...BRAND.cream);
    doc.setDrawColor(...BRAND.line);
    doc.setLineWidth(0.2);
    doc.rect(margin, y, 182, 42, 'FD');
    
    doc.setTextColor(...BRAND.brown);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('CONCILIACIÓN Y ARQUEO DE VALORES', margin + 4, y + 6);

    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...BRAND.dark);
    doc.text(`(+) Saldo Inicial Apertura Caja:`, margin + 4, y + 13);
    doc.text(`${money(data.monto_apertura)}`, margin + 178, y + 13, { align: 'right' });

    doc.text(`(+) Ventas Registradas en Turno:`, margin + 4, y + 19);
    doc.text(`${money(data.monto_ventas)}`, margin + 178, y + 19, { align: 'right' });

    doc.text(`(+) Ingresos Manuales (Caja Chica):`, margin + 4, y + 25);
    doc.text(`${money(sumIngresos)}`, margin + 178, y + 25, { align: 'right' });

    doc.text(`(-) Egresos Manuales (Caja Chica):`, margin + 4, y + 31);
    doc.text(`-${money(sumEgresos)}`, margin + 178, y + 31, { align: 'right' });

    doc.setDrawColor(...BRAND.line);
    doc.line(margin + 4, y + 34, margin + 178, y + 34);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...BRAND.brown);
    doc.text(`(=) Saldo Teórico Esperado:`, margin + 4, y + 39);
    doc.text(`${money(esperado)}`, margin + 178, y + 39, { align: 'right' });

    y += 46;

    // Real cash count
    doc.setFillColor(250, 248, 245);
    doc.setDrawColor(...BRAND.line);
    doc.rect(margin, y, 182, 16, 'FD');
    
    doc.setTextColor(...BRAND.dark);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(isReporteX ? `(=) Saldo Estimado Físico:` : `(=) Arqueo Físico Declarado:`, margin + 4, y + 6);
    doc.text(`${money(data.monto_real || esperado)}`, margin + 178, y + 6, { align: 'right' });

    const diff = isReporteX ? 0 : (data.diferencia ?? 0);
    const hasDiffErr = diff !== 0;
    if (hasDiffErr) {
      doc.setTextColor(190, 24, 24); // Red warning color
    } else {
      doc.setTextColor(21, 128, 61); // Green success color
    }
    doc.text(`(±) Diferencia Conciliación de Caja:`, margin + 4, y + 12);
    doc.text(`${diff > 0 ? '+' : ''}${money(diff)}`, margin + 178, y + 12, { align: 'right' });

    y += 22;

    // Petty Cash movements section
    if (movimientos.length > 0) {
      doc.setTextColor(...BRAND.dark);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Detalle de Movimientos de Caja Chica', margin, y);
      y += 5;

      doc.setFillColor(...BRAND.brown);
      doc.rect(margin, y, 182, 7, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8);
      doc.text('Fecha/Hora', margin + 4, y + 4.8);
      doc.text('Concepto / Descripción', margin + 45, y + 4.8);
      doc.text('Tipo', margin + 130, y + 4.8);
      doc.text('Monto ($)', margin + 178, y + 4.8, { align: 'right' });
      y += 12;

      doc.setTextColor(...BRAND.dark);
      doc.setFont('helvetica', 'normal');
      movimientos.forEach((m: any, idx: number) => {
        const rowHeight = 7;
        if (y > 270) {
          doc.addPage();
          y = 14;
          doc.setFillColor(...BRAND.brown);
          doc.rect(margin, y, 182, 7, 'F');
          doc.setTextColor(255, 255, 255);
          doc.setFontSize(8);
          doc.text('Fecha/Hora', margin + 4, y + 4.8);
          doc.text('Concepto / Descripción', margin + 45, y + 4.8);
          doc.text('Tipo', margin + 130, y + 4.8);
          doc.text('Monto ($)', margin + 178, y + 4.8, { align: 'right' });
          y += 12;
          doc.setTextColor(...BRAND.dark);
          doc.setFont('helvetica', 'normal');
        }
        
        if (idx % 2 === 1) {
          doc.setFillColor(250, 248, 245);
          doc.rect(margin, y - 5, 182, rowHeight, 'F');
        }
        
        doc.setDrawColor(...BRAND.line);
        doc.setLineWidth(0.1);
        doc.line(margin, y + rowHeight - 5, margin + 182, y + rowHeight - 5);

        const timeStr = new Date(m.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) + ' hs';
        doc.text(timeStr, margin + 4, y);
        doc.text(m.concepto.slice(0, 45), margin + 45, y);
        doc.text(m.tipo.toUpperCase(), margin + 130, y);
        doc.text(money(m.monto), margin + 178, y, { align: 'right' });
        y += rowHeight;
      });
      y += 6;
    }

    // Payment details if registers are present
    if (data.registros_totales) {
      if (y > 240) {
        doc.addPage();
        y = 14;
      }
      doc.setTextColor(...BRAND.dark);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Desglose de Ventas por Medio de Pago', margin, y);
      y += 5;

      doc.setFillColor(...BRAND.brown);
      doc.rect(margin, y, 182, 7, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8);
      doc.text('Medio de Pago', margin + 4, y + 4.8);
      doc.text('Total Acumulado ($)', margin + 178, y + 4.8, { align: 'right' });
      y += 12;

      doc.setTextColor(...BRAND.dark);
      doc.setFont('helvetica', 'normal');
      const medios = [
        { key: 'efectivo', label: 'Efectivo' },
        { key: 'debito', label: 'Tarjeta de Débito' },
        { key: 'credito', label: 'Tarjeta de Crédito' },
        { key: 'transferencia', label: 'Transferencia Bancaria' },
        { key: 'mercadopago', label: 'MercadoPago QR' }
      ];

      medios.forEach((m, idx) => {
        const val = (data.registros_totales as any)[m.key] || 0;
        const rowHeight = 7;
        if (y > 270) {
          doc.addPage();
          y = 14;
          doc.setFillColor(...BRAND.brown);
          doc.rect(margin, y, 182, 7, 'F');
          doc.setTextColor(255, 255, 255);
          doc.setFontSize(8);
          doc.text('Medio de Pago', margin + 4, y + 4.8);
          doc.text('Total Acumulado ($)', margin + 178, y + 4.8, { align: 'right' });
          y += 12;
          doc.setTextColor(...BRAND.dark);
          doc.setFont('helvetica', 'normal');
        }
        
        if (idx % 2 === 1) {
          doc.setFillColor(250, 248, 245);
          doc.rect(margin, y - 5, 182, rowHeight, 'F');
        }
        
        doc.setDrawColor(...BRAND.line);
        doc.setLineWidth(0.1);
        doc.line(margin, y + rowHeight - 5, margin + 182, y + rowHeight - 5);

        doc.text(m.label, margin + 4, y);
        doc.text(money(val), margin + 178, y, { align: 'right' });
        y += rowHeight;
      });
      y += 6;
    }

    // Resumen de Artículos / Comidas Vendidas
    if (data.desglose_productos && data.desglose_productos.length > 0) {
      if (y > 220) {
        doc.addPage();
        y = 14;
      }
      doc.setTextColor(...BRAND.dark);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text('Resumen de Artículos / Comidas Vendidas', margin, y);
      y += 5;

      doc.setFillColor(...BRAND.brown);
      doc.rect(margin, y, 182, 7, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(8);
      doc.text('Artículo / Producto', margin + 4, y + 4.8);
      doc.text('Cant.', margin + 130, y + 4.8, { align: 'right' });
      doc.text('Total Acumulado ($)', margin + 178, y + 4.8, { align: 'right' });
      y += 12;

      doc.setTextColor(...BRAND.dark);
      doc.setFont('helvetica', 'normal');
      data.desglose_productos.forEach((item: any, idx: number) => {
        const rowHeight = 7;
        if (y > 270) {
          doc.addPage();
          y = 14;
          doc.setFillColor(...BRAND.brown);
          doc.rect(margin, y, 182, 7, 'F');
          doc.setTextColor(255, 255, 255);
          doc.setFontSize(8);
          doc.text('Artículo / Producto', margin + 4, y + 4.8);
          doc.text('Cant.', margin + 130, y + 4.8, { align: 'right' });
          doc.text('Total Acumulado ($)', margin + 178, y + 4.8, { align: 'right' });
          y += 12;
          doc.setTextColor(...BRAND.dark);
          doc.setFont('helvetica', 'normal');
        }
        
        if (idx % 2 === 1) {
          doc.setFillColor(250, 248, 245);
          doc.rect(margin, y - 5, 182, rowHeight, 'F');
        }
        
        doc.setDrawColor(...BRAND.line);
        doc.setLineWidth(0.1);
        doc.line(margin, y + rowHeight - 5, margin + 182, y + rowHeight - 5);

        doc.text(String(item.nombre).slice(0, 50), margin + 4, y);
        doc.text(String(item.cantidad), margin + 130, y, { align: 'right' });
        doc.text(money(item.total), margin + 178, y, { align: 'right' });
        y += rowHeight;
      });
      y += 6;
    }

    // Observations
    if (y > 220) {
      doc.addPage();
      y = 14;
    }
    
    doc.setTextColor(...BRAND.dark);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('OBSERVACIONES DE CIERRE', margin, y);
    y += 5;
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...BRAND.muted);
    const obsText = data.observaciones || 'Sin observaciones asentadas.';
    const splitObs = doc.splitTextToSize(obsText, 180);
    doc.text(splitObs, margin, y);
    
    y += (splitObs.length * 4) + 18;

    // Signature Lines
    if (y > 260) {
      doc.addPage();
      y = 30;
    }
    
    doc.setDrawColor(...BRAND.line);
    doc.setLineWidth(0.25);
    doc.line(margin + 10, y, margin + 70, y);
    doc.line(margin + 110, y, margin + 170, y);
    y += 4.5;
    
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...BRAND.dark);
    doc.text(isReporteX ? 'Firma Supervisor Turno' : 'Firma Cajero Responsable', margin + 40, y, { align: 'center' });
    doc.text('Firma Gerente / Auditor', margin + 140, y, { align: 'center' });

    const filename = isReporteX ? `reporte-x-caja-${data.id_cierre}.pdf` : `arqueo-cierre-caja-${data.id_cierre}.pdf`;
    doc.save(filename);
  },

  async exportPreparationTicketPDF(pedido: any, tipo: 'cocina' | 'barra'): Promise<void> {
    const isBarItem = (it: any) => {
      const cat = (it.categoria || '').toLowerCase();
      const nom = (it.nombre || '').toLowerCase();
      return (
        cat.includes('bebida') ||
        cat.includes('bodega') ||
        cat.includes('vino') ||
        nom.includes('vino') ||
        nom.includes('gaseosa') ||
        nom.includes('agua') ||
        nom.includes('cerveza')
      );
    };

    const filteredItems = pedido.items.filter((it: any) => {
      const isBar = isBarItem(it);
      return tipo === 'barra' ? isBar : !isBar;
    });

    if (filteredItems.length === 0) {
      throw new Error(`No hay productos de ${tipo === 'barra' ? 'Barra' : 'Cocina'} en este pedido.`);
    }

    const wrappedRows = filteredItems.map((item: any) => ({
      item,
      lines: Math.max(1, Math.ceil(item.nombre.length / 22))
    }));
    
    const ticketHeight = Math.max(
      110,
      50 + wrappedRows.reduce((sum: number, row: any) => sum + row.lines * 4.2 + 8, 0)
    );
    
    const doc = new jsPDF('p', 'mm', [80, ticketHeight]);
    let y = 6;

    const center = (text: string, size = 8, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      const lines = String(text).split('\n');
      lines.forEach(lineText => {
        doc.text(lineText, 40, y, { align: 'center' });
        y += size * 0.45 + 1.2;
      });
    };

    const line = (offset = 0) => {
      doc.setDrawColor(219, 213, 204);
      doc.setLineWidth(0.15);
      doc.line(5, y + offset, 75, y + offset);
      y += 3;
    };

    // Clean framed header for comanda
    doc.setDrawColor(98, 74, 62);
    doc.setLineWidth(0.4);
    doc.rect(5, y, 70, 11, 'D');
    
    doc.setTextColor(98, 74, 62);
    y += 4;
    center('EL PATRÓN', 9, true);
    center(`COMANDA DE ${tipo.toUpperCase()}`, 7.5, false);
    y += 6;

    // Prominent Mesa Number
    doc.setTextColor(35, 31, 28);
    center(`MESA: ${pedido.numero_mesa}`, 15, true);
    center(`Pedido #${pedido.id_pedido}`, 8, false);
    y += 1.5;
    line();

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 113, 108);
    doc.text(`Mozo: ${pedido.mozo}`, 5, y);
    doc.text(`Hora: ${new Date(pedido.fecha_hora).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs`, 75, y, { align: 'right' });
    y += 4;
    line();

    // Table Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(35, 31, 28);
    doc.text('Cant.  Producto / Descripción', 5, y);
    y += 3.5;
    line(-1);

    // Items list
    doc.setFont('helvetica', 'normal');
    filteredItems.forEach(({ nombre, cantidad, notas }: any) => {
      const lines = doc.splitTextToSize(nombre, 48) as string[];
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(`${cantidad}x`, 5, y);
      
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      lines.forEach((text, index) => {
        doc.text(text, 16, y + index * 4);
      });
      y += Math.max(4, lines.length * 4);
      
      // If item has specific item-level notes/observaciones
      if (notas) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7);
        doc.setTextColor(190, 24, 24);
        doc.text(`   * ${notas}`, 16, y);
        y += 4.5;
        doc.setTextColor(35, 31, 28);
      } else {
        y += 1.5;
      }
    });

    // General order level observations highlighted in red warning box
    if (pedido.observaciones) {
      line();
      doc.setFillColor(250, 240, 240); // Soft red background
      doc.setDrawColor(190, 24, 24); // Red border
      doc.setLineWidth(0.2);
      
      const splitObs = doc.splitTextToSize(pedido.observaciones, 66);
      const boxHeight = splitObs.length * 4.2 + 6;
      doc.rect(5, y, 70, boxHeight, 'FD');
      
      doc.setTextColor(190, 24, 24);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text('OBSERVACIONES GENERALES:', 7, y + 4.5);
      
      doc.setFont('helvetica', 'bolditalic');
      doc.setFontSize(7.5);
      splitObs.forEach((lineText: string, idx: number) => {
        doc.text(lineText, 7, y + 9 + idx * 4.2);
      });
      y += boxHeight + 4;
    }

    doc.save(`comanda-${tipo}-${pedido.id_pedido}.pdf`);
  },

  async exportCierreCajaPDF(cierre: any, configRestaurante: any): Promise<void> {
    const doc = new jsPDF('p', 'mm', 'a4');
    const margin = 14;
    let y = 14;
    
    // Header banner
    doc.setFillColor(98, 74, 62);
    doc.rect(margin, y, 182, 1.5, 'F');
    y += 8;

    doc.setTextColor(98, 74, 62);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('REPORTE DE ARQUEO Y CIERRE DE CAJA', margin, y);
    y += 6;

    doc.setTextColor(35, 31, 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Establecimiento: ${configRestaurante.nombreComercial || 'El Patrón'}`, margin, y);
    doc.text(`Cajero: ${cierre?.usuario_cajero || 'Cajero'}`, margin + 100, y);
    y += 5;

    doc.text(`Fecha Apertura: ${new Date(cierre.fecha_apertura).toLocaleString('es-AR')}`, margin, y);
    doc.text(`Fecha Cierre: ${cierre.fecha_cierre ? new Date(cierre.fecha_cierre).toLocaleString('es-AR') : 'SESIÓN ABIERTA'}`, margin + 100, y);
    y += 8;

    doc.setDrawColor(219, 213, 204);
    doc.setLineWidth(0.2);
    doc.line(margin, y, margin + 182, y);
    y += 8;

    // Resumen financiero
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('RESUMEN FINANCIERO', margin, y);
    y += 6;

    const money = (val: number) => `$${Number(val || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text('Caja Inicial (Apertura):', margin, y);
    doc.setFont('helvetica', 'bold');
    doc.text(money(cierre.monto_apertura), margin + 60, y);

    doc.setFont('helvetica', 'normal');
    doc.text('Total Ventas Registradas:', margin + 100, y);
    doc.setFont('helvetica', 'bold');
    doc.text(money(cierre.monto_ventas), margin + 150, y);
    y += 6;

    // Manual movements calculation
    const movs = cierre.movimientos_manuales || [];
    const ingresos = movs.filter((m: any) => m.tipo === 'ingreso').reduce((s: number, m: any) => s + m.monto, 0);
    const egresos = movs.filter((m: any) => m.tipo === 'egreso').reduce((s: number, m: any) => s + m.monto, 0);

    doc.setFont('helvetica', 'normal');
    doc.text('Ingresos de Caja Chica (+):', margin, y);
    doc.text(money(ingresos), margin + 60, y);

    doc.text('Egresos de Caja Chica (-):', margin + 100, y);
    doc.text(money(egresos), margin + 150, y);
    y += 8;

    doc.line(margin, y, margin + 182, y);
    y += 8;

    const cajaEsperada = cierre.monto_apertura + cierre.monto_ventas + ingresos - egresos;
    doc.setFont('helvetica', 'bold');
    doc.text('Saldo Esperado en Caja:', margin, y);
    doc.text(money(cajaEsperada), margin + 60, y);

    if (cierre.fecha_cierre) {
      doc.text('Saldo Físico Registrado:', margin + 100, y);
      doc.text(money(cierre.monto_real || 0), margin + 150, y);
      y += 6;

      const dif = cierre.diferencia ?? 0;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(dif < 0 ? 220 : (dif > 0 ? 34 : 35), dif < 0 ? 53 : (dif > 0 ? 197 : 31), dif < 0 ? 69 : (dif > 0 ? 94 : 28));
      doc.text('Diferencia de Arqueo:', margin, y);
      doc.text(money(dif), margin + 60, y);
      doc.setTextColor(35, 31, 28);
    }
    y += 10;

    doc.line(margin, y, margin + 182, y);
    y += 8;

    // Desglose de pagos
    if (cierre.registros_totales) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('VENTAS POR MEDIO DE PAGO', margin, y);
      y += 6;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      const reg = cierre.registros_totales;
      const efVal = Number(cierre.efectivo ?? reg.efectivo ?? 0);
      const propVal = Number(cierre.propina ?? reg.propina ?? 0);
      const transVal = Number(cierre.transferencia ?? reg.transferencia ?? 0);
      doc.text(`Efectivo: ${money(efVal)}`, margin, y);
      doc.text(`Propina: ${money(propVal)}`, margin + 65, y);
      doc.text(`Transferencia: ${money(transVal)}`, margin + 130, y);
      y += 6;
      doc.text(`Débito: ${money(reg.debito || 0)}`, margin, y);
      doc.text(`Crédito: ${money(reg.credito || 0)}`, margin + 65, y);
      doc.text(`MercadoPago/QR: ${money(reg.mercadopago || 0)}`, margin + 130, y);
      y += 10;
      doc.line(margin, y, margin + 182, y);
      y += 8;
    }

    // Movimientos manuales detalle
    if (movs.length > 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('MOVIMIENTOS DE CAJA CHICA', margin, y);
      y += 6;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text('Fecha', margin, y);
      doc.text('Tipo', margin + 35, y);
      doc.text('Concepto', margin + 60, y);
      doc.text('Monto', margin + 150, y);
      y += 4;
      doc.line(margin, y, margin + 182, y);
      y += 4;

      doc.setFont('helvetica', 'normal');
      movs.forEach((m: any) => {
        if (y > 270) {
          doc.addPage();
          y = 20;
        }
        const fTime = new Date(m.fecha).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) + ' hs';
        doc.text(fTime, margin, y);
        doc.text(m.tipo.toUpperCase(), margin + 35, y);
        doc.text(m.concepto.substring(0, 45), margin + 60, y);
        doc.text(money(m.monto), margin + 150, y);
        y += 5;
      });
      y += 5;
      doc.line(margin, y, margin + 182, y);
      y += 8;
    }

    // Observaciones
    if (cierre.observaciones) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('OBSERVACIONES DEL CIERRE', margin, y);
      y += 6;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      const splitObs = doc.splitTextToSize(cierre.observaciones, 180);
      doc.text(splitObs, margin, y);
    }

    const filename = `cierre-caja-${cierre.id_cierre}.pdf`;
    doc.save(filename);
  },

  async exportTicketsAuditReportPDF(params: {
    facturas: any[];
    configRestaurante: any;
    session?: any | null;
    filtroTitulo?: string;
    operatorName?: string;
  }): Promise<void> {
    const { facturas, configRestaurante, session, filtroTitulo = 'Todos los comprobantes', operatorName = 'Administrador' } = params;
    const doc = new jsPDF('p', 'mm', 'a4');
    const margin = 12;
    const pageWidth = 210;
    const pageHeight = 297;
    const contentWidth = pageWidth - margin * 2; // 186 mm
    let y = margin;
    let pageNum = 1;

    const logo = await loadLogoDataUrl();

    const drawHeader = (currentPage: number) => {
      // Top color bar
      doc.setFillColor(98, 74, 62);
      doc.rect(margin, 8, contentWidth, 2, 'F');

      let curY = 14;

      if (currentPage === 1) {
        // Logo
        if (logo) {
          addLogo(doc, logo, margin, curY, 18);
        }
        const textStartX = logo ? margin + 22 : margin;

        // Restaurant Title
        doc.setTextColor(98, 74, 62);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        doc.text(configRestaurante?.nombreComercial || 'RESTAURANTE EL PATRÓN', textStartX, curY + 5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(120, 113, 108);
        doc.text('Control Administrativo y Auditoría General de Caja', textStartX, curY + 10);
        doc.text(`Razón Social: ${configRestaurante?.razonSocial || 'GILARDI ANAHI'} | CUIT: ${configRestaurante?.cuit || '27-42694613-6'}`, textStartX, curY + 14);

        // Right side metadata
        doc.setFontSize(8);
        doc.setTextColor(70, 70, 70);
        const metaRightX = margin + contentWidth;
        doc.text(`Fecha Emisión: ${new Date().toLocaleString('es-AR')}`, metaRightX, curY + 5, { align: 'right' });
        doc.text(`Operador / Cajero: ${operatorName}`, metaRightX, curY + 10, { align: 'right' });
        doc.text(`Punto de Venta: 0002 (ARCA Producción)`, metaRightX, curY + 14, { align: 'right' });

        curY += 21;

        // Banner Title
        doc.setFillColor(245, 241, 233);
        doc.roundedRect(margin, curY, contentWidth, 11, 2, 2, 'F');
        doc.setDrawColor(219, 213, 204);
        doc.roundedRect(margin, curY, contentWidth, 11, 2, 2, 'D');

        doc.setTextColor(98, 74, 62);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.text('REPORTE OFICIAL DE TICKETS Y COBROS (CONTROL DEL PROPIETARIO)', margin + 4, curY + 5);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(100, 80, 50);
        doc.text(`Filtro: ${filtroTitulo.toUpperCase()} | Total Comprobantes: ${facturas.length}`, margin + 4, curY + 9);

        curY += 15;
        return curY;
      } else {
        // Simple header for subsequent pages
        doc.setTextColor(98, 74, 62);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.text(`EL PATRÓN - REPORTE DE TICKETS (CONTINUACIÓN) - ${filtroTitulo.toUpperCase()}`, margin, 14);
        doc.setTextColor(120, 113, 108);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(`Pág. ${currentPage}`, margin + contentWidth, 14, { align: 'right' });
        doc.setDrawColor(219, 213, 204);
        doc.line(margin, 16, margin + contentWidth, 16);
        return 20;
      }
    };

    const drawFooter = (currentPage: number) => {
      doc.setDrawColor(219, 213, 204);
      doc.line(margin, pageHeight - 12, margin + contentWidth, pageHeight - 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(140, 140, 140);
      doc.text('Documento oficial de control y conciliación de caja - Sistema El Patrón', margin, pageHeight - 8);
      doc.text(`Página ${currentPage}`, margin + contentWidth, pageHeight - 8, { align: 'right' });
    };

    y = drawHeader(1);

    // Compute Totals & Statistics
    let totalGeneral = 0;
    let totalArca = 0;
    let totalSinArca = 0;
    let countArca = 0;
    let countSinArca = 0;
    const paymentTotals: Record<string, number> = {
      efectivo: 0,
      tarjeta: 0,
      transferencia: 0,
      mp_qr: 0,
      otros: 0
    };

    facturas.forEach(f => {
      const monto = Number(f.total) || 0;
      const isArca = Boolean(f.afip_cae || (f.tipo && f.tipo !== 'ticket' && f.tipo !== 'X'));
      if (isArca) {
        totalArca += monto;
        countArca++;
      } else {
        totalSinArca += monto;
        countSinArca++;

        const m = String(f.medio_pago || '').toLowerCase();
        if (m.includes('efectivo') || m === 'cash') paymentTotals.efectivo += monto;
        else if (m.includes('tarjeta') || m.includes('credito') || m.includes('debito')) paymentTotals.tarjeta += monto;
        else if (m.includes('transf')) paymentTotals.transferencia += monto;
        else if (m.includes('qr') || m.includes('mercadopago') || m.includes('mp')) paymentTotals.mp_qr += monto;
        else paymentTotals.otros += monto;
      }
    });

    // En caja, el total cobrado corresponde a los tickets de consumo reales del salón (las facturas fiscales no se suman a la caja para no duplicar montos)
    totalGeneral = (countSinArca > 0 || totalArca === 0) ? totalSinArca : totalArca;

    // Draw KPI Boxes (4 boxes)
    const boxW = (contentWidth - 9) / 4;
    const boxH = 18;

    // Box 1: Total General Cobrado en Caja
    doc.setFillColor(248, 246, 240);
    doc.roundedRect(margin, y, boxW, boxH, 2, 2, 'F');
    doc.setDrawColor(219, 213, 204);
    doc.roundedRect(margin, y, boxW, boxH, 2, 2, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text('TOTAL COBRADO (CAJA)', margin + 3, y + 4.5);
    doc.setFontSize(10.5);
    doc.setTextColor(98, 74, 62);
    doc.text(`$ ${totalGeneral.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, margin + 3, y + 10.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(80, 80, 80);
    doc.text(`${countSinArca} tickets salón`, margin + 3, y + 15);

    // Box 2: Total Fiscal ARCA
    const b2X = margin + boxW + 3;
    doc.setFillColor(240, 248, 245);
    doc.roundedRect(b2X, y, boxW, boxH, 2, 2, 'F');
    doc.setDrawColor(180, 220, 200);
    doc.roundedRect(b2X, y, boxW, boxH, 2, 2, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(40, 120, 80);
    doc.text('CON ARCA (CAE FISCAL)', b2X + 3, y + 4.5);
    doc.setFontSize(10.5);
    doc.setTextColor(20, 100, 60);
    doc.text(`$ ${totalArca.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, b2X + 3, y + 10.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(40, 120, 80);
    doc.text(`${countArca} facturas con CAE`, b2X + 3, y + 15);

    // Box 3: Total Sin ARCA
    const b3X = b2X + boxW + 3;
    doc.setFillColor(254, 249, 240);
    doc.roundedRect(b3X, y, boxW, boxH, 2, 2, 'F');
    doc.setDrawColor(240, 210, 160);
    doc.roundedRect(b3X, y, boxW, boxH, 2, 2, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(160, 100, 30);
    doc.text('TICKETS INTERNOS (SIN ARCA)', b3X + 3, y + 4.5);
    doc.setFontSize(10.5);
    doc.setTextColor(140, 80, 20);
    doc.text(`$ ${totalSinArca.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, b3X + 3, y + 10.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(160, 100, 30);
    doc.text(`${countSinArca} tickets consumo`, b3X + 3, y + 15);

    // Box 4: Medios de pago
    const b4X = b3X + boxW + 3;
    doc.setFillColor(248, 246, 252);
    doc.roundedRect(b4X, y, boxW, boxH, 2, 2, 'F');
    doc.setDrawColor(210, 200, 230);
    doc.roundedRect(b4X, y, boxW, boxH, 2, 2, 'D');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(90, 60, 130);
    doc.text('MEDIOS DE PAGO', b4X + 3, y + 4.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(60, 50, 80);
    doc.text(`Efec: $${paymentTotals.efectivo.toLocaleString('es-AR')}`, b4X + 3, y + 9);
    doc.text(`Tarj: $${paymentTotals.tarjeta.toLocaleString('es-AR')}`, b4X + 3, y + 12.5);
    doc.text(`QR/Transf: $${(paymentTotals.mp_qr + paymentTotals.transferencia).toLocaleString('es-AR')}`, b4X + 3, y + 16);

    y += boxH + 6;

    // Table Header definition
    const colWidths = {
      fecha: 24,
      nro: 28,
      tipo: 34,
      clienteMesa: 34,
      medioPago: 22,
      items: 26,
      total: 18
    };

    const drawTableHead = (currentY: number) => {
      doc.setFillColor(98, 74, 62);
      doc.rect(margin, currentY, contentWidth, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);

      let curX = margin + 2;
      doc.text('FECHA/HORA', curX, currentY + 4.8);
      curX += colWidths.fecha;
      doc.text('COMPROBANTE', curX, currentY + 4.8);
      curX += colWidths.nro;
      doc.text('TIPO / CAE FISCAL', curX, currentY + 4.8);
      curX += colWidths.tipo;
      doc.text('MESA / CLIENTE', curX, currentY + 4.8);
      curX += colWidths.clienteMesa;
      doc.text('MEDIO PAGO', curX, currentY + 4.8);
      curX += colWidths.medioPago;
      doc.text('ITEMS / PLATOS', curX, currentY + 4.8);
      curX += colWidths.items;
      doc.text('TOTAL', curX + colWidths.total - 4, currentY + 4.8, { align: 'right' });

      return currentY + 7;
    };

    y = drawTableHead(y);

    if (facturas.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(140, 140, 140);
      doc.text('No se encontraron comprobantes ni tickets registrados en este período.', margin + contentWidth / 2, y + 10, { align: 'center' });
      y += 20;
    } else {
      facturas.forEach((f, idx) => {
        // Check page break
        if (y > pageHeight - 32) {
          drawFooter(pageNum);
          doc.addPage();
          pageNum++;
          y = drawHeader(pageNum);
          y = drawTableHead(y);
        }

        const isEven = idx % 2 === 0;
        const rowH = 8.5;
        if (isEven) {
          doc.setFillColor(252, 250, 247);
          doc.rect(margin, y, contentWidth, rowH, 'F');
        }

        doc.setDrawColor(235, 230, 222);
        doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

        let curX = margin + 2;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(50, 50, 50);

        // Fecha / Hora
        const fTime = f.fecha_completa
          ? new Date(f.fecha_completa).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
          : (f.fecha || '-');
        doc.text(fTime, curX, y + 5.5);
        curX += colWidths.fecha;

        // Comprobante
        doc.setFont('helvetica', 'bold');
        const nroStr = String(f.nro_ticket || f.numero_factura || f.id_factura).slice(0, 16);
        doc.text(nroStr, curX, y + 5.5);
        curX += colWidths.nro;

        // Tipo / CAE Fiscal
        const isArca = Boolean(f.afip_cae);
        if (isArca) {
          doc.setTextColor(20, 120, 70);
          doc.setFont('helvetica', 'bold');
          doc.text(`FACT. C [CAE]`, curX, y + 3.8);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          doc.setTextColor(80, 80, 80);
          doc.text(`CAE: ${f.afip_cae || ''}`.slice(0, 20), curX, y + 7.2);
        } else {
          doc.setTextColor(160, 90, 20);
          doc.setFont('helvetica', 'bold');
          doc.text('TICKET CONSUMO', curX, y + 3.8);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.5);
          doc.setTextColor(120, 113, 108);
          doc.text('Interno (Sin ARCA)', curX, y + 7.2);
        }
        doc.setFontSize(7.2);
        doc.setTextColor(50, 50, 50);
        curX += colWidths.tipo;

        // Mesa / Cliente
        const clientStr = (f.cliente || (f.id_pedido ? `Mesa Pedido #${f.id_pedido}` : 'Consumidor Final')).slice(0, 22);
        doc.text(clientStr, curX, y + 5.5);
        curX += colWidths.clienteMesa;

        // Medio de Pago
        const payStr = (f.medio_pago || 'Efectivo').slice(0, 14);
        doc.text(payStr, curX, y + 5.5);
        curX += colWidths.medioPago;

        // Items resumen
        let itemsStr = '';
        if (Array.isArray(f.items) && f.items.length > 0) {
          itemsStr = f.items.map((it: any) => `${it.cantidad || 1}x ${it.nombre || ''}`).join(', ');
        } else if (typeof f.snapshot_items === 'string') {
          try {
            const parsed = JSON.parse(f.snapshot_items);
            if (Array.isArray(parsed)) {
              itemsStr = parsed.map((it: any) => `${it.cantidad || 1}x ${it.nombre || ''}`).join(', ');
            }
          } catch {
            itemsStr = 'Consumo salón';
          }
        } else {
          itemsStr = 'Consumo salón';
        }
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(100, 100, 100);
        doc.text(itemsStr.slice(0, 16), curX, y + 5.5);
        curX += colWidths.items;

        // Total
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        const montoStr = `$ ${Number(f.total || 0).toLocaleString('es-AR', { minimumFractionDigits: 2 })}`;
        doc.text(montoStr, curX + colWidths.total - 4, y + 5.5, { align: 'right' });

        y += rowH;
      });
    }

    // Check space for summary line and signatures
    if (y > pageHeight - 45) {
      drawFooter(pageNum);
      doc.addPage();
      pageNum++;
      y = drawHeader(pageNum);
    }

    // Consolidated Total Bar
    y += 4;
    doc.setFillColor(245, 241, 233);
    doc.rect(margin, y, contentWidth, 8, 'F');
    doc.setDrawColor(98, 74, 62);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentWidth, 8, 'D');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(98, 74, 62);
    doc.text(`TOTAL AUDITADO (${facturas.length} COMPROBANTES):`, margin + 4, y + 5.5);
    doc.setFontSize(10.5);
    doc.text(`$ ${totalGeneral.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`, margin + contentWidth - 4, y + 5.5, { align: 'right' });

    if (countArca > 0 && countSinArca > 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.5);
      doc.setTextColor(120, 113, 108);
      doc.text('* Las facturas con CAE son comprobantes fiscales de respaldo y no se agregan a la recaudación de caja para evitar duplicaciones.', margin + 4, y + 11.5);
    }

    y += 16;

    // Signature boxes
    const sigBoxW = (contentWidth - 16) / 2;
    const sigBoxH = 22;

    // Box 1: Cajero
    doc.setDrawColor(180, 180, 180);
    doc.setLineDashPattern([2, 2], 0);
    doc.roundedRect(margin, y, sigBoxW, sigBoxH, 2, 2, 'D');
    doc.setLineDashPattern([], 0);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 100, 100);
    doc.text('Firma y Aclaración del Cajero / Responsable', margin + sigBoxW / 2, y + sigBoxH - 3, { align: 'center' });

    // Box 2: Dueño
    const sig2X = margin + sigBoxW + 16;
    doc.setDrawColor(180, 180, 180);
    doc.setLineDashPattern([2, 2], 0);
    doc.roundedRect(sig2X, y, sigBoxW, sigBoxH, 2, 2, 'D');
    doc.setLineDashPattern([], 0);
    doc.text('Firma y Conformidad del Propietario / Dueño', sig2X + sigBoxW / 2, y + sigBoxH - 3, { align: 'center' });

    drawFooter(pageNum);

    const safeDate = new Date().toISOString().slice(0, 10);
    const filename = `reporte-tickets-cobros-${safeDate}.pdf`;
    doc.save(filename);
  }
};

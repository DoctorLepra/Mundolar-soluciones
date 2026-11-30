
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatCurrency, formatQuoteId } from './utils';

const primaryRed: [number, number, number] = [192, 0, 0]; // #C00000
const textDark: [number, number, number] = [30, 41, 59]; // slate-900 equivalent
const textGray: [number, number, number] = [100, 116, 139]; // slate-500
const lineGray: [number, number, number] = [203, 213, 225]; // slate-300

interface PDFData {
  quote: any;
  items: any[];
  advisor: any;
  customDescriptions?: Record<number, string>; // Descripciones personalizadas por índice de item
}

/**
 * Robustly converts an image URL to a Base64 data string.
 * Uses an Image object with crossOrigin='anonymous' to try and bypass
 * CORS restrictions that 'fetch' might hit.
 */
const getBase64ImageFromUrl = async (url: string): Promise<string | null> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height); // Asegurar fondo transparente
      ctx.drawImage(img, 0, 0);
      try {
        const dataURL = canvas.toDataURL('image/png');
        resolve(dataURL);
      } catch (e) {
        console.error('CORS/Security Error converting image to base64:', e);
        resolve(null);
      }
    };
    img.onerror = (err) => {
      console.error('Error loading image for PDF:', url, err);
      resolve(null);
    };
    img.src = url;
  });
};

const normalizePdfText = (raw: string): string => {
  return raw
    .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\t]+/g, ' ')
    .replace(/PORT[AÁ]TIL(?=[A-ZÁÉÍÓÚ])/gi, (m) => `${m} `)
    .replace(/,([A-Za-zÁÉÍÓÚáéíóúÑñ])/g, ', $1')
    .replace(/ {2,}/g, ' ');
};

/**
 * Parses text with **bold** markers and draws it on the PDF
 * with mixed bold/normal styles. Supports multi-line text.
 * Returns the final Y position after drawing.
 */
const drawFormattedText = (
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number = 4,
  fontSize: number = 9,
  maxY?: number,
  dryRun: boolean = false,
  normalFontSize?: number,
  normalLineHeight?: number,
  onPageBreak?: () => number
): number => {
  const bodyFontSize = normalFontSize ?? fontSize;
  const bodyLineHeight = normalLineHeight ?? lineHeight;
  const normalizedText = normalizePdfText(text);
  // Split text into lines first
  const lines = normalizedText.split('\n');
  let currentY = y;

  for (const line of lines) {
    if (!dryRun && maxY && currentY > maxY) {
      if (onPageBreak) {
        currentY = onPageBreak();
      } else {
        return currentY;
      }
    }

    // Parse **bold** segments
    const parts: { text: string; bold: boolean }[] = [];
    const regex = /\*\*(.+?)\*\*/g;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(line)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ text: line.slice(lastIndex, match.index), bold: false });
      }
      parts.push({ text: match[1], bold: true });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < line.length) {
      parts.push({ text: line.slice(lastIndex), bold: false });
    }
    if (parts.length === 0) {
      parts.push({ text: line, bold: false });
    }

    const hasBold = parts.some(p => p.bold);
    const activeLineHeight = hasBold ? lineHeight : bodyLineHeight;

    // Word-wrap the formatted line manually
    let currentX = x;
    
    for (const part of parts) {
      doc.setFont('helvetica', part.bold ? 'bold' : 'normal');
      doc.setFontSize(part.bold ? fontSize : bodyFontSize);
      const words = part.text.split(' ');
      
      for (let i = 0; i < words.length; i++) {
        const word = (i === 0 ? '' : ' ') + words[i];
        const wordWidth = doc.getTextWidth(word);
        
        if (currentX + wordWidth > x + maxWidth && currentX > x) {
          // Wrap to next line
          currentY += activeLineHeight;
          if (!dryRun && maxY && currentY > maxY) {
            if (onPageBreak) {
              currentY = onPageBreak();
              doc.setFont('helvetica', part.bold ? 'bold' : 'normal');
              doc.setFontSize(part.bold ? fontSize : bodyFontSize);
            } else {
              return currentY;
            }
          }
          currentX = x;
          // Re-draw without leading space
          const cleanWord = words[i];
          if (!dryRun) {
            doc.text(cleanWord, currentX, currentY);
          }
          currentX += doc.getTextWidth(cleanWord);
        } else {
          if (!dryRun) {
            doc.text(word, currentX, currentY);
          }
          currentX += wordWidth;
        }
      }
    }
    currentY += activeLineHeight;
    // Reset X for new line
  }

  return currentY;
};

export const generateQuotePDF = async ({ quote, items, advisor, customDescriptions }: PDFData) => {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 22; // 2.2 cm a cada lado
  const contentWidth = pageWidth - marginX * 2;
  const baseFontSize = 7.5;

  // Colors
  const primaryRed = [192, 0, 0]; // #C00000
  const textDark = [30, 41, 59]; // slate-900 equivalent

  // 1. Header & Logo
  const logoBase64 = await getBase64ImageFromUrl('/img/logo-rojo-negro.png');
  let logoBottomY = 26;
  if (logoBase64) {
    const imgProps = doc.getImageProperties(logoBase64);
    const hImgWidth = 40; // 4 cm ancho aprox
    const hImgHeight = (imgProps.height * hImgWidth) / imgProps.width;
    logoBottomY = 10 + hImgHeight;
  }

  // Helper for page decorations (Header Logo & Footer, sin marca de agua de fondo)
  const decoratedPages = new Set<number>();
  const addPageDecorations = (doc: jsPDF) => {
    const currentPage = (doc as any).internal.getCurrentPageInfo().pageNumber;
    if (decoratedPages.has(currentPage)) return;
    decoratedPages.add(currentPage);

    if (logoBase64) {
      const imgProps = doc.getImageProperties(logoBase64);
      const hImgWidth = 40; // 4 cm ancho aprox
      const hImgHeight = (imgProps.height * hImgWidth) / imgProps.width;
      doc.addImage(logoBase64, 'PNG', marginX, 10, hImgWidth, hImgHeight);
    }

    // Footer
    const footerY = pageHeight - 15;
    doc.setDrawColor(primaryRed[0], primaryRed[1], primaryRed[2]);
    doc.setLineWidth(0.5);
    doc.line(marginX, footerY - 5, pageWidth - marginX, footerY - 5);
    
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(baseFontSize);
    doc.setTextColor(textGray[0], textGray[1], textGray[2]);
    const footerText1 = "www.mundolarsoluciones.com  |  (57) 305 2200300 - (601) 5206334  |  comercial@mundolarsoluciones.com";
    const footerText2 = "Cr 7 No. 156 - 68 Ed North Point III Bogotá - Colombia";
    
    doc.text(footerText1, pageWidth / 2, footerY, { align: 'center' });
    doc.text(footerText2, pageWidth / 2, footerY + 3.5, { align: 'center' });
  };

  // 1. Initial Page Header & Logo
  addPageDecorations(doc); // Decorate first page (includes logo)

  // Date (~1 cm debajo del logo)
  const months = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const date = new Date(quote.created_at);
  const dateStr = `Bogotá, ${date.getDate()} de ${months[date.getMonth()]} de ${date.getFullYear()}`;
  
  const dateY = Math.round(logoBottomY + 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(baseFontSize);
  doc.setTextColor(textGray[0], textGray[1], textGray[2]);
  doc.text(dateStr, marginX, dateY);

  // 2. Client Info
  const clientObj = Array.isArray(quote.clients) ? quote.clients[0] : quote.clients;
  const persona = (clientObj?.contact_person || '').trim();
  const empresa = (clientObj?.full_name || clientObj?.company_name || clientObj?.company || '').trim();

  let currentInfoY = dateY + 11.5; // ~8 mm visual separation below date
  doc.setTextColor(textDark[0], textDark[1], textDark[2]);
  doc.setFontSize(baseFontSize);

  doc.setFont('helvetica', 'normal');
  doc.text('Señor/a', marginX, currentInfoY);
  currentInfoY += 3.5;

  if (persona && empresa && persona.toUpperCase() !== empresa.toUpperCase()) {
    doc.setFont('helvetica', 'bold');
    doc.text(persona.toUpperCase(), marginX, currentInfoY);
    currentInfoY += 3.5;
    doc.setFont('helvetica', 'bold');
    doc.text(empresa.toUpperCase(), marginX, currentInfoY);
    currentInfoY += 4;
  } else {
    const finalName = persona || empresa || 'CLIENTE';
    doc.setFont('helvetica', 'bold');
    doc.text(finalName.toUpperCase(), marginX, currentInfoY);
    currentInfoY += 4;
  }

  // 3. Title
  const titleY = currentInfoY + 3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(baseFontSize);
  doc.setTextColor(primaryRed[0], primaryRed[1], primaryRed[2]);
  const titleText = `Propuesta Comercial No. ${quote.quote_number || formatQuoteId(quote.id)}`;
  const titleWidth = doc.getTextWidth(titleText);
  doc.text(titleText, pageWidth - marginX - titleWidth, titleY);

  // 4. Intro Text (~8 mm below title)
  const introY = titleY + 11;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(baseFontSize);
  doc.setTextColor(textDark[0], textDark[1], textDark[2]);
  const introText = "De acuerdo a solicitud nos permitimos enviar propuesta comercial, siendo todo un gusto colocar nuestra compañía a su servicio.";
  const splitIntro = doc.splitTextToSize(introText, contentWidth);
  doc.text(splitIntro, marginX, introY);
  const tableStartY = introY + ((splitIntro.length - 1) * 3.5) + 3.5; // ~3 mm below intro text

  // 5. Product Table
  const tableData = await Promise.all(items.map(async (item: any, itemIndex: number) => {
    let imgBase64 = null;
    let format: 'JPEG' | 'PNG' = 'PNG';
    if (item.products?.image_urls) {
      let firstImg = '';
      const rawUrls = item.products.image_urls.trim();
      if (rawUrls.startsWith('[') && rawUrls.endsWith(']')) {
        try {
          const parsed = JSON.parse(rawUrls);
          if (Array.isArray(parsed) && parsed.length > 0) firstImg = parsed[0];
        } catch (e) { firstImg = rawUrls.replace(/[\[\]"]/g, '').split(',')[0].trim(); }
      } else { firstImg = rawUrls.split(',')[0].trim(); }
      if (firstImg) {
        const imgUrl = firstImg.startsWith('http') ? firstImg : `${window.location.origin}${firstImg.startsWith('/') ? '' : '/'}${firstImg}`;
        imgBase64 = await getBase64ImageFromUrl(imgUrl);
        if (imgBase64) format = imgBase64.includes('image/png') ? 'PNG' : 'JPEG';
      }
    }
    // Usar descripción personalizada si existe, sino la original del producto
    const customDesc = customDescriptions?.[itemIndex];
    const description = (customDesc !== undefined ? customDesc : (item.products?.description || '')).trim();
    
    let namePrefix = '';
    if (item.is_rental && item.rental_days) {
      namePrefix = `**Alquiler por: ${item.rental_days} días**\n`;
    }
    const productName = `**${(item.products?.name || 'Producto').trim()}**`;
    const finalDescription = `${namePrefix}${productName}${description ? '\n' + description : ''}`;

    return {
      sku: item.products?.sku || 'N/A',
      name: finalDescription,
      qty: item.quantity.toString(),
      price: `$ ${formatCurrency(item.unit_price)}`,
      total: `$ ${formatCurrency(item.quantity * item.unit_price * (item.is_rental && item.rental_days ? item.rental_days : 1))}`,
      imgBase64,
      format
    };
  }));

  let col4X = pageWidth - marginX - 50;
  let col4W = 25;
  let col5W = 25;

  const descColWidth = contentWidth - (10 + 30 + 12 + 25 + 25);
  const newPageTopY = Math.round(logoBottomY + 8);

  autoTable(doc, {
    startY: tableStartY,
    margin: { top: newPageTopY, bottom: 26, left: marginX, right: marginX },
    rowPageBreak: 'avoid',
    head: [['Nº', 'IMAGEN', 'DESCRIPCIÓN', 'CANT.', 'VALOR UNIT.', 'VALOR TOTAL']],
    body: tableData.map((d: any, index: number) => [(index + 1).toString(), '', d.name, d.qty, d.price, d.total]),
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: baseFontSize, cellPadding: 1.5, textColor: textDark as [number, number, number], lineWidth: 0, halign: 'center', valign: 'middle', fillColor: false },
    headStyles: { fillColor: primaryRed as [number, number, number], textColor: [255, 255, 255], fontSize: baseFontSize, fontStyle: 'bold', halign: 'center', lineWidth: 0 },
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 30, minCellHeight: 18 }, 2: { halign: 'left', cellWidth: 'auto', cellPadding: { top: 1.5, right: 6, bottom: 1.5, left: 2 } }, 3: { cellWidth: 12 }, 4: { cellWidth: 25 }, 5: { cellWidth: 25 } },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const item = tableData[data.row.index];
        if (item?.name) {
          const pad = data.cell.styles.cellPadding as any;
          const padTop = typeof pad === 'number' ? pad : (pad?.top ?? 1.5);
          const padBottom = typeof pad === 'number' ? pad : (pad?.bottom ?? 1.5);
          const padLeft = typeof pad === 'number' ? pad : (pad?.left ?? 2);
          const padRight = typeof pad === 'number' ? pad : (pad?.right ?? 6);
          const cellContentWidth = descColWidth - padLeft - padRight;

          const textHeight = drawFormattedText(doc, item.name, 0, 0, cellContentWidth, 3.6, baseFontSize, undefined, true);
          const requiredHeight = Math.max(0, textHeight - 3.6) + padTop + 2.5 + padBottom + 0.5;
          data.cell.styles.minCellHeight = requiredHeight;
          // Vaciar el texto desde didParseCell para que autoTable no calcule altura extra
          data.cell.text = [];
        }
      }
    },
    willDrawCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const item = tableData[data.row.index];
        if (item?.name && item.name.includes('**')) {
          data.cell.text = [];
        }
      }
    },
    didDrawCell: (data) => {
      if (data.section === 'head' && data.column.index === 4) {
        col4X = data.cell.x;
        col4W = data.cell.width;
      }
      if (data.section === 'head' && data.column.index === 5) {
        col5W = data.cell.width;
      }

      if (data.section === 'body' && data.column.index === 1) {
        const item = tableData[data.row.index];
        if (item?.imgBase64) {
          try {
            const padding = 2;
            const cellW = data.cell.width - padding * 2;
            const cellH = data.cell.height - padding * 2;
            
            const imgProps = doc.getImageProperties(item.imgBase64);
            const imgRatio = imgProps.width / imgProps.height;
            const cellRatio = cellW / cellH;
            
            let finalW = cellW;
            let finalH = cellH;
            let finalX = data.cell.x + padding;
            let finalY = data.cell.y + padding;
            
            // Mantener el aspecto original de la imagen sin deformarla
            if (imgRatio > cellRatio) {
              finalH = cellW / imgRatio;
              finalY += (cellH - finalH) / 2; // Centrado vertical
            } else {
              finalW = cellH * imgRatio;
              finalX += (cellW - finalW) / 2; // Centrado horizontal
            }
            
            doc.addImage(item.imgBase64, item.format, finalX, finalY, finalW, finalH);
          } catch (e) {}
        }
      }

      // Renderizado personalizado de la columna DESCRIPCIÓN para soportar **negrilla**
      if (data.section === 'body' && data.column.index === 2) {
        const item = tableData[data.row.index];
        if (item?.name && item.name.includes('**')) {
          const pad = data.cell.styles.cellPadding as any;
          const padTop = typeof pad === 'number' ? pad : (pad?.top || 1.5);
          const padLeft = typeof pad === 'number' ? pad : (pad?.left || 2);
          const padRight = typeof pad === 'number' ? pad : (pad?.right || 6);
          
          doc.setTextColor(textDark[0], textDark[1], textDark[2]);
          const cellContentWidth = data.cell.width - padLeft - padRight;
          drawFormattedText(doc, item.name, data.cell.x + padLeft, data.cell.y + padTop + 2.5, cellContentWidth, 3.6, baseFontSize);
        }
      }

      // Línea divisoria horizontal sutil al final de cada fila (como en la foto de referencia)
      if (data.section === 'body' && data.column.index === 5) {
        const rowBottomY = data.cell.y + data.cell.height;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.line(marginX, rowBottomY, pageWidth - marginX, rowBottomY);
      }
    },
    didDrawPage: (data) => {
      addPageDecorations(doc); // Ensure decoration on table-overflow pages
    }
  });

  // 6. Totals (sin cuadricula y con interlineado reducido, con línea roja inferior como en la foto)
  const subtotal = quote.subtotal || 0;
  const discountPercentage = quote.discount_percentage || 0;
  const discountAmount = (subtotal * discountPercentage) / 100;
  const subtotalAfterDiscount = subtotal - discountAmount;
  const iva = (subtotalAfterDiscount * 0.19);
  const total = subtotalAfterDiscount + iva;
  const lastTable = (doc as any).lastAutoTable;
  const manualTableX = col4X; 

  const totalsBody: any[] = [
    ['Subtotal', `$ ${formatCurrency(subtotal)}`]
  ];

  if (discountPercentage > 0) {
    totalsBody.push([`Descuento ${discountPercentage}%`, `-$ ${formatCurrency(discountAmount)}`]);
  }

  totalsBody.push(['IVA 19 %', `$ ${formatCurrency(iva)}`]);
  totalsBody.push(['TOTAL', `$ ${formatCurrency(total)}`]);

  autoTable(doc, {
    startY: lastTable.finalY + 1.5,
    margin: { bottom: 26, left: manualTableX, right: marginX },
    tableWidth: col4W + col5W,
    body: totalsBody,
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: baseFontSize, cellPadding: { top: 0.6, bottom: 0.6, left: 1, right: 1 }, lineWidth: 0, textColor: textDark as [number, number, number], halign: 'center', valign: 'middle', fillColor: false },
    columnStyles: { 0: { fontStyle: 'bold', halign: 'right', cellWidth: col4W }, 1: { halign: 'center', cellWidth: col5W } }
  });

  const totalsFinalY = (doc as any).lastAutoTable.finalY + 1;
  doc.setDrawColor(primaryRed[0], primaryRed[1], primaryRed[2]);
  doc.setLineWidth(0.4);
  doc.line(manualTableX, totalsFinalY, manualTableX + col4W + col5W, totalsFinalY);

  // 7. Commercial Agreements & Advisor
  const maxContentY = pageHeight - 25;
  const newPageStartY = newPageTopY;
  const agreementLineHeight = 3.3;
  let currentY = totalsFinalY + 8;
  if (currentY + 10 > maxContentY) {
    doc.addPage();
    addPageDecorations(doc);
    currentY = newPageStartY;
  }

  doc.setFontSize(baseFontSize);
  doc.setTextColor(textDark[0], textDark[1], textDark[2]);
  
  doc.saveGraphicsState();
  doc.setGState(new (doc as any).GState({ opacity: 0.7 }));
  
  const observations = quote.observations || "";
  const DEFAULT_NOTE = `Los equipos, accesorios, repuestos son cotizados de acuerdo a las fichas técnicas y/o recomendaciones brindadas por parte del cliente, por favor revisar las especificaciones técnicas (datasheet) de cada modelo de equipo mencionado antes de adquirirlas, es libertad y responsabilidad propia del mismo.`;
  
  try {
    if (observations.trim().startsWith('{')) {
      const parsed = JSON.parse(observations);
      let hasContent = false;
      const noteText = (parsed.general || DEFAULT_NOTE).trim();
      hasContent = true;

      // Draw "NOTA:" in bold
      doc.setFont('helvetica', 'bold');
      doc.text('NOTA: ', marginX, currentY);
      const offset = doc.getTextWidth('NOTA: ');
      
      // Calculate padding spaces for the normal text
      doc.setFont('helvetica', 'normal');
      let spacePad = "";
      while (doc.getTextWidth(spacePad) < offset) { spacePad += " "; }

      const splitNote = doc.splitTextToSize(spacePad + noteText, contentWidth);
      doc.text(splitNote, marginX, currentY);
      currentY += (splitNote.length * agreementLineHeight) + 4;

      // Restore for Agreements
      doc.restoreGraphicsState();
      doc.setFontSize(baseFontSize);

      const categories = [ { id: 'venta', label: 'VENTA' }, { id: 'alquiler', label: 'ALQUILER' }, { id: 'mantenimiento', label: 'MANTENIMIENTO' } ];
      categories.forEach(cat => {
        const data = parsed[cat.id];
        if (data && data.enabled && data.text) {
          hasContent = true;
          if (currentY + 8 > maxContentY) {
            doc.addPage();
            addPageDecorations(doc);
            currentY = newPageStartY;
          }
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(baseFontSize);
          doc.setTextColor(primaryRed[0], primaryRed[1], primaryRed[2]);
          const displayLabel = cat.id === 'venta' ? 'SUMINISTRO' : cat.label;
          doc.text(`ACUERDOS COMERCIALES DE ${displayLabel}:`, marginX, currentY);
          currentY += 3.8;
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(baseFontSize);
          doc.setTextColor(textDark[0], textDark[1], textDark[2]);
          const handleAgreementPageBreak = () => {
            doc.addPage();
            addPageDecorations(doc);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(baseFontSize);
            doc.setTextColor(textDark[0], textDark[1], textDark[2]);
            return newPageStartY;
          };
          if (data.text.includes('**')) {
            currentY = drawFormattedText(
              doc,
              data.text.trim(),
              marginX,
              currentY,
              contentWidth,
              agreementLineHeight,
              baseFontSize,
              maxContentY,
              false,
              undefined,
              undefined,
              handleAgreementPageBreak
            );
            currentY += 2.5;
          } else {
            const split: string[] = doc.splitTextToSize(data.text.trim(), contentWidth);
            split.forEach((line: string) => {
              if (currentY > maxContentY) {
                currentY = handleAgreementPageBreak();
              }
              doc.text(line, marginX, currentY);
              currentY += agreementLineHeight;
            });
            currentY += 2.5;
          }
        }
      });
      if (!hasContent) {
        doc.text("Sin condiciones comerciales adicionales.", marginX, currentY);
        currentY += 6;
      }
    } else {
      // Plain text - treat as Nota disclaimer
      doc.setFont('helvetica', 'bold');
      doc.text('NOTA: ', marginX, currentY);
      const offset = doc.getTextWidth('NOTA: ');
      
      doc.setFont('helvetica', 'normal');
      let spacePad = "";
      while (doc.getTextWidth(spacePad) < offset) { spacePad += " "; }
      
      const splitNote = doc.splitTextToSize(spacePad + (observations.trim() || "Sin condiciones comerciales adicionales."), contentWidth);
      doc.text(splitNote, marginX, currentY);
      currentY += (splitNote.length * agreementLineHeight) + 6;
      doc.restoreGraphicsState();
    }
  } catch (e) {
    // Error parsing - treat as Nota disclaimer
    doc.setFontSize(baseFontSize);
    doc.setFont('helvetica', 'bold');
    doc.text('NOTA: ', marginX, currentY);
    const offset = doc.getTextWidth('NOTA: ');
    
    doc.setFont('helvetica', 'normal');
    let spacePad = "";
    while (doc.getTextWidth(spacePad) < offset) { spacePad += " "; }
    
    const splitNote = doc.splitTextToSize(spacePad + (observations.trim() || "Sin condiciones comerciales adicionales."), contentWidth);
    doc.text(splitNote, marginX, currentY);
    currentY += (splitNote.length * agreementLineHeight) + 6;
    doc.restoreGraphicsState();
  }
  // Vigencia de cotización
  if (quote.valid_until) {
    if (currentY + 5 > maxContentY) {
      doc.addPage();
      addPageDecorations(doc);
      currentY = newPageStartY;
    }
    doc.setFontSize(baseFontSize);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(textDark[0], textDark[1], textDark[2]);
    doc.text('Vigencia de cotización: ', marginX, currentY);
    const vigenciaOffset = doc.getTextWidth('Vigencia de cotización: ');
    
    doc.setFont('helvetica', 'normal');
    let formattedDate = quote.valid_until;
    try {
      const vigDate = new Date(quote.valid_until + 'T12:00:00Z');
      if (!isNaN(vigDate.getTime())) {
        formattedDate = vigDate.toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
      }
    } catch(e) {}
    
    doc.text(formattedDate, marginX + vigenciaOffset, currentY);
    currentY += 6;
  }

  // Firma: debajo del último texto
  const footerLineY = pageHeight - 20;  // Línea roja del footer
  const signatureHeight = 8;            // Altura del bloque firma (nombre + cargo)
  const signatureGap = 8;               // Separación antes de la firma
  const availableSpace = footerLineY - currentY;

  if (availableSpace < signatureHeight + signatureGap) {
    // No cabe en esta página → saltar
    doc.addPage();
    addPageDecorations(doc);
    currentY = newPageStartY;
  } else {
    currentY = currentY + signatureGap;
  }
  
  const displayRole = (advisor?.role === 'Admin' || advisor?.role === 'Ejecutivo de cuenta' || !advisor?.role) 
    ? 'Ejecutivo de cuenta' 
    : advisor.role;

  doc.setFontSize(baseFontSize);
  doc.setFont('helvetica', 'bold');
  doc.text(advisor?.full_name || 'Ejecutivo de cuenta', marginX, currentY);
  doc.setFont('helvetica', 'normal');
  doc.text(displayRole, marginX, currentY + 3.5);

  const rawQuoteNumber = String(quote.quote_number || formatQuoteId(quote.id));
  const cleanQuoteNumber = rawQuoteNumber.replace(/^26[-_]?/, '');
  const clientFileName = (empresa || persona || 'Cliente').replace(/[\\/:*?"<>|]/g, '').trim();

  doc.save(`Cotización_Mundolar_${cleanQuoteNumber}_${clientFileName}.pdf`);
};

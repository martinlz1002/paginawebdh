
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export interface InscView {
  id: string;
  titulo: string;
  imagenUrl?: string;
  distancia?: string;
  categoria: string;
  perfilNombre: string;
  perfilApPaterno: string;
  perfilApMaterno: string;
  competitorNumber?: number;
  kitFecha?: string;
  kitLugar?: string;
  kitHorario?: string;
}

export default async function generarPDF(insc: InscView) {
  console.group('🏁 GENERACIÓN DE PDF DHTime');

  console.log('ID inscripción:', insc.id);
  console.log('Carrera:', insc.titulo);
  console.log('URL del logo:', insc.imagenUrl);

  const doc = await PDFDocument.create();

  const pageWidth = 595;
  const pageHeight = 842;

  let page = doc.addPage([pageWidth, pageHeight]);

  const { width, height } = page.getSize();
  let margin = 35;

  // ==========================================
  // CONFIGURACIÓN DE CARRERA ESPECIAL
  // ==========================================

  // Diseño especial exclusivo para Tour de la Sirena.
  // Se detecta por fragmento para no depender del título exacto guardado en Firestore.
  const esTourSirena = insc.titulo.trim().toLowerCase().includes('tour de la sirena');

  console.log('¿PDF especial Tour de la Sirena?', esTourSirena);

  margin = esTourSirena ? 43 : 35;
  const fontSize = esTourSirena ? 9.2 : 12;
  const lineHeight = fontSize * (esTourSirena ? 1.15 : 1.3);
  const maxWidth = width - margin * 2;

  const normalFont = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  // ==========================================
  // HELPER: INSERTAR IMAGEN EN PDF
  // ==========================================

  async function embedImage(
    imageBytes: ArrayBuffer,
    contentType: string
  ) {
    const bytes = new Uint8Array(imageBytes);

    const isPNG =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47;

    const isJPG =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;

    if (isPNG) {
      return await doc.embedPng(imageBytes);
    }

    if (isJPG) {
      return await doc.embedJpg(imageBytes);
    }

    // Convertir otros formatos compatibles a PNG.
    const blob = new Blob([imageBytes], {
      type: contentType,
    });

    const bitmap = await createImageBitmap(blob);

    const canvas = document.createElement('canvas');

    canvas.width = bitmap.width;
    canvas.height = bitmap.height;

    const ctx = canvas.getContext('2d');

    if (!ctx) {
      bitmap.close();
      throw new Error('No se pudo crear Canvas');
    }

    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Error convirtiendo imagen a PNG'));
        }
      }, 'image/png');
    });

    return await doc.embedPng(await pngBlob.arrayBuffer());
  }

  // ==========================================
  // HELPER: DIBUJAR LOGO CONSERVANDO PROPORCIÓN
  // ==========================================

  function drawLogoFit(
    image: any,
    x: number,
    y: number,
    boxWidth: number,
    boxHeight: number
  ) {
    const scale = Math.min(
      boxWidth / image.width,
      boxHeight / image.height
    );

    const logoWidth = image.width * scale;
    const logoHeight = image.height * scale;

    page.drawImage(image, {
      x: x + (boxWidth - logoWidth) / 2,
      y: y + (boxHeight - logoHeight) / 2,
      width: logoWidth,
      height: logoHeight,
    });
  }

  // ==========================================
  // HELPER: CARGAR IMAGEN DESDE PUBLIC
  // ==========================================

  async function cargarLogoLocal(path: string) {
    const response = await fetch(path);

    if (!response.ok) {
      throw new Error(
        `No se pudo cargar ${path}: HTTP ${response.status}`
      );
    }

    const bytes = await response.arrayBuffer();

    if (!bytes.byteLength) {
      throw new Error(`Imagen vacía: ${path}`);
    }

    return await embedImage(
      bytes,
      response.headers.get('content-type') || 'image/png'
    );
  }

  // ==========================================
  // FONDO EXCLUSIVO TOUR DE LA SIRENA
  // ==========================================

  if (esTourSirena) {
    // Fondo fotográfico de dunas, sin líneas ni marcos en las orillas.
    // La imagen debe estar en: public/dunas_arena.jpeg
    const fondoSirena = await cargarLogoLocal('/dunas_arena.jpeg');

    // Escalar en modo "cover" conservando la proporción de la fotografía.
    // La parte que sobresale de la página queda recortada automáticamente.
    const escalaFondo = Math.max(
      width / fondoSirena.width,
      height / fondoSirena.height
    );

    const fondoWidth = fondoSirena.width * escalaFondo;
    const fondoHeight = fondoSirena.height * escalaFondo;

    page.drawImage(fondoSirena, {
      x: (width - fondoWidth) / 2,
      y: (height - fondoHeight) / 2,
      width: fondoWidth,
      height: fondoHeight,
    });

    // Panel blanco translúcido detrás de la información para facilitar la lectura.
    // No dibuja borde, marco ni líneas alrededor de la hoja.
    page.drawRectangle({
      x: 24,
      y: 45,
      width: width - 48,
      height: 575,
      color: rgb(1, 1, 1),
      opacity: 0.84,
    });
  }

  // ==========================================
  // 1. DISTRIBUCIÓN DE LOGOTIPOS
  // ==========================================

  let y = height - margin;

  if (esTourSirena) {
    // Logo de evento cargado desde public. Coloca el archivo con este nombre:
    // public/logo-tour-de-la-sirena.png
    const logoSirena = await cargarLogoLocal('/logo-tour-de-la-sirena.png');
    // Logo prominente con proporción conservada, sobre el área decorativa superior.
    drawLogoFit(logoSirena, (width - 155) / 2, height - 190, 155, 145);

    const textoBanda = 'CONFIRMACIÓN DE INSCRIPCIÓN';
    const textoBandaWidth = boldFont.widthOfTextAtSize(textoBanda, 10.5);
    page.drawText(textoBanda, {
      x: (width - textoBandaWidth) / 2,
      y: height - 205,
      font: boldFont,
      size: 10.5,
      color: rgb(0.80, 0.02, 0.31),
    });

    y = height - 235;
  } else {
    // Logo normal para el resto de las carreras.
    if (insc.imagenUrl && insc.imagenUrl.trim() !== '') {
      try {
        const originalUrl = new URL(insc.imagenUrl);
        if (originalUrl.protocol !== 'https:') {
          throw new Error('La URL del logo debe utilizar HTTPS');
        }

        const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(insc.imagenUrl)}`;
        const response = await fetch(proxyUrl);
        if (!response.ok) {
          throw new Error(`Error del intermediario: ${response.status}`);
        }

        const bytes = await response.arrayBuffer();
        const logoImg = await embedImage(bytes, response.headers.get('content-type') || '');

        drawLogoFit(logoImg, (width - 145) / 2, height - margin - 55, 145, 55);
        y = height - margin - 73;
        console.log('✅ Logo de carrera incorporado');
      } catch (error) {
        console.error('❌ ERROR AL CARGAR LOGO DE CARRERA:', error);
      }
    }

    // Logo DHTime en esquina superior izquierda para las carreras normales.
    try {
      const logoDHTime = await cargarLogoLocal('/logo-pestañas.png');
      drawLogoFit(logoDHTime, margin, height - margin - 40, 150, 40);
      console.log('✅ Logo DHTime incorporado en esquina superior izquierda');
    } catch (logoError) {
      console.error('❌ No se pudo cargar el logo DHTime:', logoError);
      throw logoError;
    }
  }

  // ==========================================
  // HELPER: CONTROL DE ESPACIO
  // ==========================================

  function ensureSpace(linesCount: number = 1) {
    const espacioNecesario = linesCount * lineHeight;

    // El límite coincide con el borde superior del bloque inferior
    // de patrocinadores, dejando un margen de seguridad.
    const limiteInferior = esTourSirena ? 48 : margin;

    if (y - espacioNecesario < limiteInferior) {
      if (esTourSirena) {
        throw new Error(
          'El contenido del PDF Tour de la Sirena excede el espacio disponible en una hoja. ' +
          'Ajusta el texto o el tamaño de fuente antes de generar.'
        );
      }

      page = doc.addPage([pageWidth, pageHeight]);
      y = height - margin;
    }
  }

  // ==========================================
  // HELPER: AJUSTAR TEXTO
  // ==========================================

  function wrapText(
    text: string,
    font: any,
    size: number,
    availableWidth: number
  ): string[] {
    const words = text.split(' ');
    const lines: string[] = [];
    let line = '';

    for (const word of words) {
      const test = line ? line + ' ' + word : word;

      if (font.widthOfTextAtSize(test, size) <= availableWidth) {
        line = test;
      } else {
        if (line) lines.push(line);
        line = word;
      }
    }

    if (line) lines.push(line);

    return lines;
  }

  // ==========================================
  // 2. ENCABEZADO
  // ==========================================

  const header = 'Ha completado con éxito el registro';

  ensureSpace();

  let w = boldFont.widthOfTextAtSize(header, fontSize);

  page.drawText(header, {
    x: (width - w) / 2,
    y,
    font: boldFont,
    size: fontSize,
  });

  y -= lineHeight * 1.7;

  // ==========================================
  // 3. TÍTULO DE LA CARRERA
  // ==========================================

  const subtitle = insc.titulo || 'Carrera';

  ensureSpace();

  w = boldFont.widthOfTextAtSize(subtitle, fontSize);

  page.drawText(subtitle, {
    x: Math.max(margin, (width - w) / 2),
    y,
    font: boldFont,
    size: fontSize,
    maxWidth,
  });

  y -= lineHeight * 1.7;

  // ==========================================
  // 4. TEXTO INTRODUCTORIO
  // ==========================================

  const intro =
    'Favor de imprimir, firmar y llevar este comprobante al registro para recolectar su paquete.';

  const introLines = wrapText(
    intro,
    normalFont,
    fontSize,
    maxWidth
  );

  ensureSpace(introLines.length);

  for (const line of introLines) {
    page.drawText(line, {
      x: margin,
      y,
      font: normalFont,
      size: fontSize,
    });

    y -= lineHeight;
  }

  y -= lineHeight;

  // ==========================================
  // HELPER: CAMPOS ETIQUETA / VALOR
  // ==========================================

  function drawField(label: string, value: string) {
    ensureSpace();

    const lab = label + ': ';
    const labWidth = normalFont.widthOfTextAtSize(lab, fontSize);

    page.drawText(lab, {
      x: margin,
      y,
      font: normalFont,
      size: fontSize,
      color: esTourSirena ? rgb(0.72, 0.02, 0.30) : rgb(0, 0, 0),
    });

    page.drawText(value, {
      x: margin + labWidth,
      y,
      font: boldFont,
      size: fontSize,
      maxWidth: maxWidth - labWidth,
    });

    y -= lineHeight * 1.2;
  }

  // ==========================================
  // 5. INFORMACIÓN DEL COMPETIDOR
  // ==========================================

  const nombreCompleto = [
    insc.perfilNombre,
    insc.perfilApPaterno,
    insc.perfilApMaterno,
  ]
    .filter(Boolean)
    .join(' ');

  drawField('Nombre', nombreCompleto || '-');

  drawField('Distancia', insc.distancia || '-');

  drawField('Categoría', insc.categoria || '-');

  drawField(
    'Número de competidor',
    (insc.competitorNumber ?? '-').toString()
  );

  drawField('Ficha de Inscripción', insc.id);

  y -= lineHeight * 0.5;

  // ==========================================
  // 6. EXONERACIÓN DE RESPONSABILIDAD
  // ==========================================

  ensureSpace(2);

  page.drawText('Exoneración de Responsabilidad', {
    x: margin,
    y,
    font: boldFont,
    size: fontSize,
    color: esTourSirena ? rgb(0.76, 0.02, 0.32) : rgb(0, 0, 0),
  });

  y -= lineHeight;

  const exText = `Yo, por el solo hecho de firmar este documento, acepto cualquier y todos los riesgos y peligros que sobre mi persona recaigan en cuanto a mi participación en ${insc.titulo}, en adelante el 'Evento'. Por lo tanto, yo soy el único responsable de mi salud, cualquier consecuencia, accidente, perjuicios o deficiencias que puedan causar, de cualquier manera posible alteraciones a mi salud, integridad física o inclusive la muerte. Por esta razón libero de cualquier responsabilidad al respecto a la Empresa/Comité Organizador, sus directores, patrocinadores, accionistas y representantes, directores financieros y consejeros de las compañías y por medio de este conducto renuncio sin limitación alguna a cualquier derecho, demanda o indemnización al respecto. También reconozco y acepto que todas las personas y entidades referidas no son ni serán consideradas responsables de mi salud. Así mismo, autorizo al Comité Organizador y/o a quien ésta designe, el uso de mi imagen y voz, ya sea parcial o totalmente, en cuanto a todo lo relacionado en el Evento, de cualquier manera y en cualquier momento. Por este conducto reconozco que sé y entiendo todas las regulaciones del Evento. Igualmente, manifiesto bajo protesta de decir verdad que mi equipo reúne y cumple con todos los requisitos reglamentarios aplicables y los temas establecidos en la mencionada normatividad.`;

  const exLines = wrapText(
    exText,
    normalFont,
    fontSize,
    maxWidth
  );

  ensureSpace(exLines.length);

  for (const line of exLines) {
    page.drawText(line, {
      x: margin,
      y,
      font: normalFont,
      size: fontSize,
    });

    y -= lineHeight;
  }

  y -= lineHeight * 0.7;

  // ==========================================
  // 7. ENTREGA DE KITS
  // ==========================================

  ensureSpace(2);

  page.drawText('Entrega de kits:', {
    x: margin,
    y,
    font: boldFont,
    size: fontSize,
    color: esTourSirena ? rgb(0.76, 0.02, 0.32) : rgb(0, 0, 0),
  });

  y -= lineHeight;

  drawField('Fecha', insc.kitFecha || 'Por definir');

  drawField('Lugar', insc.kitLugar || 'Por definir');

  drawField('Horario', insc.kitHorario || 'Por definir');

  y -= lineHeight * 0.5;

  // ==========================================
  // 8. REQUISITOS
  // ==========================================

  ensureSpace(2);

  page.drawText('Requisitos:', {
    x: margin,
    y,
    font: boldFont,
    size: fontSize,
    color: esTourSirena ? rgb(0.76, 0.02, 0.32) : rgb(0, 0, 0),
  });

  y -= lineHeight;

  const reqs = [
    'Hoja de confirmación impresa',
    'Identificación del corredor',
  ];

  for (const requisito of reqs) {
    ensureSpace();

    page.drawText('• ' + requisito, {
      x: margin + 10,
      y,
      font: normalFont,
      size: fontSize,
    });

    y -= lineHeight * 1.3;
  }

  // ==========================================
  // 9. VALIDAR PÁGINAS Y ESPACIO
  // ==========================================

  console.log('📄 Páginas generadas:', doc.getPageCount());
  console.log('Espacio restante:', y);

  if (esTourSirena && doc.getPageCount() !== 1) {
    throw new Error(
      'La confirmación especial de Tour de la Sirena debe tener una sola página.'
    );
  }

  // ==========================================
  // 10. GUARDAR Y DESCARGAR PDF
  // ==========================================

  console.log('📄 Generando archivo PDF...');

  const pdfBytes = await doc.save();

  const pdfArrayBuffer = new ArrayBuffer(pdfBytes.byteLength);

  new Uint8Array(pdfArrayBuffer).set(pdfBytes);

  const blob = new Blob([pdfArrayBuffer], {
    type: 'application/pdf',
  });

  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');

  a.href = url;
  a.download = `Confirmacion-${insc.id}.pdf`;

  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);

  console.log('✅ PDF GENERADO Y DESCARGADO CORRECTAMENTE');

  console.groupEnd();
}

import type { NextApiRequest, NextApiResponse } from "next";
import * as admin from "firebase-admin";

/**
 * ============================================================
 * FIREBASE ADMIN
 * ============================================================
 */

function getAdminDb() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY_B64;

    if (!raw) {
      throw new Error(
        "Falta FIREBASE_SERVICE_ACCOUNT_KEY_B64"
      );
    }

    const serviceAccount = JSON.parse(
      Buffer.from(raw, "base64").toString("utf8")
    );

    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });

    console.log(
  "[MP FIREBASE PROJECT]",
  admin.app().options.projectId
);
  }

  return admin.firestore();

  
}

/**
 * ============================================================
 * ENDPOINT DE RECUPERACIÓN DE PAGO MERCADO PAGO
 * ============================================================
 *
 * Uso exclusivo administrativo.
 *
 * No crea inscripciones.
 * No genera cobros.
 * No crea preferencias.
 *
 * Consulta un pago existente y, si todas las validaciones
 * coinciden, actualiza el paymentAttempt y la inscripción.
 */


/**
 * ============================================================
 * ASIGNAR NÚMERO DE COMPETIDOR
 * Respeta números ya utilizados y rangos manuales reservados.
 * ============================================================
 */
async function allocateNumberTx(
  tx: FirebaseFirestore.Transaction,
  db: FirebaseFirestore.Firestore,
  carreraId: string,
  preferredNumber?: number,
  excludeInscripcionId?: string
): Promise<number> {
  // Documento compartido para serializar asignaciones de esta carrera.
  // Todos los procesos que asignen números deben usar este mismo documento.
  const allocatorRef = db
    .collection("numberAllocators")
    .doc(carreraId);

  // Todas las lecturas deben realizarse antes de cualquier escritura.
  const allocatorSnap = await tx.get(allocatorRef);

  const carreraRef = db.collection("carreras").doc(carreraId);
  const carreraSnap = await tx.get(carreraRef);

  if (!carreraSnap.exists) {
    throw new Error(`Carrera no existe: ${carreraId}`);
  }

  const maxCupo = Number(carreraSnap.get("maxCompetitors") || 0);

  // Obtener inscripciones de la carrera.
  const usedSnap = await tx.get(
    db.collection("inscripciones").where("carreraId", "==", carreraId)
  );

  const used = new Set<number>();

  usedSnap.docs.forEach((doc) => {
    // No comparar la inscripción consigo misma.
    if (doc.id === excludeInscripcionId) return;

    const data = doc.data();
    const status = String(data.paymentStatus || "")
      .trim()
      .toLowerCase();

    const confirmedStatuses = [
      "paid",
      "pagado",
      "approved",
      "aprobado",
      "manual",
    ];

    if (!confirmedStatuses.includes(status)) return;

    const rawNumber =
      data.competitorNumber ??
      data.ficha ??
      data.bib ??
      null;

    const number = Number(rawNumber);

    if (Number.isFinite(number) && number > 0) {
      used.add(number);
    }
  });

  // Obtener rangos manuales reservados que sigan vigentes.
  const tempSnap = await tx.get(
    db.collection("tempusuarios").where("carreraId", "==", carreraId)
  );

  const reserved = new Set<number>();
  const now = Date.now();

  tempSnap.docs.forEach((doc) => {
    const data = doc.data();
    const range = data.range;

    if (!range) return;

    const expiresAt = data.expiresAt;

    if (expiresAt) {
      let expiresMs = 0;

      if (
        typeof expiresAt === "object" &&
        typeof expiresAt.toDate === "function"
      ) {
        expiresMs = expiresAt.toDate().getTime();
      } else {
        expiresMs = new Date(expiresAt).getTime();
      }

      if (Number.isFinite(expiresMs) && expiresMs <= now) {
        return;
      }
    }

    const start = Number(range.start);
    const end = Number(range.end);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start <= 0 ||
      end < start
    ) {
      return;
    }

    for (let n = start; n <= end; n++) {
      reserved.add(n);
    }
  });

  // Si la inscripción ya tenía número, conservarlo solamente
  // cuando no esté asignado a otra inscripción confirmada.
  if (
    preferredNumber !== undefined &&
    Number.isFinite(preferredNumber) &&
    preferredNumber > 0
  ) {
    if (used.has(preferredNumber)) {
      throw new Error(
        `El número ${preferredNumber} ya está asignado a otra inscripción de la carrera ${carreraId}`
      );
    }

    const revision = Number(allocatorSnap.get("revision") || 0);

    // Esta escritura común provoca conflicto/reintento si otro
    // proceso intenta asignar simultáneamente en la misma carrera.
    tx.set(
      allocatorRef,
      {
        revision: revision + 1,
        updatedAt: Date.now(),
      },
      { merge: true }
    );

    return preferredNumber;
  }

  // Buscar el primer número libre respetando cupo y rangos reservados.
  const limit = maxCupo > 0 ? maxCupo : 100000;
  let assignedNumber = 0;

  for (let n = 1; n <= limit; n++) {
    if (!used.has(n) && !reserved.has(n)) {
      assignedNumber = n;
      break;
    }
  }

  if (!assignedNumber) {
    throw new Error(
      `Ya no hay números disponibles para la carrera ${carreraId}`
    );
  }

  const revision = Number(allocatorSnap.get("revision") || 0);

  tx.set(
    allocatorRef,
    {
      revision: revision + 1,
      updatedAt: Date.now(),
    },
    { merge: true }
  );

  return assignedNumber;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);

    return res.status(405).json({
      error: "Método no permitido",
    });
  }

  try {
    /**
     * ========================================================
     * 1. AUTORIZACIÓN CON SECRETO PRIVADO
     * ========================================================
     */

    const configuredSecret = String(
      process.env.MP_REPROCESS_SECRET || ""
    ).trim();

    const receivedSecret = String(
      req.headers["x-reprocess-secret"] || ""
    ).trim();

    if (!configuredSecret) {
      console.error(
        "[MP Reprocess] Falta MP_REPROCESS_SECRET"
      );

      return res.status(500).json({
        error: "Endpoint no configurado",
      });
    }

    if (
      !receivedSecret ||
      receivedSecret !== configuredSecret
    ) {
      return res.status(401).json({
        error: "No autorizado",
      });
    }

    /**
     * ========================================================
     * 2. RECIBIR IDENTIFICADORES
     * ========================================================
     */

    const paymentIdFromRequest = String(
  req.body?.paymentId || ""
).trim();

const attemptId = String(
  req.body?.attemptId || ""
).trim();

if (!attemptId) {
  return res.status(400).json({
    error: "Debes enviar attemptId",
  });
}

    const db = getAdminDb();

    /**
     * ========================================================
     * 3. OBTENER PAYMENT ATTEMPT
     * ========================================================
     */

    const attemptRef = db
      .collection("paymentAttempts")
      .doc(attemptId);

    const attemptSnap = await attemptRef.get();

    console.log("[MP DIAGNOSTICO FIREBASE]", {
  projectId: admin.app().options.projectId,
  database: db.databaseId,
  attemptId,
  exists: attemptSnap.exists,
});

    if (!attemptSnap.exists) {
      return res.status(404).json({
        error: "PaymentAttempt no encontrado",
      });
    }

    const attempt = attemptSnap.data()!;

    const externalReference = String(
  attempt.attemptId || attemptId
).trim();

if (!externalReference) {
  return res.status(409).json({
    error:
      "El PaymentAttempt no tiene una referencia externa válida",
  });
}

    /**
     * ========================================================
     * 4. VALIDAR PROVEEDOR
     * ========================================================
     */

    if (
      String(attempt.paymentProvider || "")
        .toLowerCase() !== "mercadopago"
    ) {
      return res.status(409).json({
        error:
          "El intento no pertenece a Mercado Pago",
      });
    }

    /**
     * ========================================================
     * 5. OBTENER ACCESS TOKEN DE LA CUENTA RECEPTORA
     * ========================================================
     */

    let accessToken = "";

    const recipient = String(
      attempt.recipient || "dhtime"
    ).toLowerCase();

    if (recipient === "organizer") {
      const organizerId = String(
        attempt.organizerId || ""
      ).trim();

      if (!organizerId) {
        return res.status(409).json({
          error:
            "El intento no tiene organizerId",
        });
      }

      const organizerSnap = await db
        .collection("organizadores")
        .doc(organizerId)
        .get();

      if (!organizerSnap.exists) {
        return res.status(404).json({
          error: "Organizador no encontrado",
        });
      }

      const organizer = organizerSnap.data()!;

      if (
        organizer.mercadoPagoStatus !== "connected"
      ) {
        return res.status(409).json({
          error:
            "La cuenta de Mercado Pago del organizador no está conectada",
        });
      }

      accessToken = String(
        organizer.mercadoPagoAccessToken || ""
      ).trim();

    } else {
      accessToken = String(
        process.env.MERCADOPAGO_ACCESS_TOKEN || ""
      ).trim();
    }

    if (!accessToken) {
      return res.status(500).json({
        error:
          "No se encontró el Access Token de la cuenta receptora",
      });
    }

   /**
 * ============================================================
 * 6. CONSULTAR EL PAGO REAL EN MERCADO PAGO
 * ============================================================
 */

let paymentId = paymentIdFromRequest;

// Si no recibimos paymentId, buscarlo por external_reference
if (!paymentId) {
  const searchUrl =
  "https://api.mercadopago.com/v1/payments/search?" +
  new URLSearchParams({
    limit: "50",
    sort: "date_created",
    criteria: "desc",
  }).toString();

  const searchResponse = await fetch(searchUrl, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });

  const searchData = await searchResponse.json();

  if (!searchResponse.ok) {
    console.error(
      "[MP Reprocess] Error buscando pago por external_reference",
      {
        status: searchResponse.status,
        data: searchData,
      }
    );

    return res.status(502).json({
      error:
        "Mercado Pago no permitió buscar los pagos",
    });
  }

  const results = Array.isArray(searchData?.results)
    ? searchData.results
    : [];

  // Buscar primero un pago que coincida exactamente
  // con el external_reference y el monto esperado.
  const expectedAmount = Number(
    attempt.expectedAmount
  );

  const matchingPayments = results.filter(
    (payment: any) => {
      const paymentExternalReference = String(
        payment?.external_reference || ""
      ).trim();

      const amount = Number(
        payment?.transaction_amount
      );

      return (
        paymentExternalReference === externalReference &&
        Number.isFinite(amount) &&
        Number.isFinite(expectedAmount) &&
        Math.round(amount * 100) ===
          Math.round(expectedAmount * 100)
      );
    }
  );

  if (matchingPayments.length === 0) {
  console.log(
    "[MP Reprocess] No hubo coincidencia exacta.",
    {
      attemptId,
      externalReference,
      expectedAmount,
      resultsFound: results.length,
      results,
    }
  );

  return res.status(404).json({
    error:
      "No se encontró coincidencia exacta por external_reference y monto",
    attemptId,
    externalReference,
    expectedAmount,
    resultsFound: results.length,
    payments: results.map((payment: any) => ({
      id: payment?.id,
      status: payment?.status,
      status_detail: payment?.status_detail,
      transaction_amount: payment?.transaction_amount,
      date_created: payment?.date_created,
      date_approved: payment?.date_approved,
      external_reference: payment?.external_reference,
      description: payment?.description,
      payment_type_id: payment?.payment_type_id,
      payment_method_id: payment?.payment_method_id,
      collector_id: payment?.collector_id,
      payer_email: payment?.payer?.email || null,
    })),
  });
}

  // Si hay varios, preferir uno aprobado.
  const approvedPayment =
    matchingPayments.find(
      (payment: any) =>
        String(payment?.status || "").toLowerCase() ===
        "approved"
    );

  const selectedPayment =
    approvedPayment || matchingPayments[0];

  paymentId = String(
    selectedPayment.id || ""
  ).trim();

  if (!paymentId) {
    return res.status(404).json({
      error:
        "Mercado Pago devolvió un pago pero no contiene un paymentId válido",
    });
  }

  console.log(
    "[MP Reprocess] Pago encontrado por external_reference",
    {
      attemptId,
      externalReference,
      paymentId,
      status: selectedPayment.status,
      amount: selectedPayment.transaction_amount,
    }
  );
}

// Ahora consultar el pago completo por su paymentId
const paymentResponse = await fetch(
  `https://api.mercadopago.com/v1/payments/${encodeURIComponent(
    paymentId
  )}`,
  {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  }
);

const payment = await paymentResponse.json();

if (!paymentResponse.ok) {
  console.error(
    "[MP Reprocess] Error consultando pago",
    {
      status: paymentResponse.status,
      message:
        payment?.message ||
        payment?.error ||
        "Error desconocido",
    }
  );

  return res.status(502).json({
    error:
      "Mercado Pago no permitió consultar el pago",
  });
}

    /**
     * ========================================================
     * 7. VALIDAR IDENTIDAD DEL PAGO
     * ========================================================
     */

    if (String(payment.id) !== paymentId) {
      return res.status(409).json({
        error: "El ID del pago no coincide",
      });
    }

    /**
     * El pago debe pertenecer exactamente
     * al paymentAttempt enviado.
     */

    const paymentExternalReference = String(
      payment.external_reference || ""
    ).trim();

    // El pago debe identificar el mismo intento y la misma inscripción.
    // Para este caso, Mercado Pago devuelve ambos datos en metadata.
    const paymentMetadataAttemptId = String(
      payment.metadata?.attempt_id || ""
    ).trim();

    const paymentMetadataInscripcionId = String(
      payment.metadata?.inscripcion_id || ""
    ).trim();

    const attemptInscripcionId = String(
      attempt.inscripcionId || ""
    ).trim();

    if (!attemptInscripcionId) {
      return res.status(409).json({
        error: "El PaymentAttempt no tiene inscripcionId",
      });
    }

    if (
      paymentMetadataAttemptId &&
      paymentMetadataAttemptId !== attemptId
    ) {
      return res.status(409).json({
        error: "El attempt_id del pago no coincide con el PaymentAttempt enviado",
        paymentAttemptId: attemptId,
        paymentMetadataAttemptId,
      });
    }

    if (
      paymentMetadataInscripcionId &&
      paymentMetadataInscripcionId !== attemptInscripcionId
    ) {
      return res.status(409).json({
        error: "La inscripción indicada por Mercado Pago no coincide con el PaymentAttempt",
        attemptInscripcionId,
        paymentMetadataInscripcionId,
      });
    }

const suppliedPaymentId = Boolean(paymentIdFromRequest);

// Cuando Mercado Pago nos entrega el pago mediante búsqueda,
// exigimos que external_reference coincida con el PaymentAttempt.
//
// Cuando el administrador proporciona directamente el paymentId,
// permitimos continuar aunque Mercado Pago tenga otra
// external_reference, pero las demás validaciones siguen siendo
// obligatorias.
if (
  !suppliedPaymentId &&
  paymentExternalReference !== attemptId
) {
  console.error(
    "[MP Reprocess] external_reference no coincide",
    {
      paymentId,
      attemptId,
      paymentExternalReference,
    }
  );

  return res.status(409).json({
    error:
      "El pago no corresponde al paymentAttempt indicado",
  });
}

    /**
     * ========================================================
     * 8. VALIDAR CUENTA RECEPTORA
     * ========================================================
     */

    const expectedSellerId = String(
      attempt.mercadoPagoUserId || ""
    ).trim();

    const paymentCollectorId = String(
      payment.collector_id || ""
    ).trim();

    if (
      !expectedSellerId ||
      paymentCollectorId !== expectedSellerId
    ) {
      return res.status(409).json({
        error:
          "La cuenta receptora del pago no coincide con el intento",
      });
    }

    /**
     * ========================================================
     * 9. VALIDAR MONEDA
     * ========================================================
     */

    const paymentCurrency = String(
      payment.currency_id || ""
    ).toUpperCase();

    const expectedCurrency = String(
      attempt.currency || "MXN"
    ).toUpperCase();

    if (paymentCurrency !== expectedCurrency) {
      return res.status(409).json({
        error: "La moneda del pago no coincide",
      });
    }

    /**
     * ========================================================
     * 10. VALIDAR MONTO
     * ========================================================
     */

    const transactionAmount = Number(
      payment.transaction_amount
    );

    const expectedAmount = Number(
      attempt.expectedAmount
    );

    if (
      !Number.isFinite(transactionAmount) ||
      !Number.isFinite(expectedAmount) ||
      transactionAmount <= 0 ||
      expectedAmount <= 0 ||
      Math.round(transactionAmount * 100) !==
        Math.round(expectedAmount * 100)
    ) {
      return res.status(409).json({
        error: "El monto del pago no coincide",
      });
    }

    /**
     * ========================================================
     * 11. VALIDAR PREFERENCE ID
     * ========================================================
     *
     * Si Mercado Pago devuelve preference_id,
     * debe coincidir.
     *
     * Si viene vacío, se permite continuar porque
     * external_reference, cuenta y monto ya fueron
     * verificados contra el intento existente.
     */

    const paymentPreferenceId = String(
      payment.preference_id || ""
    ).trim();

    const attemptPreferenceId = String(
      attempt.preferenceId || ""
    ).trim();

    if (
      paymentPreferenceId &&
      paymentPreferenceId !== attemptPreferenceId
    ) {
      return res.status(409).json({
        error:
          "El preferenceId del pago no coincide",
      });
    }

    /**
     * ========================================================
     * 12. VALIDAR QUE EL PAGO ESTÉ APROBADO
     * ========================================================
     */

    const paymentStatus = String(
      payment.status || ""
    ).toLowerCase();

    if (paymentStatus !== "approved") {
      return res.status(409).json({
        error: "El pago todavía no está aprobado",
        paymentStatus,
      });
    }

    /**
     * ========================================================
     * 13. BUSCAR INSCRIPCIÓN EXISTENTE
     * ========================================================
     */

    // No buscamos por inscripciones.paymentAttemptId porque puede conservar
    // el ID de un intento anterior. El vínculo autoritativo del intento
    // recuperado es paymentAttempts.inscripcionId.
    const inscripcionDoc = db
      .collection("inscripciones")
      .doc(attemptInscripcionId);

    const inscripcionSnap = await inscripcionDoc.get();

    if (!inscripcionSnap.exists) {
      return res.status(404).json({
        error: "No existe la inscripción indicada en paymentAttempts.inscripcionId",
        inscripcionId: attemptInscripcionId,
      });
    }

    const inscripcionData = inscripcionSnap.data()!;

    if (
      String(inscripcionData.carreraId || "") !==
      String(attempt.carreraId || "")
    ) {
      return res.status(409).json({
        error: "La carrera de la inscripción no coincide con la del PaymentAttempt",
      });
    }

    /**
     * ========================================================
     * 14. ACTUALIZACIÓN TRANSACCIONAL
     * ========================================================
     */

    let assignedNumber = 0;
    let repairedNumber = false;

    await db.runTransaction(async (transaction) => {
      const freshAttemptSnap = await transaction.get(attemptRef);
      const freshInscripcionSnap = await transaction.get(inscripcionDoc);

      if (!freshAttemptSnap.exists || !freshInscripcionSnap.exists) {
        throw new Error("El intento o la inscripción ya no existen");
      }

      const freshAttempt = freshAttemptSnap.data()!;
      const freshInscripcion = freshInscripcionSnap.data()!;

      if (
        String(freshAttempt.paymentProvider || "").toLowerCase() !== "mercadopago" ||
        String(freshAttempt.inscripcionId || "") !== inscripcionDoc.id ||
        String(freshAttempt.carreraId || "") !== String(freshInscripcion.carreraId || "")
      ) {
        throw new Error("El PaymentAttempt no corresponde a esta inscripción");
      }

      if (
        String(freshInscripcion.paymentStatus || "").trim().toLowerCase() === "paid" &&
        String(freshInscripcion.paymentId || "") !== paymentId
      ) {
        throw new Error("La inscripción ya fue pagada con otro pago");
      }

      const carreraId = String(
        freshInscripcion.carreraId || ""
      ).trim();

      if (!carreraId) {
        throw new Error("La inscripción no tiene carreraId");
      }

      const rawNumber =
        freshInscripcion.competitorNumber ??
        freshInscripcion.ficha ??
        freshInscripcion.bib ??
        null;

      const existingNumber =
        rawNumber === null ? 0 : Number(rawNumber);

      const hasExistingNumber =
        Number.isFinite(existingNumber) && existingNumber > 0;

      assignedNumber = await allocateNumberTx(
        transaction,
        db,
        carreraId,
        hasExistingNumber ? existingNumber : undefined,
        inscripcionDoc.id
      );

      repairedNumber = !hasExistingNumber;

      const now = admin.firestore.FieldValue.serverTimestamp();

      transaction.update(attemptRef, {
        status: "approved",
        paymentStatus: "approved",
        paymentId,
        preferenceId: paymentPreferenceId || attemptPreferenceId,
        paymentAmount: transactionAmount,
        paymentCurrency,
        approvedAt: now,
        updatedAt: now,
      });

      transaction.update(inscripcionDoc, {
        paymentStatus: "paid",
        paymentProvider: "mercadopago",
        paymentAttemptId: attemptId,
        paymentId,
        preferenceId: paymentPreferenceId || attemptPreferenceId,
        paymentMethod: payment.payment_method_id || null,
        paymentType: payment.payment_type_id || null,
        paymentApprovedAt: now,
        paymentAmount: transactionAmount,
        paymentCurrency,

        competitorNumber: assignedNumber,
        ficha: assignedNumber,
        bib: assignedNumber,

        updatedAt: now,
      });
    });

    /**
     * ========================================================
     * 15. RESPUESTA
     * ========================================================
     */

    return res.status(200).json({
      success: true,
      message:
        "Pago verificado y procesado correctamente",
      paymentId,
      attemptId,
      paymentStatus: "approved",
      competitorNumber: assignedNumber,
      numberRepaired: repairedNumber,
      inscripcionId: inscripcionDoc.id,
    });

  } catch (error: any) {
    console.error(
      "[MP Reprocess] Error:",
      error?.message || error
    );

    return res.status(500).json({
      error:
        error?.message ||
        "Error interno al reprocesar el pago",
    });
  }
}
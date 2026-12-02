
import type { NextApiRequest, NextApiResponse } from "next";
import { adminDb } from "@/lib/firebaseAdmin";

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método no permitido" });
  }

  try {
    // =====================================================
    // 1. SEGURIDAD: VALIDAR SECRETO DE RECUPERACIÓN
    // =====================================================
    const configuredSecret = process.env.RECUPERAR_MP_SECRET;
    const receivedSecret = req.headers["x-recovery-secret"];

    if (!configuredSecret || receivedSecret !== configuredSecret) {
      return res.status(401).json({ error: "No autorizado" });
    }

    // =====================================================
    // 2. RECIBIR PAYMENT ID
    // =====================================================
    const paymentId = String(req.body?.paymentId || "").trim();

    if (!paymentId) {
      return res.status(400).json({
        error: "Falta paymentId",
      });
    }

    // =====================================================
    // 3. CONSULTAR MERCADO PAGO
    // =====================================================
    const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;

    if (!accessToken) {
      return res.status(500).json({
        error: "MERCADOPAGO_ACCESS_TOKEN no configurado",
      });
    }

    const mpResponse = await fetch(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(
        paymentId
      )}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    const payment = await mpResponse.json();

    if (!mpResponse.ok) {
      return res.status(mpResponse.status).json({
        error: "No se pudo consultar el pago en Mercado Pago",
        detalle: payment?.message || payment,
      });
    }

    // =====================================================
    // 4. VALIDAR QUE EL PAGO ESTÉ APROBADO
    // =====================================================
    if (payment.status !== "approved") {
      return res.status(400).json({
        error: "El pago no está aprobado",
        status: payment.status,
        status_detail: payment.status_detail,
      });
    }

    // =====================================================
    // 5. BUSCAR SI YA EXISTE UNA INSCRIPCIÓN CON ESE PAGO
    // =====================================================
    const inscripcionesRef = adminDb.collection("inscripciones");

    const existente = await inscripcionesRef
      .where("paymentId", "==", String(paymentId))
      .limit(5)
      .get();

    if (!existente.empty) {
      return res.status(409).json({
        error: "Este pago ya está asociado a una inscripción",
        inscripciones: existente.docs.map((doc) => ({
          id: doc.id,
          paymentId: doc.data().paymentId,
          paymentStatus: doc.data().paymentStatus,
          competitorNumber: doc.data().competitorNumber,
          carreraId: doc.data().carreraId,
        })),
      });
    }

    // =====================================================
    // 6. DEVOLVER INFORMACIÓN DEL PAGO PARA RECONSTRUCCIÓN
    //    NO SE ESCRIBE NADA EN FIRESTORE
    // =====================================================
    return res.status(200).json({
      success: true,
      message:
        "Pago aprobado y sin inscripción localizada por paymentId. Información recuperada para revisión.",
      payment: {
        id: payment.id,
        status: payment.status,
        status_detail: payment.status_detail,
        transaction_amount: payment.transaction_amount,
        currency_id: payment.currency_id,
        date_approved: payment.date_approved,
        date_created: payment.date_created,
        payer: payment.payer,
        external_reference: payment.external_reference,
        metadata: payment.metadata,
        additional_info: payment.additional_info,
        collector_id: payment.collector_id,
        merchant_order_id: payment.order?.id,
        preference_id: payment.preference_id,
      },
    });
  } catch (error: any) {
    console.error("RECUPERAR INSCRIPCIÓN MP:", error);

    return res.status(500).json({
      error: "Error interno al consultar el pago",
      detalle: error?.message || "Error desconocido",
    });
  }
}

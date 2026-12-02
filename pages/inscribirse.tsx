import { useRouter } from "next/router";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Script from "next/script";
import { getAuth, onAuthStateChanged, User } from "firebase/auth";
import {
  doc,
  getDoc,
  collection,
  getDocs,
  query,
  where,
  Timestamp,
} from "firebase/firestore";
import { app, db } from "@/lib/firebase";
import {
  UserIcon,
  CalendarIcon,
  MapPinIcon,
  TicketIcon,
  ExclamationTriangleIcon,
  CheckCircleIcon,
  InformationCircleIcon,
} from "@heroicons/react/24/outline";
import type { Carrera as CarreraFull } from "@/types/carrera";

interface Categoria {
  nombre: string;
  minAge: number;
  maxAge: number;
  price: number;
}

interface Perfil {
  id: string;
  nombre: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  birthDate: Date;

  email: string;
  celular: string;
  ciudad: string;
  estado: string;
  pais: string;
  club: string;

  rama: string; // "Femenil" | "Varonil" | ""
}

function computeAge(birthDate: Date, basisDate: Date): number {
  let age = basisDate.getFullYear() - birthDate.getFullYear();
  const m = basisDate.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && basisDate.getDate() < birthDate.getDate())) age--;
  return age;
}

function safeDateFromAny(v: any): Date {
  if (!v) return new Date("2000-01-01T00:00:00");
  if (v instanceof Date) return v;
  if (v instanceof Timestamp) return v.toDate();
  if (typeof v?.toDate === "function") return v.toDate();
  const d = new Date(v);
  return isNaN(d.getTime()) ? new Date("2000-01-01T00:00:00") : d;
}

// ✅ parse seguro para "YYYY-MM-DD" (evita desfase por timezone)
function parseISODateYYYYMMDD(iso: any): Date {
  if (!iso || typeof iso !== "string") return new Date("2000-01-01T00:00:00");
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? new Date("2000-01-01T00:00:00") : d;
  }
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const day = Number(m[3]);
  return new Date(y, mo, day);
}

function fullName(nombre: string, paterno: string, materno: string) {
  return `${(nombre || "").trim()} ${(paterno || "").trim()} ${(materno || "").trim()}`
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeRama(v: any): "Femenil" | "Varonil" | "" {
  const raw = (v ?? "").toString().trim();
  if (!raw) return "";
  const low = raw.toLowerCase();
  if (low === "f" || low === "femenil" || low === "mujer" || low === "female")
    return "Femenil";
  if (low === "m" || low === "varonil" || low === "hombre" || low === "male")
    return "Varonil";
  return "" as any; // si viene raro, mejor vacío para forzar corrección
}

// UI tokens DH
const cardBase = "bg-white rounded-2xl border border-dh-purple/10 shadow-dh";
const selectBase =
  "w-full rounded-xl border border-dh-purple/15 bg-white px-3 py-2.5 text-dh-ink shadow-sm focus:outline-none focus:ring-2 focus:ring-dh-purple/40";
const labelBase = "block text-sm font-semibold text-dh-ink mb-2";
const pill =
  "inline-flex items-center gap-2 rounded-full border border-dh-purple/10 bg-dh-soft px-3 py-1 text-xs font-semibold text-gray-700";

export default function InscribirsePage() {
  const router = useRouter();
  const { carreraId, slug } = router.query;
  const auth = getAuth(app);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [carrera, setCarrera] = useState<CarreraFull | null>(null);

  const [perfiles, setPerfiles] = useState<Perfil[]>([]);
  const [perfilId, setPerfilId] = useState("");

  const [distancia, setDistancia] = useState("");
  const [categoriasPermitidas, setCategoriasPermitidas] = useState<Categoria[]>([]);
  const [categoria, setCategoria] = useState("");

  const [tallaPlayera, setTallaPlayera] = useState("");
  const [telefonoEmergencia, setTelefonoEmergencia] = useState("");

  const [edadPerfil, setEdadPerfil] = useState(0);
  const [mensaje, setMensaje] = useState("");
  const [procesando, setProcesando] = useState(false);

  // ✅ Rama fallback si el perfil no trae
  const [ramaManual, setRamaManual] = useState<"Femenil" | "Varonil" | "">("");

  const perfilSeleccionado = useMemo(
    () => perfiles.find((p) => p.id === perfilId) || null,
    [perfiles, perfilId]
  );

  const ramaPerfil = useMemo(
    () => normalizeRama(perfilSeleccionado?.rama),
    [perfilSeleccionado]
  );

  const ramaFinal = useMemo(() => {
    if (ramaPerfil) return ramaPerfil;
    return ramaManual;
  }, [ramaPerfil, ramaManual]);

  const ramaPendiente = useMemo(() => {
    // pendiente SOLO si el perfil está seleccionado y no trae rama
    return !!perfilSeleccionado && !ramaPerfil;
  }, [perfilSeleccionado, ramaPerfil]);

  // ✅ distancias seguras para toda la UI (evita undefined)
  const distancias = useMemo(() => {
    return (carrera?.distancias ?? []) as any[];
  }, [carrera]);


  // La selección de playera está activada por defecto
// para mantener compatibilidad con carreras anteriores.
const mostrarSeleccionPlayera =
  carrera?.mostrarSeleccionPlayera !== false;

  useEffect(() => {
  console.log("DIAGNÓSTICO PLAYERA:", {
    carreraId: carrera?.id,
    titulo: carrera?.titulo,
    mostrarSeleccionPlayera: carrera?.mostrarSeleccionPlayera,
    tipo: typeof carrera?.mostrarSeleccionPlayera,
    debeMostrar: carrera?.mostrarSeleccionPlayera !== false,
  });
}, [carrera]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, [auth]);

  // Carga carrera
  useEffect(() => {
  if (!carreraId && !slug) return;

  (async () => {
    try {
      // 🔹 1. Intentar con carreraId (flujo actual)
      if (carreraId) {
        const snap = await getDoc(doc(db, "carreras", carreraId as string));

        if (snap.exists()) {
          setCarrera({ id: snap.id, ...(snap.data() as any) } as CarreraFull);
          return;
        }
      }

      // 🔹 2. Intentar con slug
      if (slug) {
        const q = query(
          collection(db, "carreras"),
          where("slug", "==", slug)
        );

        const snapshot = await getDocs(q);

        if (!snapshot.empty) {
          const docData = snapshot.docs[0];
          setCarrera({ id: docData.id, ...(docData.data() as any) } as CarreraFull);
          return;
        }
      }

      // 💀 Nada encontrado
      setMensaje("Carrera no encontrada");
    } catch (e: any) {
      setMensaje(e?.message || "Error cargando carrera");
    }
  })();
}, [carreraId, slug]);

  // Carga perfiles
  useEffect(() => {
    if (!user) return;

    (async () => {
      try {
        const lista: Perfil[] = [];

        // perfil principal
        const udoc = await getDoc(doc(db, "usuarios", user.uid));
        if (udoc.exists()) {
          const d: any = udoc.data();
          const bd = safeDateFromAny(d.fechaNacimiento ?? d.birthDate);

          lista.push({
            id: user.uid,
            nombre: d.nombre || "",
            apellidoPaterno: d.apPaterno || d.apellidoPaterno || "",
            apellidoMaterno: d.apMaterno || d.apellidoMaterno || "",
            birthDate: bd,

            email: d.email || user.email || "",
            celular: d.celular || "",
            ciudad: d.ciudad || "",
            estado: d.estado || "",
            pais: d.pais || "México",
            club: d.club || "",
            rama: d.rama || d.sexo || "",
          });
        }

        // subperfiles
        const subSnap = await getDocs(collection(db, "usuarios", user.uid, "perfiles"));
        subSnap.forEach((d) => {
          const p: any = d.data();
          const bd = safeDateFromAny(p.fechaNacimiento ?? p.birthDate);

          lista.push({
            id: d.id,
            nombre: p.nombre || "",
            apellidoPaterno: p.apPaterno || p.apellidoPaterno || "",
            apellidoMaterno: p.apMaterno || p.apellidoMaterno || "",
            birthDate: bd,

            email: p.email || user.email || "",
            celular: p.celular || "",
            ciudad: p.ciudad || "",
            estado: p.estado || "",
            pais: p.pais || "México",
            club: p.club || "",
            rama: p.rama || p.sexo || "",
          });
        });

        setPerfiles(lista);
        if (lista.length) setPerfilId((prev) => prev || lista[0].id);
      } catch (e: any) {
        setMensaje(e?.message || "Error cargando perfiles");
      }
    })();
  }, [user]);

  // Calcula edad y categorías disponibles
  useEffect(() => {
    if (!carrera || !perfilId || !distancia) return;

    const perfil = perfiles.find((p) => p.id === perfilId);
    if (!perfil) return;

    const raceDate = parseISODateYYYYMMDD((carrera as any).fecha);
    const basisDate =
      carrera.ageBasis === "endOfYear"
        ? new Date(raceDate.getFullYear(), 11, 31)
        : raceDate;

    const edad = computeAge(perfil.birthDate, basisDate);
    setEdadPerfil(edad);

    const distObj = (distancias ?? []).find((d: any) => d.distancia === distancia);
    if (!distObj) {
      setCategoriasPermitidas([]);
      setCategoria("");
      return;
    }

    const cats = (distObj.categorias ?? []).filter(
      (c: any) => edad >= c.minAge && edad <= c.maxAge
    );

    setCategoriasPermitidas(cats);
    setCategoria("");
  }, [carrera, perfilId, distancia, perfiles, distancias]);

  // Si cambias de perfil, resetea rama manual
  useEffect(() => {
    setRamaManual("");
    setMensaje("");
  }, [perfilId]);

  const handlePagar = async () => {
    if (carreraFinalizada) {
  return setMensaje("Esta carrera ya finalizó. No es posible inscribirse.");
}
  setMensaje("");

  if (!user) return setMensaje("Inicia sesión para inscribirte.");
  if (!carrera || !perfilId || !distancia || !categoria) {
    return setMensaje("Completa todos los campos.");
  }

    if (mostrarSeleccionPlayera && !tallaPlayera) {
  return setMensaje("Selecciona una talla de playera.");
}

  if (!telefonoEmergencia) {
    return setMensaje("Ingresa un número de emergencia.");
  }

  if (telefonoEmergencia.length !== 10) {
    return setMensaje(
      "El número de emergencia debe tener 10 dígitos."
    );
  }

  const perfil = perfiles.find((p) => p.id === perfilId);
  if (!perfil) return setMensaje("Perfil inválido.");

  // ✅ ahora sí: si el perfil no trae rama, usamos la manual
  if (!ramaFinal) return setMensaje("Selecciona tu Rama para continuar.");

  // Validación snapshot mínimo
  const nombreCompleto = fullName(
    perfil.nombre,
    perfil.apellidoPaterno,
    perfil.apellidoMaterno
  );
  if (!nombreCompleto) return setMensaje("Tu perfil no tiene nombre completo.");
  if (!perfil.email) return setMensaje("Tu perfil no tiene email.");
  if (!perfil.celular) return setMensaje("Tu perfil no tiene celular.");
  if (!perfil.ciudad || !perfil.estado || !perfil.pais) {
    return setMensaje("Tu perfil debe tener ciudad/estado/país.");
  }

  setProcesando(true);

  try {
    // ✅ evita duplicados por owner + perfil
    const dup = await getDocs(
      query(
        collection(db, "inscripciones"),
        where("carreraId", "==", carrera.id),
        where("perfilOwner", "==", user.uid),
        where("perfilId", "==", perfilId)
      )
    );
    if (!dup.empty) {
      setMensaje("Ya estás inscrito en esta carrera con ese perfil.");
      return;
    }

    // ✅ precio neto (server calcula total final)
    const neto =
      categoriasPermitidas.find((c) => c.nombre === categoria)?.price ?? 0;
    if (!neto) return setMensaje("No se pudo determinar el precio de la categoría.");

    if (
      !confirm(
        `Vas a inscribirte en:\n- ${carrera.titulo}\n- ${distancia} / ${categoria}\n\nPrecio neto: $${neto.toFixed(
          2
        )} MXN (+ comisión e IVA en el cobro final).\n¿Continuar?`
      )
    ) {
      return;
    }

        // ============================================
    // Crear checkout (Stripe o Mercado Pago)
    // ============================================

    const paymentConfig = (carrera as any)?.paymentConfig;

    const paymentProvider =
      paymentConfig?.paymentProvider === "mercadopago"
        ? "mercadopago"
        : "stripe";

    const idToken = await user.getIdToken();

    // Device ID de Mercado Pago. Si el script aún está cargando,
    // esperamos brevemente; nunca bloqueamos el checkout si no está disponible.
    let deviceId = String(
      (window as any).MP_DEVICE_SESSION_ID || ""
    ).trim();

    if (paymentProvider === "mercadopago" && !deviceId) {
      const deadline = Date.now() + 2000;
      while (!deviceId && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        deviceId = String(
          (window as any).MP_DEVICE_SESSION_ID || ""
        ).trim();
      }
    }

const res = await fetch("/api/checkout_sessions", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${idToken}`,
    ...(paymentProvider === "mercadopago" && deviceId
      ? { "X-meli-session-id": deviceId }
      : {}),
  },
  body: JSON.stringify({
    carreraId: carrera.id,
    perfilId,
    categoria,
    distancia,
    rama: ramaFinal,
    tallaPlayera: mostrarSeleccionPlayera ? tallaPlayera : "",
telefonoEmergencia,
  }),
});

    const data = await res.json().catch(() => ({} as any));

    if (!res.ok) {
      const detalle =
        data?.code === "CUPO_AGOTADO"
          ? "La carrera ya alcanzó su cupo máximo. No es posible completar otra inscripción."
          : data?.error || `HTTP ${res.status}`;
      throw new Error(detalle);
    }

    // El servidor crea la inscripción y reserva el cupo antes de abrir el checkout.
    // No volver a crearla desde el navegador para evitar duplicados.
    if (!data?.inscripcionId || typeof data.inscripcionId !== "string") {
      throw new Error(
        "El servidor no devolvió el ID de la inscripción. No continúes con el pago."
      );
    }

    // ============================================
    // Validar respuesta según proveedor
    // ============================================

    let checkoutUrl: string;
let sessionId: string | undefined;
let preferenceId: string | undefined;
let attemptId: string | undefined;

    if (paymentProvider === "mercadopago") {
      // Mercado Pago
      checkoutUrl = data.init_point || data.url;
preferenceId = data.preferenceId;
attemptId = data.attemptId;

if (!attemptId) {
  throw new Error(
    "Mercado Pago no devolvió el ID del intento de pago."
  );
}

      if (!checkoutUrl || !preferenceId) {
        throw new Error(
          "Mercado Pago no devolvió init_point/preferenceId. " +
          (data?.error || "")
        );
      }
    } else {
      // Stripe
      checkoutUrl = data.url;
      sessionId = data.sessionId;

      if (!checkoutUrl || !sessionId) {
        throw new Error(
          "Stripe no devolvió url/sessionId. " +
          (data?.error || "")
        );
      }
    }

    // ============================================
    // Redirigir al checkout en la misma pestaña
    // ============================================

    window.location.href = checkoutUrl;

  } catch (err: any) {
    setMensaje("Error al iniciar pago: " + (err?.message || "desconocido"));
  } finally {
    setProcesando(false);
  }
};


  if (!carrera) {
    return (
      <div className="min-h-screen bg-dh-soft px-4 py-12">
        <div className="max-w-xl mx-auto text-center">
          <div className={`${cardBase} p-6`}>
            <p className="text-dh-ink font-semibold">{mensaje || "Cargando…"}</p>
            <p className="text-sm text-gray-500 mt-2">
              Si esto tarda mucho, revisa tu conexión o que exista el carreraId.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const abiertas = (carrera as any)?.inscripcionesAbiertas !== false;
  const pausaMsg =
    (carrera as any)?.inscripcionesMensaje || "Inscripciones pausadas temporalmente.";

  const fechaEventoDate = parseISODateYYYYMMDD((carrera as any).fecha);
const fechaEvento = fechaEventoDate.toLocaleDateString("es-MX");

  const today = new Date();
today.setHours(0, 0, 0, 0);

const carreraFinalizada = fechaEventoDate < today;

const resultadosUrl = (carrera as any)?.resultados?.url;
const resultadosPublicado = (carrera as any)?.resultados?.publicado === true;
const hayResultados = carreraFinalizada && resultadosPublicado && !!resultadosUrl;

  return (
  <div className="min-h-screen bg-dh-bg">
    <Script
      src="https://www.mercadopago.com/v2/security.js"
      strategy="afterInteractive"
      {...({ view: "checkout" } as any)}
    />
    {/* Banner */}
    {carrera.bannerUrl ? (
      <div className="relative w-full h-80">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${carrera.bannerUrl})` }}
        />
        <div className="absolute inset-0 bg-black/60" />
      </div>
    ) : (
      <div className="h-56 bg-gradient-to-r from-dh-purple to-dh-purpleDark" />
    )}

    <div className="max-w-6xl mx-auto px-4 -mt-20 relative z-10 pb-16">
      <div className="card p-8 space-y-10">

        {/* HEADER */}
        <div className="text-center space-y-3">
          <h1 className="text-4xl font-extrabold text-dh-ink">
            {carrera.titulo}
          </h1>
          <div className="flex flex-wrap justify-center gap-4 text-sm text-dh-muted">
            <span>{fechaEvento}</span>
            {carrera.lugar && <span>{carrera.lugar}</span>}
            {carrera.horaSalida && <span>{carrera.horaSalida}</span>}
          </div>
        </div>

        {!authReady ? (
          <div className="rounded-2xl border border-dh-purple/10 bg-white/5 p-8 text-center">
            <p className="font-semibold text-dh-ink">Verificando tu sesión…</p>
          </div>
        ) : !user ? (
          /* VISITANTE SIN SESIÓN */
          <div className="grid lg:grid-cols-3 gap-8 items-start">
            <div className="lg:col-span-2 space-y-6">
              <div className="rounded-2xl border border-dh-purple/15 bg-dh-purple/5 p-6 sm:p-8">
                <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-full bg-dh-purple/10 text-dh-purple">
                  <UserIcon className="h-6 w-6" />
                </div>
                <h2 className="text-2xl font-extrabold text-dh-ink">
                  ¡Prepárate para la carrera!
                </h2>
                <p className="mt-3 max-w-2xl text-dh-muted">
                  Para inscribirte en <strong>{carrera.titulo}</strong>, primero necesitas una cuenta DHTime.
                  Crea tu cuenta gratis y después podrás seleccionar tu perfil, distancia y categoría para completar tu inscripción.
                </p>
                <div className="mt-6 flex flex-col sm:flex-row gap-3">
                  <Link
                    href={`/signup?redirect=${encodeURIComponent(router.asPath)}`}
                    className="inline-flex items-center justify-center rounded-xl bg-dh-purple px-6 py-3 font-extrabold text-white shadow-sm transition hover:opacity-90"
                  >
                    Crear cuenta y continuar
                  </Link>
                  <Link
                    href={`/login?redirect=${encodeURIComponent(router.asPath)}`}
                    className="inline-flex items-center justify-center rounded-xl border border-dh-purple/20 px-6 py-3 font-bold text-dh-ink transition hover:bg-dh-purple/5"
                  >
                    Ya tengo cuenta · Iniciar sesión
                  </Link>
                </div>
                <p className="mt-3 text-xs text-dh-muted">
                  ¿Ya tienes cuenta? Inicia sesión para continuar con tu inscripción.
                </p>
              </div>

              <div className="card p-6">
                <h3 className="text-lg font-extrabold text-dh-ink">Información de la carrera</h3>
                <div className="mt-4 grid sm:grid-cols-2 gap-3 text-sm text-dh-muted">
                  <div className="flex items-start gap-2">
                    <CalendarIcon className="mt-0.5 h-5 w-5 shrink-0 text-dh-purple" />
                    <span><strong className="text-dh-ink">Fecha:</strong> {fechaEvento}</span>
                  </div>
                  {carrera.lugar && (
                    <div className="flex items-start gap-2">
                      <MapPinIcon className="mt-0.5 h-5 w-5 shrink-0 text-dh-purple" />
                      <span><strong className="text-dh-ink">Lugar:</strong> {carrera.lugar}</span>
                    </div>
                  )}
                  {carrera.horaSalida && (
                    <div className="flex items-start gap-2">
                      <TicketIcon className="mt-0.5 h-5 w-5 shrink-0 text-dh-purple" />
                      <span><strong className="text-dh-ink">Salida:</strong> {carrera.horaSalida}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <aside className="card p-6 space-y-4">
              <h3 className="font-extrabold text-dh-ink">Distancias y categorías</h3>
              {distancias.length ? (
                <div className="space-y-4">
                  {distancias.map((d: any, index: number) => (
                    <div key={`${d.distancia}-${index}`} className="border-b border-dh-purple/10 pb-3 last:border-0 last:pb-0">
                      <p className="font-bold text-dh-ink">{d.distancia}</p>
                      {Array.isArray(d.categorias) && d.categorias.length > 0 ? (
                        <ul className="mt-2 space-y-1.5 text-sm text-dh-muted">
                          {d.categorias.map((cat: any, catIndex: number) => (
                            <li key={`${cat.nombre}-${catIndex}`} className="flex justify-between gap-3">
                              <span>{cat.nombre}</span>
                              <span className="shrink-0 font-semibold text-dh-purple">${cat.price ?? "Por definir"}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-sm text-dh-muted">Categorías por confirmar</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-dh-muted">Próximamente se publicarán las distancias.</p>
              )}
              <div className="rounded-xl bg-dh-soft p-3 text-xs text-dh-muted">
                Los precios mostrados corresponden a la categoría. El total final se confirma durante el proceso de pago.
              </div>
            </aside>
          </div>
        ) : (
        <div className="space-y-10">

  {/* PERFIL */}
  <div className="space-y-3">
    <h2 className="text-xl font-bold text-dh-ink">
      1. Selecciona Perfil
    </h2>

    <div className="grid sm:grid-cols-2 gap-4">
      {perfiles.map((p) => (
        <button
          key={p.id}
          onClick={() => setPerfilId(p.id)}
          className={`p-5 rounded-2xl border transition text-left ${
            perfilId === p.id
              ? "border-dh-purple bg-dh-purple/5"
              : "border-dh-border hover:border-dh-purple/40"
          }`}
        >
          <div className="font-bold">
            {p.nombre} {p.apellidoPaterno}
          </div>

          <div className="text-sm text-dh-muted">
            {p.email}
          </div>
        </button>
      ))}
    </div>
  </div>


  {/* DISTANCIA */}
  {perfilId && (
    <div className="space-y-3">
      <h2 className="text-xl font-bold text-dh-ink">
        2. Selecciona Distancia
      </h2>

      <div className="grid sm:grid-cols-2 gap-4">
        {distancias.map((d: any) => (
          <button
            key={d.distancia}
            onClick={() => setDistancia(d.distancia)}
            className={`p-6 rounded-2xl border transition ${
              distancia === d.distancia
                ? "border-dh-purple bg-dh-purple/5"
                : "border-dh-border hover:border-dh-purple/40"
            }`}
          >
            <div className="text-lg font-bold">
              {d.distancia}
            </div>
          </button>
        ))}
      </div>
    </div>
  )}


  {/* CATEGORIA */}
  {distancia && (
    <div className="space-y-3">
      <h2 className="text-xl font-bold text-dh-ink">
        3. Selecciona Categoría
      </h2>

      <div className="grid md:grid-cols-2 gap-4">
        {categoriasPermitidas.map((cat) => (
          <button
            key={cat.nombre}
            onClick={() => setCategoria(cat.nombre)}
            className={`p-6 rounded-2xl border transition text-left ${
              categoria === cat.nombre
                ? "border-dh-purple bg-dh-purple/5"
                : "border-dh-border hover:border-dh-purple/40"
            }`}
          >
            <div className="font-bold">
              {cat.nombre}
            </div>

            <div className="text-sm text-dh-muted">
              {cat.minAge}-{cat.maxAge} años
            </div>

            <div className="text-xl font-extrabold mt-2 text-dh-purple">
              ${cat.price}
            </div>
          </button>
        ))}
      </div>
    </div>
  )}


  {/* DATOS ADICIONALES */}
  {categoria && (
    <div className="space-y-5">
      <h2 className="text-xl font-bold text-dh-ink">
        4. Datos adicionales
      </h2>

      <div className="grid md:grid-cols-2 gap-6">

        {/* TALLA */}
        {mostrarSeleccionPlayera && (
  <div className="rounded-2xl border border-dh-purple/15 bg-dh-purple/5 p-5">
    <label className={labelBase}>
      Talla de playera
    </label>

    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
      {["XS", "S", "M", "L", "XL", "XXL"].map((talla) => (
        <button
          key={talla}
          type="button"
          onClick={() => setTallaPlayera(talla)}
          className={`rounded-xl border px-3 py-3 font-bold transition ${
            tallaPlayera === talla
              ? "border-dh-purple bg-dh-purple text-white shadow-md"
              : "border-dh-purple/20 bg-white text-gray-900 hover:border-dh-purple hover:bg-dh-purple/5"
          }`}
        >
          {talla}
        </button>
      ))}
    </div>

    <div className="mt-4 rounded-xl bg-white/70 p-3 text-xs text-gray-600">
      <strong>Importante:</strong> esta talla se solicita
      únicamente con fines estadísticos para calcular la cantidad
      de playeras necesarias. La talla seleccionada{" "}
      <strong>no garantiza</strong> que se entregue esa talla
      durante el evento.
    </div>
  </div>
)}


        {/* TELÉFONO DE EMERGENCIA */}
        <div className="rounded-2xl border border-dh-purple/15 bg-dh-purple/5 p-5">
          <label className={labelBase}>
            Número de emergencia
          </label>

          <input
            type="tel"
            inputMode="numeric"
            maxLength={10}
            value={telefonoEmergencia}
            onChange={(e) =>
              setTelefonoEmergencia(
                e.target.value.replace(/\D/g, "").slice(0, 10)
              )
            }
            placeholder="Ej. 6681234567"
            className="w-full rounded-xl border border-dh-purple/20 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-dh-purple/40"
          />

          {telefonoEmergencia.length > 0 &&
  telefonoEmergencia.length !== 10 && (
    <p className="mt-2 text-sm font-semibold text-red-600">
      El teléfono debe tener exactamente 10 dígitos.
      Te faltan {10 - telefonoEmergencia.length} dígitos.
    </p>
  )}

          <p className="mt-3 text-xs text-dh-muted">
            Número telefónico de una persona a la que podamos contactar
            en caso de emergencia durante el evento.
          </p>
        </div>

      </div>
    </div>
  )}

          {/* RESUMEN */}
<div className="grid lg:grid-cols-2 gap-6 items-stretch">

  <div className="card p-6">
    <h3 className="text-xl font-extrabold text-dh-ink mb-5">
      Resumen de inscripción
    </h3>

    <div className="grid sm:grid-cols-2 gap-4 text-sm">

      <div>
        <span className="font-semibold text-dh-ink">
          Perfil
        </span>
        <p className="text-dh-muted mt-1">
          {perfilSeleccionado
            ? `${perfilSeleccionado.nombre} ${perfilSeleccionado.apellidoPaterno}`
            : "—"}
        </p>
      </div>

      <div>
        <span className="font-semibold text-dh-ink">
          Distancia
        </span>
        <p className="text-dh-muted mt-1">
          {distancia || "—"}
        </p>
      </div>

      <div>
        <span className="font-semibold text-dh-ink">
          Categoría
        </span>
        <p className="text-dh-muted mt-1">
          {categoria || "—"}
        </p>
      </div>

      {mostrarSeleccionPlayera && (
  <div>
    <span className="font-semibold text-dh-ink">
      Talla de playera
    </span>
    <p className="text-dh-muted mt-1">
      {tallaPlayera || "—"}
    </p>
  </div>
)}

      <div className="sm:col-span-2">
        <span className="font-semibold text-dh-ink">
          Número de emergencia
        </span>
        <p className="text-dh-muted mt-1">
          {telefonoEmergencia || "—"}
        </p>
      </div>

    </div>
  </div>

  {/* TOTAL Y BOTÓN */}
  <div className="card p-6 flex flex-col justify-between">

    <div>
      <p className="text-sm text-dh-muted">
        Precio de inscripción
      </p>

      <p className="mt-1 text-4xl font-extrabold text-dh-purple">
        $
        {categoriasPermitidas.find(
          (c) => c.nombre === categoria
        )?.price ?? 0}
      </p>

      <p className="mt-2 text-xs text-dh-muted">
        El total final se confirma durante el proceso de pago.
      </p>
    </div>

    <button
      onClick={handlePagar}
      disabled={
  carreraFinalizada ||
  !abiertas ||
  !perfilId ||
  !distancia ||
  !categoria ||
  (mostrarSeleccionPlayera && !tallaPlayera) ||
  telefonoEmergencia.length !== 10 ||
  procesando ||
  (ramaPendiente && !ramaManual)
}
      className={`mt-6 w-full py-4 rounded-2xl font-extrabold transition ${
        perfilId &&
distancia &&
categoria &&
(!mostrarSeleccionPlayera || tallaPlayera) &&
telefonoEmergencia.length === 10
          ? "bg-dh-purple text-white hover:opacity-95"
          : "bg-gray-300 text-gray-600 cursor-not-allowed"
      }`}
    >
      {procesando
        ? "Procesando..."
        : "Inscribirme y Pagar"}
    </button>

    {mensaje && (
  <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700">
    <p>{mensaje}</p>

    {mensaje === "Ya estás inscrito en esta carrera con ese perfil." && (
      <Link
        href="/mis-inscripciones"
        className="mt-2 inline-flex items-center gap-1 font-bold text-dh-purple underline underline-offset-2 hover:text-dh-purpleDark"
      >
        Ver mis inscripciones y completar mi pago →
      </Link>
    )}
  </div>
)}

  </div>

  </div>

  </div>
        )}
      </div>
    </div>
  </div>
);
}

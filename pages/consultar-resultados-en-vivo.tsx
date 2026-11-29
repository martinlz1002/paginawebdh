
import { useEffect, useMemo, useState } from "react";
import {
  collection,
  onSnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  MapPin,
  Flag,
  Loader2,
  AlertCircle,
  Trophy,
  RefreshCw,
  Activity,
  Radio,
} from "lucide-react";

interface Parcial {
  nombre?: string;
  Name?: string;
  distancia?: number;
  Distance?: number;
  hora?: any;
  tiempo?: any;
  Time?: any;
  registrado?: boolean;
  tieneLectura?: boolean;
  totalLecturas?: number;
  orden?: number;
  LapOrder?: number;
}

interface Competidor {
  numero?: string | number;
  nombre?: string;
  recorrido?: string;
  estatus?: string;
  status?: string;
  dsq?: boolean;
  motivoDsq?: string;
  parciales?: Parcial[];
  tiempoMeta?: any;
}

interface Evento {
  eventId?: number | string;
  nombreEvento?: string;
  actualizadoEn?: any;
  fechaActualizacion?: any;
  [key: string]: any;
}

function convertirFecha(valor: any): number {
  if (!valor) return 0;

  try {
    if (valor.toDate) return valor.toDate().getTime();
    if (valor instanceof Date) return valor.getTime();

    const fecha = new Date(valor);
    return isNaN(fecha.getTime()) ? 0 : fecha.getTime();
  } catch {
    return 0;
  }
}

function formatearHora(valor: any): string {
  if (!valor) return "";

  try {
    let fecha: Date;

    if (valor?.toDate) {
      fecha = valor.toDate();
    } else if (valor instanceof Date) {
      fecha = valor;
    } else {
      fecha = new Date(valor);
    }

    if (isNaN(fecha.getTime())) {
      return String(valor);
    }

    return fecha.toLocaleString("es-MX", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return String(valor);
  }
}

function obtenerEstado(c: Competidor): string {
  const estado = (
    c.estatus ||
    c.status ||
    ""
  ).toString().toUpperCase().trim();

  if (c.dsq === true || estado.includes("DESCALIFIC")) {
    return "DESCALIFICADO";
  }

  if (estado.includes("CALIFICADO")) {
    return "CALIFICADO";
  }

  return "EN PROCESO";
}

function obtenerNombreParcial(p: Parcial): string {
  return p.nombre || p.Name || "Parcial";
}

function obtenerHoraParcial(p: Parcial): any {
  return p.hora || p.tiempo || p.Time || null;
}

function tieneRegistro(p: Parcial): boolean {
  return (
    p.registrado === true ||
    p.tieneLectura === true ||
    (p.totalLecturas || 0) > 0 ||
    !!obtenerHoraParcial(p)
  );
}

function normalizarTexto(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export default function ConsultaResultadosEnVivo() {
  const [evento, setEvento] = useState<Evento | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [competidores, setCompetidores] = useState<Competidor[]>([]);
  const [numero, setNumero] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [cargandoEvento, setCargandoEvento] = useState(true);
  const [cargandoCompetidores, setCargandoCompetidores] = useState(false);
  const [error, setError] = useState("");

  // Detectar evento publicado más recientemente
  useEffect(() => {
    const ref = collection(db, "resultados_live");

    const unsubscribe = onSnapshot(
      ref,
      (snapshot) => {
        if (snapshot.empty) {
          setEvento(null);
          setEventId(null);
          setCargandoEvento(false);
          return;
        }

        const eventos = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })) as (Evento & { id: string })[];

        eventos.sort((a, b) => {
          const fechaA = convertirFecha(
            a.actualizadoEn || a.fechaActualizacion
          );

          const fechaB = convertirFecha(
            b.actualizadoEn || b.fechaActualizacion
          );

          return fechaB - fechaA;
        });

        const ultimo = eventos[0];

        setEvento(ultimo);
        setEventId(ultimo.id);
        setCargandoEvento(false);
        setError("");
      },
      (err) => {
        console.error("Error detectando evento:", err);
        setError("No fue posible detectar el evento.");
        setCargandoEvento(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // Leer competidores del evento seleccionado
  useEffect(() => {
    if (!eventId) {
      setCompetidores([]);
      return;
    }

    setCargandoCompetidores(true);
    setError("");

    const ref = collection(
      db,
      "resultados_live",
      eventId,
      "competidores"
    );

    const unsubscribe = onSnapshot(
      ref,
      (snapshot) => {
        const datos = snapshot.docs.map((doc) => ({
          ...doc.data(),
        })) as Competidor[];

        setCompetidores(datos);
        setCargandoCompetidores(false);
      },
      (err) => {
        console.error("Error leyendo competidores:", err);
        setError("No fue posible cargar los competidores.");
        setCargandoCompetidores(false);
      }
    );

    return () => unsubscribe();
  }, [eventId]);

  // Búsqueda instantánea y ordenada por relevancia
  const resultados = useMemo(() => {
    const texto = normalizarTexto(busqueda);

    if (!texto) return [];

    const coincidencias = competidores.filter((c) => {
      const num = String(c.numero ?? "").toLowerCase();
      const nombre = normalizarTexto(c.nombre || "");

      return num.includes(texto) || nombre.includes(texto);
    });

    return coincidencias.sort((a, b) => {
      const numeroA = String(a.numero ?? "").toLowerCase();
      const numeroB = String(b.numero ?? "").toLowerCase();

      const nombreA = normalizarTexto(a.nombre || "");
      const nombreB = normalizarTexto(b.nombre || "");

      // Prioridad 1: Número exacto
      const exactoA = numeroA === texto ? 0 : 1;
      const exactoB = numeroB === texto ? 0 : 1;

      if (exactoA !== exactoB) {
        return exactoA - exactoB;
      }

      // Prioridad 2: Número que comienza con la búsqueda
      const inicioNumeroA = numeroA.startsWith(texto) ? 0 : 1;
      const inicioNumeroB = numeroB.startsWith(texto) ? 0 : 1;

      if (inicioNumeroA !== inicioNumeroB) {
        return inicioNumeroA - inicioNumeroB;
      }

      // Prioridad 3: Nombre que comienza con la búsqueda
      const inicioNombreA = nombreA.startsWith(texto) ? 0 : 1;
      const inicioNombreB = nombreB.startsWith(texto) ? 0 : 1;

      if (inicioNombreA !== inicioNombreB) {
        return inicioNombreA - inicioNombreB;
      }

      // Prioridad 4: Número que contiene la búsqueda
      const contieneNumeroA = numeroA.includes(texto) ? 0 : 1;
      const contieneNumeroB = numeroB.includes(texto) ? 0 : 1;

      if (contieneNumeroA !== contieneNumeroB) {
        return contieneNumeroA - contieneNumeroB;
      }

      // Prioridad 5: Nombre que contiene la búsqueda
      const contieneNombreA = nombreA.includes(texto) ? 0 : 1;
      const contieneNombreB = nombreB.includes(texto) ? 0 : 1;

      return contieneNombreA - contieneNombreB;
    });
  }, [busqueda, competidores]);

  // El input actualiza la búsqueda en tiempo real
  function actualizarBusqueda(valor: string) {
    setNumero(valor);
    setBusqueda(valor);
  }

  function buscar(e: React.FormEvent) {
    e.preventDefault();
    setBusqueda(numero.trim());
  }

  const eventoNombre =
    evento?.nombreEvento ||
    evento?.Name ||
    "Resultados en vivo";

  const totalCompetidores = competidores.length;

  const calificados = competidores.filter(
    (c) => obtenerEstado(c) === "CALIFICADO"
  ).length;

  const descalificados = competidores.filter(
    (c) => obtenerEstado(c) === "DESCALIFICADO"
  ).length;

  const enProceso = totalCompetidores - calificados - descalificados;

  return (
    <main className="relative min-h-screen px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-5xl">

        {/* CABECERA */}
        <header className="mb-10 text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-dh-purple/30 bg-dh-purple/10 px-4 py-2 text-sm font-semibold text-purple-300">
            <Radio className="h-4 w-4 animate-pulse" />
            Consulta en tiempo real
          </div>

          <h1 className="text-4xl font-black tracking-tight sm:text-6xl">
            Resultados{" "}
            <span className="text-dh-purple">
              en vivo
            </span>
          </h1>

          <p className="mx-auto mt-4 max-w-xl text-sm text-gray-400 sm:text-base">
            Consulta tu recorrido, parciales y resultado oficial
            de carrera.
          </p>
        </header>

        {/* EVENTO */}
        <section className="relative mb-6 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#191522] via-[#15141c] to-[#0f0f14] p-6 shadow-xl sm:p-8">
          <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-dh-purple/20 blur-3xl" />

          <div className="relative">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-purple-300">
              <Trophy className="h-4 w-4" />
              Evento
            </div>

            {cargandoEvento ? (
              <div className="mt-5 flex items-center gap-3 text-gray-400">
                <Loader2 className="h-5 w-5 animate-spin" />
                Detectando evento...
              </div>
            ) : (
              <h2 className="mt-3 text-2xl font-black text-white sm:text-3xl">
                {eventoNombre}
              </h2>
            )}

            <div className="mt-5 flex items-center gap-2 text-sm text-gray-400">
              <span className="relative flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
              </span>

              Sincronización activa
            </div>
          </div>
        </section>

        {/* ESTADÍSTICAS */}
        {!cargandoCompetidores && eventId && (
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <p className="text-xs text-gray-400">
                Participantes
              </p>
              <p className="mt-2 text-2xl font-black text-white">
                {totalCompetidores}
              </p>
            </div>

            <div className="rounded-2xl border border-green-500/20 bg-green-500/[0.05] p-4">
              <p className="text-xs text-green-400">
                Calificados
              </p>
              <p className="mt-2 text-2xl font-black text-green-400">
                {calificados}
              </p>
            </div>

            <div className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.05] p-4">
              <p className="text-xs text-amber-400">
                En proceso
              </p>
              <p className="mt-2 text-2xl font-black text-amber-400">
                {enProceso}
              </p>
            </div>

            <div className="rounded-2xl border border-red-500/20 bg-red-500/[0.05] p-4">
              <p className="text-xs text-red-400">
                Descalificados
              </p>
              <p className="mt-2 text-2xl font-black text-red-400">
                {descalificados}
              </p>
            </div>
          </div>
        )}

        {/* BUSCADOR */}
        <section className="mb-8 rounded-3xl border border-white/10 bg-[#17161d] p-5 shadow-xl sm:p-8">
          <form onSubmit={buscar}>
            <label
              htmlFor="numero"
              className="mb-3 block text-sm font-bold text-white"
            >
              Busca tu número o nombre
            </label>

            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" />

                <input
                  id="numero"
                  type="text"
                  value={numero}
                  onChange={(e) => actualizarBusqueda(e.target.value)}
                  placeholder="Ej. 1180 o tu nombre"
                  autoComplete="off"
                  className="w-full rounded-2xl border border-white/10 bg-[#0c0c0f] py-4 pl-12 pr-4 text-base text-white outline-none transition placeholder:text-gray-500 focus:border-dh-purple focus:ring-2 focus:ring-dh-purple/20"
                />
              </div>

              <button
                type="submit"
                disabled={!numero.trim()}
                className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-dh-purple to-purple-500 px-8 py-4 font-bold text-white shadow-lg shadow-purple-900/20 transition hover:scale-[1.02] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Search className="h-5 w-5" />
                Buscar resultado
              </button>
            </div>
          </form>

          <p className="mt-3 text-xs text-gray-500">
            Los resultados aparecen automáticamente conforme escribes.
          </p>
        </section>

        {/* CARGANDO */}
        {(cargandoEvento || cargandoCompetidores) && (
          <div className="flex items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-gray-400">
            <Loader2 className="h-6 w-6 animate-spin text-dh-purple" />
            Sincronizando resultados...
          </div>
        )}

        {/* ERROR */}
        {error && (
          <div className="mb-6 rounded-2xl border border-red-500/20 bg-red-500/10 p-5 text-center text-red-300">
            <AlertCircle className="mx-auto mb-3 h-7 w-7" />
            {error}
          </div>
        )}

        {/* SIN EVENTO */}
        {!cargandoEvento && !eventId && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-10 text-center">
            <Trophy className="mx-auto mb-4 h-12 w-12 text-gray-500" />

            <h2 className="text-xl font-bold text-white">
              No hay resultados disponibles
            </h2>

            <p className="mt-3 text-gray-400">
              Aún no se ha publicado ningún evento.
            </p>
          </div>
        )}

        {/* RESULTADOS */}
        {busqueda.trim() !== "" &&
          !cargandoCompetidores &&
          !error && (
            <div className="space-y-6">

              {resultados.length === 0 && (
                <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-10 text-center">
                  <Search className="mx-auto mb-4 h-12 w-12 text-gray-500" />

                  <h2 className="text-xl font-bold text-white">
                    No encontramos resultados
                  </h2>

                  <p className="mt-3 text-gray-400">
                    Verifica el número o nombre e intenta nuevamente.
                  </p>
                </div>
              )}

              {resultados.map((competidor, index) => {
                const estado = obtenerEstado(competidor);
                const calificado = estado === "CALIFICADO";
                const descalificado = estado === "DESCALIFICADO";

                const parciales = [
                  ...(competidor.parciales || []),
                ].sort(
                  (a, b) =>
                    (a.orden || a.LapOrder || 0) -
                    (b.orden || b.LapOrder || 0)
                );

                const registrados = parciales.filter(
                  tieneRegistro
                ).length;

                const progreso =
                  parciales.length > 0
                    ? Math.round(
                        (registrados / parciales.length) * 100
                      )
                    : 0;

                return (
                  <article
                    key={`${competidor.numero}-${index}`}
                    className="overflow-hidden rounded-3xl border border-white/10 bg-[#17161d] shadow-2xl"
                  >
                    {/* ESTATUS */}
                    <div
                      className={`relative overflow-hidden p-7 text-center sm:p-10 ${
                        calificado
                          ? "bg-gradient-to-br from-green-950/70 to-green-900/20"
                          : descalificado
                          ? "bg-gradient-to-br from-red-950/70 to-red-900/20"
                          : "bg-gradient-to-br from-amber-950/70 to-amber-900/20"
                      }`}
                    >
                      <div className="pointer-events-none absolute inset-0 opacity-20">
                        <div className="absolute -right-20 -top-20 h-60 w-60 rounded-full bg-current blur-3xl" />
                      </div>

                      <div className="relative">
                        {calificado ? (
                          <CheckCircle2 className="mx-auto mb-4 h-16 w-16 text-green-400 sm:h-20 sm:w-20" />
                        ) : descalificado ? (
                          <XCircle className="mx-auto mb-4 h-16 w-16 text-red-400 sm:h-20 sm:w-20" />
                        ) : (
                          <Clock className="mx-auto mb-4 h-16 w-16 text-amber-400 sm:h-20 sm:w-20" />
                        )}

                        <h2
                          className={`text-3xl font-black tracking-tight sm:text-5xl ${
                            calificado
                              ? "text-green-400"
                              : descalificado
                              ? "text-red-400"
                              : "text-amber-400"
                          }`}
                        >
                          {estado}
                        </h2>

                        <p
                          className={`mt-3 text-sm sm:text-base ${
                            calificado
                              ? "text-green-300"
                              : descalificado
                              ? "text-red-300"
                              : "text-amber-300"
                          }`}
                        >
                          {calificado
                            ? "¡Felicidades! Tu resultado está calificado."
                            : descalificado
                            ? "Tu resultado registra una descalificación."
                            : "Tu recorrido todavía está en proceso."}
                        </p>
                      </div>
                    </div>

                    {/* DATOS DEL COMPETIDOR */}
                    <div className="p-5 sm:p-8">
                      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-xs font-bold uppercase tracking-widest text-gray-500">
                            Competidor
                          </p>

                          <h3 className="mt-2 text-xl font-black text-white sm:text-3xl">
                            {competidor.nombre || "Competidor"}
                          </h3>
                        </div>

                        <div className="flex flex-wrap gap-3">
                          <div className="flex items-center gap-2 rounded-xl border border-dh-purple/20 bg-dh-purple/10 px-4 py-3 text-purple-300">
                            <Flag className="h-4 w-4" />
                            <span className="font-bold">
                              #{competidor.numero}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-gray-300">
                            <MapPin className="h-4 w-4 text-dh-purple" />
                            <span className="font-bold">
                              {competidor.recorrido || "Recorrido"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* PROGRESO */}
                      {parciales.length > 0 && (
                        <div className="mt-7 rounded-2xl border border-white/10 bg-black/20 p-4 sm:p-5">
                          <div className="mb-3 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2 text-sm font-semibold text-gray-300">
                              <Activity className="h-4 w-4 text-dh-purple" />
                              Progreso de parciales
                            </div>

                            <span className="text-sm font-bold text-white">
                              {registrados}/{parciales.length}
                            </span>
                          </div>

                          <div className="h-3 overflow-hidden rounded-full bg-white/10">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                calificado
                                  ? "bg-green-500"
                                  : descalificado
                                  ? "bg-red-500"
                                  : "bg-gradient-to-r from-dh-purple to-purple-400"
                              }`}
                              style={{
                                width: `${progreso}%`,
                              }}
                            />
                          </div>

                          <p className="mt-2 text-right text-xs text-gray-500">
                            {progreso}% completado
                          </p>
                        </div>
                      )}

                      {/* MOTIVO DQ */}
                      {descalificado && competidor.motivoDsq && (
                        <div className="mt-6 rounded-2xl border border-red-500/20 bg-red-500/10 p-5">
                          <div className="flex items-center gap-2 font-bold text-red-400">
                            <AlertCircle className="h-5 w-5" />
                            Motivo de descalificación
                          </div>

                          <p className="mt-2 text-red-300">
                            {competidor.motivoDsq}
                          </p>
                        </div>
                      )}

                      {/* PARCIALES */}
                      <div className="mt-8">
                        <div className="mb-5 flex items-center justify-between">
                          <h4 className="text-lg font-black text-white sm:text-xl">
                            Parciales
                          </h4>

                          <span className="rounded-lg bg-white/[0.05] px-3 py-1 text-xs font-semibold text-gray-400">
                            {registrados} registrados
                          </span>
                        </div>

                        {parciales.length === 0 ? (
                          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5 text-gray-500">
                            No hay información de parciales.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {parciales.map((parcial, i) => {
                              const registrado = tieneRegistro(parcial);

                              return (
                                <div
                                  key={i}
                                  className={`relative overflow-hidden rounded-2xl border p-4 sm:p-5 ${
                                    registrado
                                      ? "border-green-500/15 bg-green-500/[0.03]"
                                      : "border-white/10 bg-white/[0.02]"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-4">
                                    <div className="flex items-center gap-3">
                                      <div
                                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                                          registrado
                                            ? "bg-green-500/10 text-green-400"
                                            : "bg-white/[0.05] text-gray-500"
                                        }`}
                                      >
                                        {registrado ? (
                                          <CheckCircle2 className="h-5 w-5" />
                                        ) : (
                                          <Clock className="h-5 w-5" />
                                        )}
                                      </div>

                                      <div>
                                        <p className="font-bold text-white">
                                          {obtenerNombreParcial(parcial)}
                                        </p>

                                        {typeof parcial.distancia === "number" && (
                                          <p className="mt-1 text-xs text-gray-500">
                                            {parcial.distancia.toLocaleString(
                                              "es-MX"
                                            )}{" "}
                                            m
                                          </p>
                                        )}

                                        {typeof parcial.Distance === "number" &&
                                          typeof parcial.distancia !== "number" && (
                                            <p className="mt-1 text-xs text-gray-500">
                                              {parcial.Distance.toLocaleString(
                                                "es-MX"
                                              )}{" "}
                                              m
                                            </p>
                                          )}
                                      </div>
                                    </div>

                                    <span
                                      className={`rounded-full px-3 py-1.5 text-[10px] font-black tracking-wider sm:text-xs ${
                                        registrado
                                          ? "bg-green-500/10 text-green-400"
                                          : "bg-white/[0.05] text-gray-500"
                                      }`}
                                    >
                                      {registrado
                                        ? "REGISTRADO"
                                        : "PENDIENTE"}
                                    </span>
                                  </div>

                                  {registrado &&
                                    obtenerHoraParcial(parcial) && (
                                      <div className="mt-4 flex items-center gap-2 border-t border-white/5 pt-3 text-sm text-gray-400">
                                        <Clock className="h-4 w-4 text-dh-purple" />

                                        {formatearHora(
                                          obtenerHoraParcial(parcial)
                                        )}
                                      </div>
                                    )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

        {/* PIE */}
        <footer className="mt-12 border-t border-white/5 pt-8 text-center">
          <div className="flex items-center justify-center gap-2 text-sm text-gray-500">
            <RefreshCw className="h-4 w-4 text-dh-purple" />
            <span>Resultados sincronizados con DHTime</span>
          </div>

          <p className="mt-3 text-xs text-gray-600">
            Información actualizada en tiempo real.
          </p>
        </footer>
      </div>
    </main>
  );
}

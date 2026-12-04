import React, { useEffect, useMemo, useState } from "react";
import {
  collection,
  getDocs,
  query,
  where,
  doc,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { CarreraData } from "@/types/carrera";
import * as XLSX from "xlsx";
import {
  ArrowDownTrayIcon,
  DocumentArrowDownIcon,
  PencilSquareIcon,
  XMarkIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  ArrowsUpDownIcon,
  ChevronUpIcon,
  ChevronDownIcon,
} from "@heroicons/react/24/outline";
import generarPDF from "@/lib/pdfConfirmacion";

interface CarreraItem extends CarreraData {
  id: string;
}

interface PerfilData {
  nombre?: string;
  paterno?: string;
  materno?: string;
  nombres?: string;

  rama?: string;
  ruta?: string;

  celular?: string;
  email?: string;

  pais?: string;
  estado?: string;
  ciudad?: string;
  club?: string;

  fechaNacimiento?: Date | null;
  edad?: number;
}

interface InscripcionItem {
  id: string;
  perfil: PerfilData;

  categoria: string;
  ruta?: string;
  rama?: string;

  tallaPlayera?: string;
telefonoEmergencia?: string;

  timestamp: Date;
  sessionId?: string | null;
  paymentStatus?: string;
  paymentProvider?: string;
  paymentMethod?: string;
  paymentType?: string;
  paymentAmount?: number | null;
  registrationPrice?: number | null;
  neto?: number | null;
  comisionDHTime?: number | null;
  totalCobrado?: number | null;
  paymentId?: string | null;
  paymentIntentId?: string | null;
  paymentApprovedAt?: Date | null;
  cardBrand?: string | null;
  cardLast4?: string | null;
  cardFunding?: string | null;

  competitorNumber: number;
  ficha?: number | null;
  bib?: number | null;
}

type RawData = Record<string, any>;

function fullName(nombre?: string, paterno?: string, materno?: string) {
  return `${(nombre || "").trim()} ${(paterno || "").trim()} ${(materno || "").trim()}`
    .replace(/\s+/g, " ")
    .trim();
}

// Obtiene el precio ACTUAL configurado para la distancia y categoría
// de la inscripción. No utiliza el precio histórico guardado al pagar.
function getPrecioActualInscripcion(
  carrera: CarreraData | null | undefined,
  ruta?: string,
  categoria?: string
): number | null {
  if (!carrera || !Array.isArray((carrera as any).distancias)) return null;

  const normalizar = (valor: unknown) =>
    String(valor ?? "")
      .trim()
      .toLocaleLowerCase("es-MX")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const distancia = (carrera as any).distancias.find(
    (d: any) => normalizar(d.distancia) === normalizar(ruta)
  );
  if (!distancia || !Array.isArray(distancia.categorias)) return null;

  const categoriaActual = distancia.categorias.find(
    (c: any) => normalizar(c.nombre) === normalizar(categoria)
  );
  if (!categoriaActual) return null;

  const precio = Number(categoriaActual.price);
  return Number.isFinite(precio) && precio >= 0 ? precio : null;
}

function safeDateFromAny(v: any): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (v instanceof Timestamp) return v.toDate();
  if (typeof v?.toDate === "function") return v.toDate();
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d : null;
}

const VEINTICUATRO_HORAS = 24 * 60 * 60 * 1000;

function esPendienteVencido(inscripcion: InscripcionItem, ahora: number): boolean {
  if (String(inscripcion.paymentStatus ?? "").toLowerCase() !== "pending") return false;
  const fecha = safeDateFromAny(inscripcion.timestamp);
  if (!fecha) return false;
  return ahora - fecha.getTime() >= VEINTICUATRO_HORAS;
}

function computeAge(birthDate: Date, basisDate: Date): number {
  let age = basisDate.getFullYear() - birthDate.getFullYear();
  const m = basisDate.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && basisDate.getDate() < birthDate.getDate())) age--;
  return age;
}

function pickNumber(raw: any): number {
  const n =
    (typeof raw.competitorNumber === "number" && raw.competitorNumber > 0 && raw.competitorNumber) ||
    (typeof raw.ficha === "number" && raw.ficha > 0 && raw.ficha) ||
    (typeof raw.bib === "number" && raw.bib > 0 && raw.bib) ||
    (Number(raw.competitorNumber) > 0 ? Number(raw.competitorNumber) : 0) ||
    (Number(raw.ficha) > 0 ? Number(raw.ficha) : 0) ||
    (Number(raw.bib) > 0 ? Number(raw.bib) : 0) ||
    0;

  return Number.isFinite(n) ? n : 0;
}

// UI tokens DH
const pageWrap = "min-h-screen bg-dh-soft";
const cardBase = "bg-white rounded-2xl border border-dh-purple/10 shadow-dh";
const labelBase = "block text-sm font-semibold text-dh-ink mb-2";
const selectBase =
  "w-full rounded-xl border border-dh-purple/15 bg-white px-3 py-2.5 text-dh-ink shadow-sm focus:outline-none focus:ring-2 focus:ring-dh-purple/40";
const inputBase =
  "w-full rounded-xl border border-dh-purple/15 bg-white px-3 py-2.5 text-dh-ink shadow-sm focus:outline-none focus:ring-2 focus:ring-dh-purple/40";
const btnBase =
  "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-extrabold transition disabled:opacity-50 disabled:cursor-not-allowed";

function statusLabel(s?: string) {
  if (s === "paid") return "Pagado";
  if (s === "pending") return "Pendiente";
  if (s === "manual") return "Manual";
  if (s === "expired") return "Expirado";
  if (s === "unpaid") return "No pagado";
  if (s === "failed") return "Fallido";
  return s || "Desconocido";
}

function statusPillClass(s?: string) {
  if (s === "paid") return "bg-dh-purple/15 text-dh-ink border-dh-purple/30";
  if (s === "pending") return "bg-yellow-50 text-yellow-900 border-yellow-200";
  if (s === "manual") return "bg-blue-50 text-blue-900 border-blue-200";
  if (s === "expired") return "bg-orange-50 text-orange-900 border-orange-200";
  if (s === "unpaid" || s === "failed") return "bg-red-50 text-red-900 border-red-200";
  return "bg-gray-50 text-gray-800 border-gray-200";
}

type SortKey =
  | "competitorNumber"
  | "nombres"
  | "rama"
  | "ruta"
  | "categoria"
  | "edad"
  | "celular"
  | "paymentStatus"
  | "timestamp";

export default function AdminInscripcionesView() {
  const [carreras, setCarreras] = useState<CarreraItem[]>([]);
  const [selectedCarrera, setSelectedCarrera] = useState("");
  const [inscripciones, setInscripciones] = useState<InscripcionItem[]>([]);
  const [loading, setLoading] = useState(false);

  const [ahora, setAhora] = useState(Date.now());

  useEffect(() => {
    const interval = window.setInterval(() => setAhora(Date.now()), 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  const [statusFilter, setStatusFilter] = useState<
    "all" | "paid" | "pending" | "manual" | "expired" | "unpaid" | "failed"
  >("all");

  // ✅ Buscador
  const [search, setSearch] = useState("");

  // ✅ Ordenador
  const [sortKey, setSortKey] = useState<SortKey>("competitorNumber");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pdfLoadingId, setPdfLoadingId] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editing, setEditing] = useState<InscripcionItem | null>(null);
  const [activeTab, setActiveTab] = useState<"datos" | "carrera" | "pago">("datos");

  const [confirmSave, setConfirmSave] = useState(false);

  const [form, setForm] = useState({
    competitorNumber: 0,
    ficha: 0,
    bib: 0,

    nombre: "",
    paterno: "",
    materno: "",
    nombres: "",

    rama: "",
    ruta: "",
    categoria: "",

    tallaPlayera: "",
telefonoEmergencia: "",

    email: "",
    celular: "",
    pais: "",
    estado: "",
    ciudad: "",
    club: "",

    fechaNacimiento: "",
    paymentStatus: "paid"
  });

  const selectedCarreraInfo = useMemo(
    () => carreras.find((c) => c.id === selectedCarrera) || null,
    [carreras, selectedCarrera]
  );

  useEffect(() => {
    (async () => {
      const snap = await getDocs(collection(db, "carreras"));
      setCarreras(snap.docs.map((d) => ({ id: d.id, ...(d.data() as CarreraData) })));
    })();
  }, []);

  const cambiosPendientes = useMemo(() => {
    if (!editing) return [];

    const cambios: { campo: string; antes: string; despues: string }[] = [];

    const agregar = (campo: string, antes: any, despues: any) => {
      const anterior = String(antes ?? "").trim();
      const nuevo = String(despues ?? "").trim();

      if (anterior !== nuevo) {
        cambios.push({
          campo,
          antes: anterior || "Sin especificar",
          despues: nuevo || "Sin especificar",
        });
      }
    };

    const fechaOriginal = editing.perfil.fechaNacimiento instanceof Date
      ? `${editing.perfil.fechaNacimiento.getFullYear()}-${String(editing.perfil.fechaNacimiento.getMonth() + 1).padStart(2, "0")}-${String(editing.perfil.fechaNacimiento.getDate()).padStart(2, "0")}`
      : "";

    agregar("Número de competidor", editing.competitorNumber, form.competitorNumber);
    agregar("Ficha", editing.ficha ?? editing.competitorNumber, form.ficha);
    agregar("Bib", editing.bib ?? editing.competitorNumber, form.bib);
    agregar("Distancia", editing.ruta || editing.perfil.ruta, form.ruta);
    agregar("Categoría", editing.categoria, form.categoria);
    agregar("Rama", editing.rama || editing.perfil.rama, form.rama);
    agregar("Nombre", editing.perfil.nombre, form.nombre);
    agregar("Apellido paterno", editing.perfil.paterno, form.paterno);
    agregar("Apellido materno", editing.perfil.materno, form.materno);
    agregar("Fecha de nacimiento", fechaOriginal, form.fechaNacimiento);
    agregar("Celular", editing.perfil.celular, form.celular);
    agregar("Email", editing.perfil.email, form.email);
    agregar("País", editing.perfil.pais, form.pais);
    agregar("Estado", editing.perfil.estado, form.estado);
    agregar("Ciudad", editing.perfil.ciudad, form.ciudad);
    agregar("Club", editing.perfil.club, form.club);
    agregar("Talla de playera", editing.tallaPlayera, form.tallaPlayera);
    agregar("Teléfono de emergencia", editing.telefonoEmergencia, form.telefonoEmergencia);
    agregar("Estado de pago", editing.paymentStatus, form.paymentStatus);

    return cambios;
  }, [editing, form]);

  const fechaNacimientoEdicion = useMemo(
  () => form.fechaNacimiento
    ? new Date(`${form.fechaNacimiento}T12:00:00`)
    : null,
  [form.fechaNacimiento]
);

const edadEdicion = useMemo(() => {
  if (!fechaNacimientoEdicion || !selectedCarreraInfo) return null;

  const fechaCarrera = safeDateFromAny(
    (selectedCarreraInfo as any).fecha
  );

  if (!fechaCarrera) return null;

  // Igual que al cargar inscripciones: solo "eventDate" usa la fecha del evento.
  const fechaBase =
    (selectedCarreraInfo as any).ageBasis === "eventDate"
      ? fechaCarrera
      : new Date(fechaCarrera.getFullYear(), 11, 31);

  return computeAge(fechaNacimientoEdicion, fechaBase);
}, [fechaNacimientoEdicion, selectedCarreraInfo]);

const distanciasDisponibles = useMemo(() => {
  return (selectedCarreraInfo as any)?.distancias ?? [];
}, [selectedCarreraInfo]);

const categoriasDisponibles = useMemo(() => {
  if (edadEdicion === null) return [];

  const distanciaActual = distanciasDisponibles.find(
    (d: any) => d.distancia === form.ruta
  );

  return (distanciaActual?.categorias ?? []).filter(
    (c: any) =>
      edadEdicion >= Number(c.minAge) &&
      edadEdicion <= Number(c.maxAge)
  );
}, [edadEdicion, distanciasDisponibles, form.ruta]);

  // 🔁 Cargar inscripciones por carrera + filtro
  useEffect(() => {
    if (!selectedCarrera) {
      setInscripciones([]);
      return;
    }

    setLoading(true);

    (async () => {
      try {
        const baseQ = query(
          collection(db, "inscripciones"),
          where("carreraId", "==", selectedCarrera)
        );

        const qy =
          statusFilter === "all"
            ? baseQ
            : query(
                collection(db, "inscripciones"),
                where("carreraId", "==", selectedCarrera),
                where("paymentStatus", "==", statusFilter)
              );

        const snap = await getDocs(qy);

        const carreraInfo = carreras.find((c) => c.id === selectedCarrera);

        const raceFecha = safeDateFromAny((carreraInfo as any)?.fecha);
        const basis =
          raceFecha && carreraInfo
            ? carreraInfo.ageBasis === "eventDate"
              ? raceFecha
              : new Date(raceFecha.getFullYear(), 11, 31)
            : null;

        const items: InscripcionItem[] = snap.docs.map((d) => {
          const raw = d.data() as RawData;

          const ts = safeDateFromAny(raw.timestamp) || new Date();
          const num = pickNumber(raw);

          const nombre = raw.nombre ?? raw.perfilNombre ?? "";
          const paterno = raw.paterno ?? raw.perfilApPaterno ?? "";
          const materno = raw.materno ?? raw.perfilApMaterno ?? "";
          const nombres =
            (raw.nombres && String(raw.nombres).trim()) || fullName(nombre, paterno, materno);

          const fechaNacimiento = safeDateFromAny(raw.fechaNacimiento ?? raw.birthDate);
          const edad = fechaNacimiento && basis ? computeAge(fechaNacimiento, basis) : undefined;

          const paymentStatus = normalizePaymentStatus(
  raw.paymentStatus || raw.payment_status
);
          const ruta = (raw.ruta ?? raw.distancia ?? "").toString();

          const perfil: PerfilData = {
            nombre,
            paterno,
            materno,
            nombres,
            rama: raw.rama ?? "",
            ruta,
            email: raw.email ?? "",
            celular: raw.celular ?? "",
            pais: raw.pais ?? "",
            estado: raw.estado ?? "",
            ciudad: raw.ciudad ?? "",
            club: raw.club ?? "",
            fechaNacimiento,
            edad,
          };

          return {
            id: d.id,
            perfil,
            categoria: raw.categoria || "",
            ruta,
            rama: raw.rama ?? "",

            tallaPlayera: raw.tallaPlayera ?? "",
  telefonoEmergencia: raw.telefonoEmergencia ?? "",

            timestamp: ts,
            sessionId: raw.sessionId ?? null,
            paymentStatus,
            paymentProvider: raw.paymentProvider ?? "",
            paymentMethod: raw.paymentMethod ?? "",
            paymentType: raw.paymentType ?? "",
            paymentAmount: Number.isFinite(Number(raw.paymentAmount)) ? Number(raw.paymentAmount) : null,
            registrationPrice: Number.isFinite(Number(raw.registrationPrice)) ? Number(raw.registrationPrice) : null,
            neto: Number.isFinite(Number(raw.neto)) ? Number(raw.neto) : null,
            comisionDHTime: Number.isFinite(Number(raw.comisionDHTime)) ? Number(raw.comisionDHTime) : null,
            totalCobrado: Number.isFinite(Number(raw.totalCobrado)) ? Number(raw.totalCobrado) : null,
            paymentId: raw.paymentId ?? null,
            paymentIntentId: raw.paymentIntentId ?? null,
            paymentApprovedAt: safeDateFromAny(raw.paymentApprovedAt),
            cardBrand: raw.cardBrand ?? null,
            cardLast4: raw.cardLast4 ?? null,
            cardFunding: raw.cardFunding ?? null,
            competitorNumber: num,
            ficha: Number.isFinite(Number(raw.ficha)) ? Number(raw.ficha) : null,
            bib: Number.isFinite(Number(raw.bib)) ? Number(raw.bib) : null,
          };
        });

        // default: orden por número
        items.sort((a, b) => {
          const na = a.competitorNumber > 0 ? a.competitorNumber : 9_999_999;
          const nb = b.competitorNumber > 0 ? b.competitorNumber : 9_999_999;
          return na - nb;
        });

        setInscripciones(items);
      } finally {
        setLoading(false);
      }
    })();
  }, [selectedCarrera, carreras, statusFilter]);

  // ✅ helper: valores para ordenar
  const sortValue = (i: InscripcionItem, key: SortKey): string | number => {
    const nombres =
      (i.perfil.nombres || fullName(i.perfil.nombre, i.perfil.paterno, i.perfil.materno) || "").toString();

    switch (key) {
      case "competitorNumber":
        return i.competitorNumber > 0 ? i.competitorNumber : 9_999_999;
      case "nombres":
        return nombres.toLowerCase();
      case "rama":
        return (i.rama ?? i.perfil.rama ?? "").toLowerCase();
      case "ruta":
        return (i.ruta ?? i.perfil.ruta ?? "").toLowerCase();
      case "categoria":
        return (i.categoria ?? "").toLowerCase();
      case "edad":
        return typeof i.perfil.edad === "number" ? i.perfil.edad : 9_999_999;
      case "celular":
        return (i.perfil.celular ?? "").toLowerCase();
      case "paymentStatus":
        return (i.paymentStatus ?? "").toLowerCase();
      case "timestamp":
        return i.timestamp?.getTime?.() ? i.timestamp.getTime() : 0;
      default:
        return "";
    }
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir("asc");
  };

  const SortIcon = ({ k }: { k: SortKey }) => {
    if (sortKey !== k) return <ArrowsUpDownIcon className="w-4 h-4 opacity-50" />;
    return sortDir === "asc" ? (
      <ChevronUpIcon className="w-4 h-4" />
    ) : (
      <ChevronDownIcon className="w-4 h-4" />
    );
  };

  // ✅ Lista final: filtro búsqueda + orden
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();

    // En "Todos" ocultamos pendientes con más de 24 horas.
    // El filtro explícito "Pendiente" conserva el acceso a esas inscripciones.
    const inscripcionesBase =
      statusFilter === "pending"
        ? inscripciones
        : inscripciones.filter((i) => !esPendienteVencido(i, ahora));

    const filtered = !q
      ? inscripcionesBase
      : inscripcionesBase.filter((i) => {
          const nombres =
            i.perfil.nombres ||
            fullName(i.perfil.nombre, i.perfil.paterno, i.perfil.materno);

          const blob = [
            i.competitorNumber,
            i.ficha ?? "",
            i.bib ?? "",
            nombres ?? "",
            i.perfil.email ?? "",
            i.perfil.celular ?? "",
            i.tallaPlayera ?? "",
i.telefonoEmergencia ?? "",
            i.perfil.club ?? "",
            i.ruta ?? i.perfil.ruta ?? "",
            i.categoria ?? "",
            i.rama ?? i.perfil.rama ?? "",
            i.paymentStatus ?? "",
          ]
            .join(" ")
            .toLowerCase();

          return blob.includes(q);
        });

    const sorted = [...filtered].sort((a, b) => {
      const av = sortValue(a, sortKey);
      const bv = sortValue(b, sortKey);

      // number vs string
      if (typeof av === "number" && typeof bv === "number") {
        return sortDir === "asc" ? av - bv : bv - av;
      }
      const as = String(av);
      const bs = String(bv);
      return sortDir === "asc" ? as.localeCompare(bs, "es") : bs.localeCompare(as, "es");
    });

    return sorted;
  }, [inscripciones, search, sortKey, sortDir, statusFilter, ahora]);

  const openEdit = (it: InscripcionItem) => {
    setConfirmSave(false);
  setEditError(null);
  setEditing(it);

  const bd = it.perfil.fechaNacimiento;
  const yyyyMmDd =
    bd instanceof Date
      ? `${bd.getFullYear()}-${String(bd.getMonth() + 1).padStart(2, "0")}-${String(
          bd.getDate()
        ).padStart(2, "0")}`
      : "";

  const nombre = it.perfil.nombre || "";
  const paterno = it.perfil.paterno || "";
  const materno = it.perfil.materno || "";

  setForm({
    competitorNumber: it.competitorNumber || 0,
    ficha: (it.ficha ?? it.competitorNumber) || 0,
    bib: (it.bib ?? it.competitorNumber) || 0,

    nombre,
    paterno,
    materno,
    nombres: it.perfil.nombres || fullName(nombre, paterno, materno),

    rama: it.rama || it.perfil.rama || "",
    ruta: it.ruta || it.perfil.ruta || "",
    categoria: it.categoria || "",

    tallaPlayera: it.tallaPlayera || "",
telefonoEmergencia: it.telefonoEmergencia || "",

    email: it.perfil.email || "",
    celular: it.perfil.celular || "",
    pais: it.perfil.pais || "",
    estado: it.perfil.estado || "",
    ciudad: it.perfil.ciudad || "",
    club: it.perfil.club || "",

    fechaNacimiento: yyyyMmDd,

    paymentStatus: normalizePaymentStatus(it.paymentStatus),
  });

  setEditOpen(true);
};

  const closeEdit = () => {
    if (saving) return;
    setConfirmSave(false);
    setEditOpen(false);
    setEditing(null);
  };

  const saveEdit = async (confirmed = false) => {
    if (!editing) return;
    setEditError(null);

    if (!form.nombre.trim() || !form.paterno.trim() || !form.materno.trim()) {
      setEditError("Nombre/Paterno/Materno son obligatorios.");
      return;
    }
    if (!form.rama.trim()) {
      setEditError("Rama es obligatoria.");
      return;
    }
    if (!form.ruta.trim()) {
      setEditError("Ruta es obligatoria.");
      return;
    }
    if (!form.categoria.trim()) {
      setEditError("Categoría es obligatoria.");
      return;
    }
    if (!form.email.trim()) {
      setEditError("Email es obligatorio.");
      return;
    }
    if (!form.celular.trim()) {
      setEditError("Celular es obligatorio.");
      return;
    }
    if (!form.ciudad.trim() || !form.estado.trim() || !form.pais.trim()) {
      setEditError("Ciudad/Estado/País son obligatorios.");
      return;
    }
    if (!form.fechaNacimiento || !fechaNacimientoEdicion) {
      setEditError("Fecha de nacimiento es obligatoria.");
      return;
    }

    const distanciaConfig = distanciasDisponibles.find(
      (d: any) => d.distancia === form.ruta
    );

    if (!distanciaConfig) {
      setEditError("La distancia seleccionada no está configurada en esta carrera.");
      return;
    }

    const categoriaValida = (distanciaConfig.categorias ?? []).some(
      (categoria: any) =>
        categoria.nombre === form.categoria &&
        edadEdicion !== null &&
        edadEdicion >= Number(categoria.minAge) &&
        edadEdicion <= Number(categoria.maxAge)
    );

    if (!categoriaValida) {
      setEditError(
        edadEdicion === null
          ? "No fue posible calcular la edad del competidor. Verifica la fecha de nacimiento y la fecha de la carrera."
          : `La categoría seleccionada no corresponde a la edad del competidor (${edadEdicion} años) para esta distancia.`
      );
      return;
    }

    const cn = Number(form.competitorNumber || 0);
    if (!Number.isFinite(cn) || cn <= 0) {
      setEditError("CompetitorNumber inválido.");
      return;
    }

    const ficha = Number(form.ficha || cn);
    const bib = Number(form.bib || cn);
    const nombres = fullName(form.nombre, form.paterno, form.materno);

    if (!confirmed && cambiosPendientes.length > 0) {
      setConfirmSave(true);
      return;
    }

    setSaving(true);
    try {
      const ref = doc(db, "inscripciones", editing.id);

      await updateDoc(ref, {
        competitorNumber: cn,
        ficha,
        bib,
        nombre: form.nombre.trim(),
        paterno: form.paterno.trim(),
        materno: form.materno.trim(),
        nombres,
        rama: form.rama.trim(),
        ruta: form.ruta.trim(),
        distancia: form.ruta.trim(),
        categoria: form.categoria.trim(),
        tallaPlayera: form.tallaPlayera.trim() || null,
        telefonoEmergencia: form.telefonoEmergencia.trim() || null,
        email: form.email.trim(),
        celular: form.celular.trim(),
        pais: form.pais.trim(),
        estado: form.estado.trim(),
        ciudad: form.ciudad.trim(),
        club: form.club.trim() || null,
        fechaNacimiento: Timestamp.fromDate(fechaNacimientoEdicion),
        paymentStatus: form.paymentStatus,
      });

      setInscripciones((prev) =>
        prev.map((x) => {
          if (x.id !== editing.id) return x;

          return {
            ...x,
            competitorNumber: cn,
            ficha,
            bib,
            categoria: form.categoria.trim(),
            ruta: form.ruta.trim(),
            rama: form.rama.trim(),
            tallaPlayera: form.tallaPlayera.trim(),
            telefonoEmergencia: form.telefonoEmergencia.trim(),
            paymentStatus: form.paymentStatus,
            perfil: {
              ...x.perfil,
              nombre: form.nombre.trim(),
              paterno: form.paterno.trim(),
              materno: form.materno.trim(),
              nombres,
              rama: form.rama.trim(),
              ruta: form.ruta.trim(),
              email: form.email.trim(),
              celular: form.celular.trim(),
              pais: form.pais.trim(),
              estado: form.estado.trim(),
              ciudad: form.ciudad.trim(),
              club: form.club.trim(),
              fechaNacimiento: fechaNacimientoEdicion,
              edad: edadEdicion ?? undefined,
            },
          };
        })
      );

      setConfirmSave(false);
      setEditOpen(false);
      setEditing(null);
    } catch (e: any) {
      setEditError(e?.message || "Error guardando cambios");
    } finally {
      setSaving(false);
    }
  };


  const exportExcel = () => {
    const rows = visible.map((i) => {
      const precioActual = getPrecioActualInscripcion(
        selectedCarreraInfo,
        i.ruta ?? i.perfil.ruta,
        i.categoria
      );
      const totalCobrado = i.totalCobrado ?? i.paymentAmount ?? null;
      const comisionesTotales =
        precioActual !== null && totalCobrado !== null &&
        Number.isFinite(Number(totalCobrado))
          ? Math.round((Number(totalCobrado) - precioActual) * 100) / 100
          : null;

      return {
      Ficha: i.ficha ?? i.competitorNumber,
      Bib: i.bib ?? i.competitorNumber,
      Nombre: i.perfil.nombre ?? "",
      Paterno: i.perfil.paterno ?? "",
      Materno: i.perfil.materno ?? "",
      Nombres: i.perfil.nombres ?? fullName(i.perfil.nombre, i.perfil.paterno, i.perfil.materno),
      Rama: i.rama ?? i.perfil.rama ?? "",
      Ruta: i.ruta ?? i.perfil.ruta ?? "",
      Categoría: i.categoria ?? "",

      TallaPlayera: i.tallaPlayera ?? "",
TelefonoEmergencia: i.telefonoEmergencia ?? "",

      País: i.perfil.pais ?? "",
      Estado: i.perfil.estado ?? "",
      Ciudad: i.perfil.ciudad ?? "",
      Celular: i.perfil.celular ?? "",
      Club: i.perfil.club ?? "",
      FechaNacimiento: i.perfil.fechaNacimiento ? i.perfil.fechaNacimiento.toLocaleDateString("es-MX") : "",
      Email: i.perfil.email ?? "",
      PaymentStatus: i.paymentStatus ?? "desconocido",
      ProveedorPago: i.paymentProvider ?? "",
      MetodoPago: i.paymentMethod ?? "",
      TipoPago: i.paymentType ?? "",
      PrecioInscripcionActual: precioActual ?? "",
      ComisionesTotales: comisionesTotales ?? "",
      TotalCobrado: totalCobrado ?? "",
      MarcaTarjeta: i.cardBrand ?? "",
      Ultimos4Tarjeta: i.cardLast4 ?? "",
      TipoTarjeta: i.cardFunding ?? "",
      PaymentId: i.paymentId ?? "",
      PaymentIntentId: i.paymentIntentId ?? "",
      FechaPago: i.paymentApprovedAt ? i.paymentApprovedAt.toLocaleString("es-MX") : "",
      Evento: selectedCarreraInfo?.titulo ?? "",
      Registrado: i.timestamp.toLocaleString("es-MX"),
    };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Inscripciones");
    XLSX.writeFile(wb, `inscripciones_${selectedCarrera}.xlsx`);
  };

  // Genera la hoja individual usando exactamente el mismo generador
  // que se utiliza en la vista de inscripciones manuales.
  const descargarConfirmacion = async (i: InscripcionItem) => {
    if (!selectedCarreraInfo) {
      setPdfError("Primero selecciona una carrera.");
      return;
    }

    setPdfError(null);
    setPdfLoadingId(i.id);

    try {
      const carrera = selectedCarreraInfo as any;

      await generarPDF({
        id: String(i.id ?? i.ficha ?? i.competitorNumber ?? ""),
        titulo: carrera.titulo || "Evento",
        imagenUrl: carrera.imagenUrl || "",
        distancia: i.ruta || i.perfil.ruta || "",
        categoria: i.categoria || "",
        perfilNombre: i.perfil.nombre || "",
        perfilApPaterno: i.perfil.paterno || "",
        perfilApMaterno: i.perfil.materno || "",
        competitorNumber: i.competitorNumber ?? i.ficha ?? i.bib ?? undefined,
        kitFecha: carrera.kitFecha || "",
        kitLugar: carrera.kitLugar || "",
        kitHorario: carrera.kitHorario || "",
      });
    } catch (error) {
      console.error("Error generando confirmación:", error);
      setPdfError(
        `No se pudo generar la confirmación de ${
          i.perfil.nombres || fullName(i.perfil.nombre, i.perfil.paterno, i.perfil.materno) || "esta inscripción"
        }.`
      );
    } finally {
      setPdfLoadingId(null);
    }
  };

  const thBtn = (key: SortKey, label: string, className = "") => (
    <button
      onClick={() => toggleSort(key)}
      className={`inline-flex items-center gap-2 hover:text-dh-ink ${className}`}
      title={`Ordenar por ${label}`}
      type="button"
    >
      <span>{label}</span>
      <SortIcon k={key} />
    </button>
  );


  function normalizePaymentStatus(value?: string): string {
  const status = String(value || "")
    .trim()
    .toLowerCase();

  const aliases: Record<string, string> = {
    paid: "paid",
    pagado: "paid",
    approved: "paid",
    aprobado: "paid",

    pending: "pending",
    pendiente: "pending",

    manual: "manual",

    expired: "expired",
    expirado: "expired",

    unpaid: "unpaid",
    "no pagado": "unpaid",

    failed: "failed",
    fallido: "failed",
  };

  return aliases[status] || "pending";
}

  return (
  <div className="w-full min-w-0 max-w-full bg-[#0c0c0f] text-white py-5 px-3 sm:py-8 sm:px-6">
    <div className="max-w-7xl mx-auto">

      <div className="w-full min-w-0 bg-[#16161d] border border-white/5 rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 space-y-6 sm:space-y-8">

        {/* HEADER */}
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-3xl font-black">
              Ver <span className="text-dh-purple">Inscripciones</span>
            </h2>
            <p className="text-sm text-white/50 mt-2">
              Busca, ordena, filtra por estado y exporta a Excel.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">

            <select
              value={`${sortKey}:${sortDir}`}
              onChange={(e) => {
                const [k, d] = e.target.value.split(":") as [SortKey, "asc" | "desc"];
                setSortKey(k);
                setSortDir(d);
              }}
              disabled={!selectedCarrera}
              className="bg-[#141418] border border-white/10 rounded-xl px-4 py-3 text-white"
            >
              <option value="competitorNumber:asc"># (asc)</option>
              <option value="competitorNumber:desc"># (desc)</option>
              <option value="nombres:asc">Nombre (A-Z)</option>
              <option value="nombres:desc">Nombre (Z-A)</option>
              <option value="ruta:asc">Ruta (A-Z)</option>
              <option value="ruta:desc">Ruta (Z-A)</option>
              <option value="categoria:asc">Categoría (A-Z)</option>
              <option value="categoria:desc">Categoría (Z-A)</option>
              <option value="paymentStatus:asc">Pago (A-Z)</option>
              <option value="paymentStatus:desc">Pago (Z-A)</option>
              <option value="timestamp:desc">Registrado (nuevo)</option>
              <option value="timestamp:asc">Registrado (viejo)</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              disabled={!selectedCarrera}
              className="bg-[#141418] border border-white/10 rounded-xl px-4 py-3 text-white"
            >
              <option value="all">Todos</option>
              <option value="paid">Pagado</option>
              <option value="pending">Pendiente</option>
              <option value="manual">Manual</option>
              <option value="expired">Expirado</option>
              <option value="unpaid">No pagado</option>
              <option value="failed">Fallido</option>
            </select>

            <button
              onClick={exportExcel}
              disabled={!visible.length}
              className="inline-flex items-center gap-2 bg-dh-purple text-black font-extrabold px-6 py-3 rounded-2xl hover:scale-105 transition disabled:opacity-50"
            >
              <ArrowDownTrayIcon className="w-5 h-5" />
              Exportar Excel
            </button>

          </div>
        </div>

        {/* FILTROS */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

          <div>
            <label className="text-sm text-white/70 font-semibold">
              Carrera
            </label>
            <select
              value={selectedCarrera}
              onChange={(e) => {
                setSelectedCarrera(e.target.value);
                setSearch("");
              }}
              className="mt-2 w-full bg-[#141418] border border-white/10 rounded-xl px-4 py-3 text-white"
            >
              <option value="">-- Elige una carrera --</option>
              {carreras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.titulo}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-sm text-white/70 font-semibold">
              Buscar
            </label>
            <div className="relative mt-2">
              <MagnifyingGlassIcon className="w-5 h-5 text-white/30 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                disabled={!selectedCarrera}
                placeholder="Número, nombre, email, celular…"
                className="pl-10 w-full bg-[#141418] border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30"
              />
            </div>

            {selectedCarrera && (
              <div className="mt-3 text-xs text-white/50">
                Mostrando <span className="font-bold text-white">{visible.length}</span> de{" "}
                <span className="font-bold text-white">{inscripciones.length}</span>
              </div>
            )}
          </div>
        </div>

        {/* TABLA */}
        <div>
          {pdfError && (
            <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {pdfError}
            </div>
          )}
          {loading ? (
            <div className="text-white/50">Cargando inscripciones…</div>
          ) : visible.length > 0 ? (

            <div className="overflow-x-auto rounded-2xl border border-white/10">
              <table className="w-full min-w-[1000px]">
                <thead className="bg-[#141418] text-white/70 text-xs uppercase tracking-wider">
                  <tr>
                    <th className="p-4 text-left">#</th>
                    <th className="p-4 text-left">Nombre</th>
                    <th className="p-4 text-left">Rama</th>
                    <th className="p-4 text-left">Ruta</th>
                    <th className="p-4 text-left">Categoría</th>
                    <th className="p-4 text-left">Talla</th>
<th className="p-4 text-left">Emergencia</th>
                    <th className="p-4 text-left">Edad</th>
                    <th className="p-4 text-left">Celular</th>
                    <th className="p-4 text-left">Pago</th>
                    <th className="p-4 text-left">Registrado</th>
                    <th className="p-4 text-left">Acciones</th>
                  </tr>
                </thead>

                <tbody>
                  {visible.map((i) => (
                    <tr
                      key={i.id}
                      className="border-t border-white/5 hover:bg-white/5 transition"
                    >
                      <td className="p-4 font-extrabold text-dh-purple">
                        {i.competitorNumber || "—"}
                      </td>

                      <td className="p-4">
                        <div className="font-semibold">
                          {i.perfil.nombres ||
                            fullName(i.perfil.nombre, i.perfil.paterno, i.perfil.materno)}
                        </div>
                        <div className="text-xs text-white/40">
                          {i.perfil.email || "—"}
                        </div>
                      </td>

                      <td className="p-4">{i.rama ?? "-"}</td>
                      <td className="p-4">{i.ruta ?? "-"}</td>
                      <td className="p-4">{i.categoria}</td>
                      <td className="p-4">
  {i.tallaPlayera || "—"}
</td>

<td className="p-4">
  {i.telefonoEmergencia || "—"}
</td>
                      <td className="p-4">{i.perfil.edad ?? "-"}</td>
                      <td className="p-4">{i.perfil.celular ?? "-"}</td>

                      <td className="p-4">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold ${statusPillClass(i.paymentStatus)}`}>
                          {statusLabel(i.paymentStatus)}
                        </span>
                      </td>

                      <td className="p-4 text-sm text-white/50">
                        {i.timestamp.toLocaleString("es-MX")}
                      </td>

                      <td className="p-4">
                        <div className="flex flex-col sm:flex-row gap-2">
                          <button
                            type="button"
                            onClick={() => descargarConfirmacion(i)}
                            disabled={pdfLoadingId === i.id || !selectedCarreraInfo}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-dh-purple px-3 py-2 text-xs font-extrabold text-white hover:opacity-90 transition disabled:opacity-50 whitespace-nowrap"
                            title="Descargar confirmación de inscripción"
                          >
                            <DocumentArrowDownIcon className="h-4 w-4" />
                            {pdfLoadingId === i.id ? "Generando..." : "Descargar PDF"}
                          </button>

                          <button
                            type="button"
                            onClick={() => openEdit(i)}
                            className="bg-dh-purple/20 text-dh-purple px-4 py-2 rounded-xl font-semibold hover:bg-dh-purple/30 transition"
                          >
                            <PencilSquareIcon className="w-4 h-4 inline mr-1" />
                            Editar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

          ) : selectedCarrera ? (
            <div className="text-white/50">
              No hay resultados con ese filtro/búsqueda.
            </div>
          ) : (
            <div className="text-white/50">
              Elige una carrera para ver inscripciones.
            </div>
          )}
        </div>

      </div>
    </div>

{/* MODAL PRO */}
{editOpen && editing && (
  <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">

    <div className="bg-[#16161d] rounded-3xl w-full max-w-2xl p-8 space-y-6 border border-white/10 shadow-[0_20px_60px_rgba(0,0,0,0.6)]">

      {/* HEADER */}
      <div className="flex justify-between items-center">
        <h3 className="text-xl font-bold text-dh-purple">
          Editar inscripción #{editing.competitorNumber}
        </h3>
        <button onClick={closeEdit}>
          <XMarkIcon className="w-6 h-6 text-white/60 hover:text-white" />
        </button>
      </div>

      {/* TABS PRO */}
      <div className="relative flex gap-6 border-b border-white/10 pb-3">
        {["datos", "carrera", "pago"].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab as any)}
            className={`relative px-2 py-2 text-sm font-semibold transition-all duration-200
              ${
                activeTab === tab
                  ? "text-white"
                  : "text-white/40 hover:text-white/70"
              }`}
          >
            {tab === "datos" && "Datos"}
            {tab === "carrera" && "Carrera"}
            {tab === "pago" && "Pago"}

            {activeTab === tab && (
              <div className="absolute -bottom-[6px] left-0 right-0 h-[3px] rounded-full bg-gradient-to-r from-dh-purple to-dh-purpleLight" />
            )}
          </button>
        ))}
      </div>

      {editError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {editError}
        </div>
      )}

      {/* CONTENIDO POR TAB */}
      <div className="mt-4">

        {activeTab === "datos" && (
          <div className="grid grid-cols-2 gap-4">
            <input value={form.nombre} onChange={(e)=>setForm({...form,nombre:e.target.value})} placeholder="Nombre" className="input" />
            <input value={form.paterno} onChange={(e)=>setForm({...form,paterno:e.target.value})} placeholder="Apellido paterno" className="input" />
            <input value={form.materno} onChange={(e)=>setForm({...form,materno:e.target.value})} placeholder="Apellido materno" className="input" />
            <input value={form.celular} onChange={(e)=>setForm({...form,celular:e.target.value})} placeholder="Celular" className="input" />
          </div>
        )}

        {activeTab === "carrera" && (
  <div className="grid grid-cols-2 gap-4">

    <div>
  <label className="text-xs text-white/50 mb-1 block">
    Distancia
  </label>

  <select
    value={form.ruta}
    onChange={(e) => {
      const nuevaRuta = e.target.value;

      setForm((prev) => {
        const nuevaDistancia = distanciasDisponibles.find(
          (d: any) => d.distancia === nuevaRuta
        );

        const categorias = (nuevaDistancia?.categorias ?? []).filter(
          (c: any) =>
            edadEdicion !== null &&
            edadEdicion >= Number(c.minAge) &&
            edadEdicion <= Number(c.maxAge)
        );

        const categoriaActualValida = categorias.some(
          (c: any) => c.nombre === prev.categoria
        );

        return {
          ...prev,
          ruta: nuevaRuta,
          categoria: categoriaActualValida
            ? prev.categoria
            : "",
        };
      });
    }}
    className="w-full input bg-[#1e1e27] text-white border border-white/15"
  >
    <option value="">Seleccionar distancia</option>

    {distanciasDisponibles.map((d: any) => (
      <option key={d.distancia} value={d.distancia}>
        {d.distancia}
      </option>
    ))}
  </select>
</div>




<div>
  <label className="text-xs text-white/50 mb-1 block">
    Categoría
  </label>

  <select
    value={form.categoria}
    onChange={(e) =>
      setForm({
        ...form,
        categoria: e.target.value,
      })
    }
    disabled={!form.ruta || edadEdicion === null}
    className="w-full input bg-[#1e1e27] text-white border border-white/15 disabled:opacity-50"
  >
    <option value="">Seleccionar categoría</option>

    {categoriasDisponibles.map((c: any) => (
      <option key={c.nombre} value={c.nombre}>
        {c.nombre}
      </option>
    ))}
  </select>

  {edadEdicion !== null && (
    <p className="text-xs text-white/40 mt-1">
      Edad para esta carrera: {edadEdicion} años
    </p>
  )}

  {form.ruta && categoriasDisponibles.length === 0 && (
    <p className="text-xs text-yellow-400 mt-1">
      No hay categorías disponibles para esta edad en esta distancia.
    </p>
  )}

  {form.categoria && !categoriasDisponibles.some(
    (c: any) => c.nombre === form.categoria
  ) && (
    <p className="text-xs text-yellow-400 mt-1">
      La categoría actual no corresponde a la edad registrada. Selecciona una categoría válida.
    </p>
  )}
</div>

    <div>
      <label className="text-xs text-white/50 mb-1 block">
        Talla de playera
      </label>

      <select
  value={form.tallaPlayera}
  onChange={(e) =>
    setForm({
      ...form,
      tallaPlayera: e.target.value,
    })
  }
  className="w-full input bg-[#1e1e27] text-white border border-white/15"
>
  <option value="" className="bg-[#1e1e27] text-white">
    Sin especificar
  </option>
  <option value="XS" className="bg-[#1e1e27] text-white">XS</option>
  <option value="S" className="bg-[#1e1e27] text-white">S</option>
  <option value="M" className="bg-[#1e1e27] text-white">M</option>
  <option value="L" className="bg-[#1e1e27] text-white">L</option>
  <option value="XL" className="bg-[#1e1e27] text-white">XL</option>
  <option value="XXL" className="bg-[#1e1e27] text-white">XXL</option>
</select>
    </div>

    <div>
      <label className="text-xs text-white/50 mb-1 block">
        Teléfono de emergencia
      </label>

      <input
        type="tel"
        inputMode="numeric"
        maxLength={10}
        value={form.telefonoEmergencia}
        onChange={(e) =>
          setForm({
            ...form,
            telefonoEmergencia: e.target.value
              .replace(/\D/g, "")
              .slice(0, 10),
          })
        }
        placeholder="6681234567"
        className="w-full input"
      />
    </div>

  </div>
)}

        {activeTab === "pago" && (
          <div>
            <label className="text-xs text-white/50 mb-1 block">Estado de pago</label>
            <select
  value={form.paymentStatus}
  onChange={(e) =>
    setForm({ ...form, paymentStatus: e.target.value })
  }
  className="w-full input bg-[#1e1e27] text-white border border-white/15"
>
  <option value="paid" className="bg-[#1e1e27] text-white">
    Pagado
  </option>
  <option value="pending" className="bg-[#1e1e27] text-white">
    Pendiente
  </option>
  <option value="manual" className="bg-[#1e1e27] text-white">
    Manual
  </option>
  <option value="expired" className="bg-[#1e1e27] text-white">
    Expirado
  </option>
  <option value="failed" className="bg-[#1e1e27] text-white">
    Fallido
  </option>
</select>
          </div>
        )}

      </div>

      {/* BOTONES */}
      <div className="flex justify-end gap-4 pt-4">

        <button
          onClick={closeEdit}
          className="px-5 py-2 rounded-xl border border-white/20"
        >
          Cancelar
        </button>

        <button
          onClick={() => saveEdit(false)}
          disabled={saving}
          className="px-5 py-2 rounded-xl bg-dh-purple text-black font-bold hover:scale-105 transition"
        >
          {saving ? "Guardando..." : "Guardar"}
        </button>

      </div>

    </div>
  </div>
)}

{confirmSave && editOpen && editing && (
  <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
    <div className="bg-[#1b1b23] border border-dh-purple/30 rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-5">
      <div>
        <h3 className="text-xl font-black text-white">
          Confirmar modificaciones
        </h3>
        <p className="text-sm text-white/50 mt-1">
          Revisa los cambios que se realizarán a esta inscripción.
        </p>
      </div>

      <div className="space-y-3 max-h-72 overflow-y-auto">
        {cambiosPendientes.map((cambio, index) => (
          <div
            key={`${cambio.campo}-${index}`}
            className="bg-[#111116] border border-white/5 rounded-xl p-4"
          >
            <p className="text-xs text-dh-purple font-bold uppercase mb-2">
              {cambio.campo}
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-white/50 line-through text-sm">
                {cambio.antes}
              </span>
              <span className="text-dh-purple font-bold">→</span>
              <span className="text-white font-bold text-sm">
                {cambio.despues}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-3 justify-end pt-2">
        <button
          type="button"
          onClick={() => setConfirmSave(false)}
          disabled={saving}
          className="px-5 py-3 rounded-xl border border-white/15 text-white/70 hover:bg-white/5"
        >
          Revisar
        </button>
        <button
          type="button"
          onClick={() => saveEdit(true)}
          disabled={saving}
          className="px-5 py-3 rounded-xl bg-dh-purple text-black font-extrabold hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Guardando..." : "Confirmar cambios"}
        </button>
      </div>
    </div>
  </div>
)}

  </div>
);
}

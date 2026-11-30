import Head from "next/head";
import { ReactNode } from "react";
import Header from "./header";
import Footer from "./Footer";
import EmailVerificationNotice from "./EmailVerificationNotice";
import AgeCorrectionNotice from "@/components/AgeCorrectionNotice";

interface LayoutProps {
  children: ReactNode;
  title?: string;
}

function MaintenanceNotice() {
  return (
    <div className="px-4 pt-3">
      <div className="mx-auto max-w-7xl overflow-hidden rounded-xl border border-amber-300 bg-amber-50 shadow-sm">
        <div className="flex items-start gap-3 p-4 sm:p-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-100">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6 text-amber-700"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3m0 4h.01M10.29 3.86l-8.1 14.02A2 2 0 003.92 21h16.16a2 2 0 001.73-3.12l-8.1-14.02a2 2 0 00-3.42 0z"
              />
            </svg>
          </div>

          <div className="flex-1">
            <h2 className="text-base font-bold text-amber-900 sm:text-lg">
              Aviso importante: mantenimiento temporal
            </h2>

            <p className="mt-1 text-sm leading-relaxed text-amber-800 sm:text-base">
              Actualmente estamos realizando trabajos de mantenimiento
              en nuestra plataforma. Por el momento, algunas funciones,
              incluyendo las inscripciones a carreras, podrían no estar
              disponibles temporalmente.
            </p>

            <p className="mt-2 text-sm font-medium text-amber-900">
              Estamos trabajando para restablecer el servicio lo antes
              posible. Agradecemos mucho tu comprensión y paciencia.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Layout({
  children,
  title = "DH Time",
}: LayoutProps) {
  return (
    <>
      <Head>
        <title>{title}</title>
        <link rel="icon" href="/logo-pestañas.png" type="image/png" />
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </Head>

      <main className="bg-dh-bg text-dh-ink min-h-screen">
        <Header />

        {/* Aviso global de mantenimiento */}
        {/*<MaintenanceNotice />*/}

        {/* Avisos existentes */}
        <EmailVerificationNotice />

        <AgeCorrectionNotice />

        <div className="pt-4">
          {children}
        </div>

        <Footer />
      </main>
    </>
  );
}
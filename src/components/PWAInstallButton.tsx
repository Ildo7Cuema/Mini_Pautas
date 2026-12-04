/*
component-meta:
  name: PWAInstallButton
  description: Botão persistente no header para instalar a PWA (desktop e mobile)
  responsive: true
*/

import { usePWAInstallOptional } from '../contexts/PWAInstallContext'

export function PWAInstallButton() {
    const pwa = usePWAInstallOptional()
    if (!pwa) return null

    const { isStandalone, isInstallable, isDesktop, isIOS, promptInstall, openInstallPrompt } = pwa

    if (isStandalone) return null

    // Show when Chromium can install, or always on desktop/iOS so users can open instructions
    const visible = isInstallable || isDesktop || isIOS
    if (!visible) return null

    const handleClick = () => {
        if (isInstallable) {
            void promptInstall()
            return
        }
        openInstallPrompt()
    }

    return (
        <button
            type="button"
            onClick={handleClick}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 hover:border-primary-200 hover:text-primary-700 transition-all duration-200 active:scale-95"
            title={
                isDesktop
                    ? 'Instalar EduGest no ambiente de trabalho'
                    : 'Instalar EduGest neste dispositivo'
            }
            aria-label="Instalar aplicação"
        >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                />
            </svg>
            <span>Instalar</span>
        </button>
    )
}

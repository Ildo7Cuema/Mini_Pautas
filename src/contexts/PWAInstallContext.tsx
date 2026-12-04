/*
component-meta:
  name: PWAInstallContext
  description: Estado partilhado de instalação PWA (prompt + botão do header)
*/

import { createContext, useContext, type ReactNode } from 'react'
import { usePWAInstall } from '../hooks/usePWAInstall'

type PWAInstallContextValue = ReturnType<typeof usePWAInstall>

const PWAInstallContext = createContext<PWAInstallContextValue | null>(null)

export function PWAInstallProvider({ children }: { children: ReactNode }) {
    const value = usePWAInstall()
    return <PWAInstallContext.Provider value={value}>{children}</PWAInstallContext.Provider>
}

export function usePWAInstallContext(): PWAInstallContextValue {
    const ctx = useContext(PWAInstallContext)
    if (!ctx) {
        throw new Error('usePWAInstallContext must be used within PWAInstallProvider')
    }
    return ctx
}

/** Safe for components that may render outside the provider. */
export function usePWAInstallOptional(): PWAInstallContextValue | null {
    return useContext(PWAInstallContext)
}

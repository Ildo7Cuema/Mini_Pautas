/*
hook-meta:
  name: usePWAInstall
  description: Hook para gerenciar instalação PWA em Android, iOS e Desktop (Chrome/Edge)
  tokens: [beforeinstallprompt, localStorage]
  responsive: true
  tested-on: [Chrome Android, Safari iOS, Chrome Desktop, Edge Desktop]
*/

import { useState, useEffect, useCallback } from 'react'

interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface UsePWAInstallReturn {
    isInstallable: boolean
    isIOS: boolean
    isDesktop: boolean
    isStandalone: boolean
    showPrompt: boolean
    promptInstall: () => Promise<void>
    dismissPrompt: () => void
    openInstallPrompt: () => void
}

const PROMPT_DISMISSED_KEY = 'pwa-install-dismissed'
const PROMPT_DISMISSED_DURATION = 7 * 24 * 60 * 60 * 1000 // 7 days

function detectIOS(): boolean {
    if (typeof navigator === 'undefined') return false
    return (
        /iPad|iPhone|iPod/.test(navigator.userAgent) &&
        !(window as unknown as { MSStream?: unknown }).MSStream
    )
}

function detectDesktop(): boolean {
    if (typeof navigator === 'undefined' || typeof window === 'undefined') return false
    if (detectIOS()) return false
    if (/Android/i.test(navigator.userAgent)) return false
    // Prefer pointer/hover heuristics over UA when available
    const coarse = window.matchMedia('(pointer: coarse)').matches
    const fineHover = window.matchMedia('(hover: hover)').matches
    if (fineHover && !coarse) return true
    return !/Mobile|Tablet/i.test(navigator.userAgent)
}

function detectStandalone(): boolean {
    if (typeof window === 'undefined') return false
    return (
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true
    )
}

export function usePWAInstall(): UsePWAInstallReturn {
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
    const [isInstallable, setIsInstallable] = useState(false)
    const [showPrompt, setShowPrompt] = useState(false)
    const [isIOS] = useState(detectIOS)
    const [isDesktop] = useState(detectDesktop)
    const [isStandalone, setIsStandalone] = useState(detectStandalone)

    const wasRecentlyDismissed = useCallback(() => {
        if (typeof localStorage === 'undefined') return false
        const dismissedAt = localStorage.getItem(PROMPT_DISMISSED_KEY)
        if (!dismissedAt) return false
        const dismissedTime = parseInt(dismissedAt, 10)
        return Date.now() - dismissedTime < PROMPT_DISMISSED_DURATION
    }, [])

    useEffect(() => {
        const updateStandalone = () => setIsStandalone(detectStandalone())
        updateStandalone()

        const mqStandalone = window.matchMedia('(display-mode: standalone)')
        const mqOverlay = window.matchMedia('(display-mode: window-controls-overlay)')
        const onModeChange = () => updateStandalone()
        mqStandalone.addEventListener?.('change', onModeChange)
        mqOverlay.addEventListener?.('change', onModeChange)

        return () => {
            mqStandalone.removeEventListener?.('change', onModeChange)
            mqOverlay.removeEventListener?.('change', onModeChange)
        }
    }, [])

    useEffect(() => {
        if (isStandalone || wasRecentlyDismissed()) {
            return
        }

        // Chrome / Edge (Android + Desktop Windows/macOS/Linux)
        const handleBeforeInstallPrompt = (e: Event) => {
            e.preventDefault()
            setDeferredPrompt(e as BeforeInstallPromptEvent)
            setIsInstallable(true)
            setShowPrompt(true)
        }

        const handleAppInstalled = () => {
            setDeferredPrompt(null)
            setIsInstallable(false)
            setShowPrompt(false)
            setIsStandalone(true)
        }

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
        window.addEventListener('appinstalled', handleAppInstalled)

        // iOS Safari has no beforeinstallprompt — show manual instructions
        if (isIOS && !isStandalone) {
            const timer = setTimeout(() => {
                setShowPrompt(true)
            }, 2000)

            return () => {
                clearTimeout(timer)
                window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
                window.removeEventListener('appinstalled', handleAppInstalled)
            }
        }

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
            window.removeEventListener('appinstalled', handleAppInstalled)
        }
    }, [isIOS, isStandalone, wasRecentlyDismissed])

    const promptInstall = useCallback(async () => {
        if (!deferredPrompt) {
            setShowPrompt(true)
            return
        }

        await deferredPrompt.prompt()
        const choiceResult = await deferredPrompt.userChoice

        if (choiceResult.outcome === 'accepted') {
            setDeferredPrompt(null)
            setIsInstallable(false)
        }
        setShowPrompt(false)
    }, [deferredPrompt])

    const dismissPrompt = useCallback(() => {
        setShowPrompt(false)
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(PROMPT_DISMISSED_KEY, Date.now().toString())
        }
    }, [])

    const openInstallPrompt = useCallback(() => {
        if (isStandalone) return
        setShowPrompt(true)
    }, [isStandalone])

    return {
        isInstallable,
        isIOS,
        isDesktop,
        isStandalone,
        showPrompt,
        promptInstall,
        dismissPrompt,
        openInstallPrompt,
    }
}

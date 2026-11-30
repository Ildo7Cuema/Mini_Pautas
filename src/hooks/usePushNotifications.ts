/*
hook-meta:
  name: usePushNotifications
  description: Gere permissão e subscrição Web Push (activo por omissão para todos os perfis)
  tokens: [web-push, service-worker, Notification]
*/

import { useCallback, useEffect, useState } from 'react'
import {
    disablePushNotifications,
    enablePushNotifications,
    ensurePushEnabledByDefault,
    getExistingPushSubscription,
    getPushPermission,
    isPushPreferenceEnabled,
    isPushSupported,
    needsInstallForPush,
    setPushPreferenceEnabled,
    type PushPermissionState,
} from '../utils/pushNotifications'

export interface UsePushNotificationsReturn {
    supported: boolean
    needsInstall: boolean
    permission: PushPermissionState
    /** Preferência do utilizador — por omissão true (interruptor ligado). */
    enabled: boolean
    /** Subscrição real neste dispositivo. */
    subscribed: boolean
    loading: boolean
    error: string | null
    enable: () => Promise<boolean>
    disable: () => Promise<boolean>
    clearError: () => void
}

export function usePushNotifications(userId: string | null | undefined): UsePushNotificationsReturn {
    const [supported] = useState(() => isPushSupported())
    const [needsInstall, setNeedsInstall] = useState(() => needsInstallForPush())
    const [permission, setPermission] = useState<PushPermissionState>(() => getPushPermission())
    const [enabled, setEnabled] = useState(() => (userId ? isPushPreferenceEnabled(userId) : true))
    const [subscribed, setSubscribed] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const refresh = useCallback(async () => {
        setPermission(getPushPermission())
        setNeedsInstall(needsInstallForPush())
        if (!userId) {
            setEnabled(true)
            setSubscribed(false)
            return
        }
        setEnabled(isPushPreferenceEnabled(userId))
        if (!supported) {
            setSubscribed(false)
            return
        }
        const sub = await getExistingPushSubscription()
        setSubscribed(!!sub && Notification.permission === 'granted')
    }, [supported, userId])

    useEffect(() => {
        void refresh()
    }, [refresh])

    // Activo por omissão: tenta subscrever sem o utilizador abrir Configurações
    useEffect(() => {
        if (!userId) return
        void ensurePushEnabledByDefault(userId).then(() => refresh())
    }, [userId, refresh])

    const enable = useCallback(async () => {
        if (!userId) return false
        setLoading(true)
        setError(null)
        setPushPreferenceEnabled(userId, true)
        setEnabled(true)
        const result = await enablePushNotifications(userId)
        setLoading(false)
        if (!result.ok) {
            setError(result.error || 'Não foi possível activar.')
            await refresh()
            return false
        }
        await refresh()
        return true
    }, [userId, refresh])

    const disable = useCallback(async () => {
        if (!userId) return false
        setLoading(true)
        setError(null)
        setPushPreferenceEnabled(userId, false)
        setEnabled(false)
        const result = await disablePushNotifications(userId)
        setLoading(false)
        if (!result.ok) {
            setError(result.error || 'Não foi possível desactivar.')
            await refresh()
            return false
        }
        await refresh()
        return true
    }, [userId, refresh])

    return {
        supported,
        needsInstall,
        permission,
        enabled,
        subscribed,
        loading,
        error,
        enable,
        disable,
        clearError: () => setError(null),
    }
}

/*
hook-meta:
  name: usePushNotifications
  description: Gere permissão e subscrição Web Push para notificações com a app fechada
  tokens: [web-push, service-worker, Notification]
*/

import { useCallback, useEffect, useState } from 'react'
import {
    disablePushNotifications,
    enablePushNotifications,
    getExistingPushSubscription,
    getPushPermission,
    isPushSupported,
    needsInstallForPush,
    syncPushSubscriptionIfGranted,
    type PushPermissionState,
} from '../utils/pushNotifications'

export interface UsePushNotificationsReturn {
    supported: boolean
    needsInstall: boolean
    permission: PushPermissionState
    enabled: boolean
    loading: boolean
    error: string | null
    enable: () => Promise<boolean>
    disable: () => Promise<boolean>
    clearError: () => void
}

export function usePushNotifications(userId: string | null | undefined): UsePushNotificationsReturn {
    const [supported] = useState(() => isPushSupported())
    const [needsInstall] = useState(() => needsInstallForPush())
    const [permission, setPermission] = useState<PushPermissionState>(() => getPushPermission())
    const [enabled, setEnabled] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const refresh = useCallback(async () => {
        setPermission(getPushPermission())
        if (!supported || !userId) {
            setEnabled(false)
            return
        }
        const sub = await getExistingPushSubscription()
        setEnabled(!!sub && Notification.permission === 'granted')
    }, [supported, userId])

    useEffect(() => {
        void refresh()
    }, [refresh])

    useEffect(() => {
        if (!userId) return
        void syncPushSubscriptionIfGranted(userId).then(() => refresh())
    }, [userId, refresh])

    const enable = useCallback(async () => {
        if (!userId) return false
        setLoading(true)
        setError(null)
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
        loading,
        error,
        enable,
        disable,
        clearError: () => setError(null),
    }
}

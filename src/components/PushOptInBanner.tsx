/**
 * @component PushOptInBanner
 * @description Pedido único (por utilizador) para activar Web Push — todos os perfis
 */

import { useEffect, useState } from 'react'
import {
    enablePushNotifications,
    getPushPermission,
    isPushSupported,
    needsInstallForPush,
} from '../utils/pushNotifications'
import { Icons } from './ui/Icons'

const dismissKey = (userId: string) => `edugest_push_optin_dismissed_${userId}`

interface Props {
    userId: string
}

export const PushOptInBanner: React.FC<Props> = ({ userId }) => {
    const [visible, setVisible] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        if (!userId || !isPushSupported()) {
            setVisible(false)
            return
        }
        if (typeof localStorage !== 'undefined' && localStorage.getItem(dismissKey(userId))) {
            setVisible(false)
            return
        }
        const permission = getPushPermission()
        if (permission === 'granted' || permission === 'denied' || permission === 'unsupported') {
            setVisible(false)
            return
        }
        // default — ainda não pediu
        setVisible(true)
    }, [userId])

    if (!visible) return null

    const dismiss = () => {
        try {
            localStorage.setItem(dismissKey(userId), String(Date.now()))
        } catch {
            /* ignore */
        }
        setVisible(false)
    }

    const activate = async () => {
        setLoading(true)
        setError(null)
        if (needsInstallForPush()) {
            setLoading(false)
            setError(
                'No iPhone/iPad, abra o EduGest a partir do ícone no ecrã inicial e tente de novo.',
            )
            return
        }
        const result = await enablePushNotifications(userId)
        setLoading(false)
        if (!result.ok) {
            setError(result.error || 'Não foi possível activar.')
            return
        }
        dismiss()
    }

    return (
        <div className="mx-4 md:mx-8 mt-3 md:mt-4">
            <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3.5 shadow-sm">
                <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                        <Icons.Bell className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900">
                            Activar alertas neste telemóvel
                        </p>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                            Só recebe alertas que digam respeito à sua conta (não os de outros
                            perfis), mesmo com a app fechada.
                        </p>
                        {error && (
                            <p className="text-xs text-red-600 mt-2" role="alert">
                                {error}
                            </p>
                        )}
                        <div className="flex flex-wrap gap-2 mt-3">
                            <button
                                type="button"
                                disabled={loading}
                                onClick={() => void activate()}
                                className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-sm font-medium rounded-lg bg-primary-600 text-white hover:bg-primary-700 disabled:opacity-50"
                            >
                                {loading ? <Icons.Spinner className="w-4 h-4" /> : <Icons.Bell className="w-4 h-4" />}
                                Activar
                            </button>
                            <button
                                type="button"
                                disabled={loading}
                                onClick={dismiss}
                                className="inline-flex items-center justify-center h-9 px-3 text-sm font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            >
                                Agora não
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    )
}

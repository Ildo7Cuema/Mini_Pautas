/**
 * @component PushNotificationSettings
 * @description Interruptor de Web Push — activo por omissão; o utilizador pode desligar
 */

import { useState } from 'react'
import { usePushNotifications } from '../hooks/usePushNotifications'
import { createNotification } from '../utils/notificationApi'
import { Icons } from './ui/Icons'

interface Props {
    userId: string
}

export const PushNotificationSettings: React.FC<Props> = ({ userId }) => {
    const {
        supported,
        needsInstall,
        permission,
        enabled,
        subscribed,
        loading,
        error,
        enable,
        disable,
        clearError,
    } = usePushNotifications(userId)
    const [testing, setTesting] = useState(false)
    const [testMsg, setTestMsg] = useState<string | null>(null)

    const sendTestPush = async () => {
        setTesting(true)
        setTestMsg(null)
        const stamp = new Date().toLocaleTimeString('pt-AO', { hour: '2-digit', minute: '2-digit' })
        const { error: insertErr } = await createNotification(
            userId,
            'sistema',
            '🔔 Teste Web Push',
            `Notificação de teste às ${stamp}. Feche a app e confirme se o telemóvel a mostra.`,
            {
                link: 'settings',
                seed_marker: 'web-push-seed-test',
                force_push: true,
                source: 'settings-ui',
            },
        )
        setTesting(false)
        setTestMsg(
            insertErr
                ? 'Falha ao criar notificação de teste.'
                : 'Teste enviado. Feche a app e verifique a notificação do sistema.',
        )
    }

    if (!supported) {
        return (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5">
                <p className="text-sm text-slate-600">
                    Este browser não suporta notificações push. No telemóvel use Chrome (Android)
                    ou o EduGest instalado no ecrã inicial (iOS 16.4+).
                </p>
            </div>
        )
    }

    return (
        <div className="space-y-3">
            {needsInstall && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5">
                    <p className="text-sm text-amber-900 font-medium">Instale a app no iPhone/iPad</p>
                    <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                        No Safari: Partilhar → Adicionar ao Ecrã de Início. Abra pelo ícone para o
                        sistema poder entregar notificações com a app fechada.
                    </p>
                </div>
            )}

            <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900">Notificações no telemóvel</p>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Activas por omissão para o seu perfil. Só recebe alertas que lhe digam
                        respeito. Pode desactivar a qualquer momento.
                    </p>
                    {permission === 'denied' && (
                        <p className="text-xs text-red-600 mt-2">
                            Permissão bloqueada nas definições do sistema. Reactive-a para voltar a
                            receber push.
                        </p>
                    )}
                </div>

                <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    disabled={loading || needsInstall || permission === 'denied'}
                    onClick={() => {
                        clearError()
                        if (enabled) void disable()
                        else void enable()
                    }}
                    className={[
                        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors',
                        'focus:outline-none focus:ring-2 focus:ring-primary-500/30 focus:ring-offset-1',
                        'disabled:opacity-50 disabled:cursor-not-allowed',
                        enabled ? 'bg-primary-600' : 'bg-slate-300',
                    ].join(' ')}
                >
                    <span
                        className={[
                            'inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                            enabled ? 'translate-x-6' : 'translate-x-1',
                        ].join(' ')}
                    />
                </button>
            </div>

            {loading && (
                <p className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                    <Icons.Spinner className="w-3.5 h-3.5" />
                    A actualizar…
                </p>
            )}

            {error && (
                <p className="text-xs text-red-600 leading-relaxed" role="alert">
                    {error}
                </p>
            )}

            {enabled && !error && (
                <p className="text-xs text-emerald-700 inline-flex items-center gap-1.5">
                    <Icons.Check className="w-3.5 h-3.5" />
                    {subscribed
                        ? 'Activas neste dispositivo'
                        : 'Activas — a concluir permissão do sistema…'}
                </p>
            )}

            {!enabled && !error && (
                <p className="text-xs text-slate-500">Desactivadas neste dispositivo.</p>
            )}

            {enabled && (
                <div className="pt-1">
                    <button
                        type="button"
                        disabled={testing}
                        onClick={() => void sendTestPush()}
                        className={[
                            'inline-flex items-center justify-center gap-1.5 h-9 px-3 text-sm font-medium rounded-lg',
                            'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                            'focus:outline-none focus:ring-2 focus:ring-primary-500/20',
                            'disabled:opacity-50 disabled:cursor-not-allowed',
                        ].join(' ')}
                    >
                        {testing ? <Icons.Spinner className="w-4 h-4" /> : <Icons.Bell className="w-4 h-4" />}
                        Enviar teste agora
                    </button>
                    {testMsg && (
                        <p
                            className={`text-xs mt-2 leading-relaxed ${
                                testMsg.startsWith('Falha') ? 'text-red-600' : 'text-slate-600'
                            }`}
                        >
                            {testMsg}
                        </p>
                    )}
                </div>
            )}
        </div>
    )
}

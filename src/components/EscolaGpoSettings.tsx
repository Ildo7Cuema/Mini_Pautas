/*
component-meta:
  name: EscolaGpoSettings
  description: Compact panel for ESCOLA admin to configure online propinas payment via GPO
  responsive: true
*/

import React, { useEffect, useState } from 'react'
import {
    getEscolaGpoConfig,
    saveEscolaGpoConfig,
    type EscolaGpoConfig,
    type SaveEscolaGpoPayload,
} from '../utils/escolaGpo'

interface EscolaGpoSettingsProps {
    escolaId: string
}

export const EscolaGpoSettings: React.FC<EscolaGpoSettingsProps> = ({ escolaId }) => {
    const [config, setConfig] = useState<EscolaGpoConfig | null>(null)
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [expanded, setExpanded] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)

    // Form state — only set when user opens the panel
    const [form, setForm] = useState<{
        pagamento_online_habilitado: boolean
        provider_ativo: 'emis_gpo' | 'proxypay' | 'appypay'
        ambiente: 'sandbox' | 'producao'
        modo_integracao: 'api' | 'webframe'
        merchant_id: string
        client_id: string
        client_secret: string
        webhook_secret: string
        api_url: string
    }>({
        pagamento_online_habilitado: false,
        provider_ativo: 'emis_gpo',
        ambiente: 'sandbox',
        modo_integracao: 'api',
        merchant_id: '',
        client_id: '',
        client_secret: '',
        webhook_secret: '',
        api_url: '',
    })

    useEffect(() => {
        if (escolaId) loadConfig()
    }, [escolaId])

    async function loadConfig() {
        setLoading(true)
        setError(null)
        try {
            const cfg = await getEscolaGpoConfig(escolaId)
            if (cfg) {
                setConfig(cfg)
                setForm({
                    pagamento_online_habilitado: cfg.pagamento_online_habilitado,
                    provider_ativo: cfg.provider_ativo || 'emis_gpo',
                    ambiente: cfg.ambiente || 'sandbox',
                    modo_integracao:
                        cfg.modo_integracao === 'webframe' || (cfg.modo_integracao as string) === 'iframe'
                            ? 'webframe'
                            : 'api',
                    merchant_id: cfg.merchant_id || '',
                    client_id: '',
                    client_secret: '',
                    webhook_secret: '',
                    api_url: cfg.api_url || '',
                })
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao carregar configuração')
        } finally {
            setLoading(false)
        }
    }

    async function handleSave(e: React.FormEvent) {
        e.preventDefault()
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
            const payload: SaveEscolaGpoPayload = {
                escola_id: escolaId,
                pagamento_online_habilitado: form.pagamento_online_habilitado,
                provider_ativo: form.provider_ativo,
                ambiente: form.ambiente,
                modo_integracao: form.modo_integracao,
                merchant_id: form.merchant_id || undefined,
                client_id: form.client_id || undefined,
                client_secret: form.client_secret || undefined,
                webhook_secret: form.webhook_secret || undefined,
                api_url: form.api_url || undefined,
            }
            const updated = await saveEscolaGpoConfig(payload)
            setConfig(updated)
            setForm((prev) => ({
                ...prev,
                pagamento_online_habilitado: updated.pagamento_online_habilitado,
                provider_ativo: updated.provider_ativo,
                ambiente: updated.ambiente,
                modo_integracao:
                    updated.modo_integracao === 'webframe' || (updated.modo_integracao as string) === 'iframe'
                        ? 'webframe'
                        : 'api',
                merchant_id: updated.merchant_id || '',
                api_url: updated.api_url || '',
                // Clear sensitive fields after save
                client_id: '',
                client_secret: '',
                webhook_secret: '',
            }))
            setSuccess('Configuração guardada com sucesso.')
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Erro ao guardar')
        } finally {
            setSaving(false)
        }
    }

    async function copyWebhookUrl() {
        const url = config?.webhook_url || ''
        if (!url) return
        try {
            await navigator.clipboard.writeText(url)
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        } catch {
            /* ignore */
        }
    }

    const isOnline = config?.pagamento_online_habilitado ?? false
    const hasCredentials = config?.credenciais_configuradas ?? false

    return (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            {/* Header / Toggle */}
            <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-slate-50 transition-colors"
                aria-expanded={expanded}
            >
                <div className="flex items-center gap-3">
                    {/* GPO icon */}
                    <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${
                            isOnline ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-500'
                        }`}
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"
                            />
                        </svg>
                    </div>
                    <div>
                        <p className="font-semibold text-slate-900 text-sm">Gateway de Pagamento Online (Propinas)</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                            {loading
                                ? 'A carregar…'
                                : isOnline
                                ? hasCredentials
                                    ? 'Pagamento online activo'
                                    : 'Activo — credenciais em falta'
                                : 'Desactivado — pagamento apenas presencial'}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3 flex-shrink-0">
                    <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                            isOnline
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                        }`}
                    >
                        {isOnline ? 'Online' : 'Manual'}
                    </span>
                    <svg
                        className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                    >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                </div>
            </button>

            {/* Expanded panel */}
            {expanded && (
                <div className="border-t border-slate-100 px-5 py-5">
                    {error && (
                        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
                            {error}
                        </div>
                    )}
                    {success && (
                        <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-700">
                            {success}
                        </div>
                    )}

                    <form onSubmit={handleSave} className="space-y-4">
                        {/* Enable toggle */}
                        <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-slate-50 cursor-pointer">
                            <div>
                                <p className="text-sm font-medium text-slate-800">
                                    Activar pagamento online de propinas
                                </p>
                                <p className="text-xs text-slate-500">
                                    Alunos e encarregados poderão pagar via Multicaixa Express
                                </p>
                            </div>
                            <button
                                type="button"
                                role="switch"
                                aria-checked={form.pagamento_online_habilitado}
                                onClick={() =>
                                    setForm((f) => ({
                                        ...f,
                                        pagamento_online_habilitado: !f.pagamento_online_habilitado,
                                    }))
                                }
                                className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none ${
                                    form.pagamento_online_habilitado
                                        ? 'bg-primary-600'
                                        : 'bg-slate-300'
                                }`}
                            >
                                <span
                                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                        form.pagamento_online_habilitado ? 'translate-x-6' : 'translate-x-1'
                                    }`}
                                />
                            </button>
                        </label>

                        {/* Provider + Ambiente + Integração */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                    Provider
                                </label>
                                <select
                                    value={form.provider_ativo}
                                    onChange={(e) =>
                                        setForm((f) => ({
                                            ...f,
                                            provider_ativo: e.target.value as typeof form.provider_ativo,
                                        }))
                                    }
                                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                                >
                                    <option value="emis_gpo">EMIS GPO</option>
                                    <option value="proxypay">ProxyPay</option>
                                    <option value="appypay">AppyPay</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                    Ambiente
                                </label>
                                <select
                                    value={form.ambiente}
                                    onChange={(e) =>
                                        setForm((f) => ({
                                            ...f,
                                            ambiente: e.target.value as typeof form.ambiente,
                                        }))
                                    }
                                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                                >
                                    <option value="sandbox">Sandbox (Testes)</option>
                                    <option value="producao">Produção</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                    Integração
                                </label>
                                <select
                                    value={form.modo_integracao}
                                    onChange={(e) =>
                                        setForm((f) => ({
                                            ...f,
                                            modo_integracao: e.target.value as 'api' | 'webframe',
                                        }))
                                    }
                                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                                >
                                    <option value="api">API (redirect)</option>
                                    <option value="webframe">Webframe (embutido)</option>
                                </select>
                            </div>
                        </div>
                        <p className="text-xs text-slate-500 -mt-2">
                            Forma de integração permitida: apenas <strong>API</strong> ou <strong>Webframe</strong>.
                        </p>

                        {/* Credentials */}
                        <div className="space-y-3">
                            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                                Credenciais do Provider
                            </p>
                            <p className="text-xs text-slate-400">
                                Deixe em branco para manter o valor actual (marcado com ****).
                            </p>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 mb-1">
                                    Merchant ID
                                </label>
                                <input
                                    type="text"
                                    value={form.merchant_id}
                                    placeholder={config?.merchant_id || ''}
                                    onChange={(e) =>
                                        setForm((f) => ({ ...f, merchant_id: e.target.value }))
                                    }
                                    className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        Client ID{' '}
                                        {config?.client_id_masked && (
                                            <span className="font-mono text-slate-400">
                                                (actual: {config.client_id_masked})
                                            </span>
                                        )}
                                    </label>
                                    <input
                                        type="text"
                                        value={form.client_id}
                                        placeholder="Novo valor…"
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, client_id: e.target.value }))
                                        }
                                        className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
                                        autoComplete="off"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        Client Secret{' '}
                                        {config?.client_secret_masked && (
                                            <span className="font-mono text-slate-400">
                                                (actual: {config.client_secret_masked})
                                            </span>
                                        )}
                                    </label>
                                    <input
                                        type="password"
                                        value={form.client_secret}
                                        placeholder="Novo valor…"
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, client_secret: e.target.value }))
                                        }
                                        className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
                                        autoComplete="new-password"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        Webhook Secret{' '}
                                        {config?.webhook_secret_masked && (
                                            <span className="font-mono text-slate-400">
                                                (actual: {config.webhook_secret_masked})
                                            </span>
                                        )}
                                    </label>
                                    <input
                                        type="password"
                                        value={form.webhook_secret}
                                        placeholder="Novo valor…"
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, webhook_secret: e.target.value }))
                                        }
                                        className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
                                        autoComplete="new-password"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-medium text-slate-600 mb-1">
                                        API URL (opcional)
                                    </label>
                                    <input
                                        type="url"
                                        value={form.api_url}
                                        placeholder="https://gpo.emis.co.ao/api/v1"
                                        onChange={(e) =>
                                            setForm((f) => ({ ...f, api_url: e.target.value }))
                                        }
                                        className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary-500"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Webhook URL */}
                        {config?.webhook_url && (
                            <div>
                                <p className="text-xs font-medium text-slate-600 mb-1">
                                    Webhook URL (configure no painel do provider)
                                </p>
                                <div className="flex items-center gap-2">
                                    <code className="flex-1 text-xs bg-slate-100 rounded-lg px-3 py-2 text-slate-700 truncate select-all">
                                        {config.webhook_url}
                                    </code>
                                    <button
                                        type="button"
                                        onClick={copyWebhookUrl}
                                        className="flex-shrink-0 px-3 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg text-slate-700 transition-colors"
                                    >
                                        {copied ? '✓ Copiado' : 'Copiar'}
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Credentials status indicator */}
                        {!hasCredentials && (
                            <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
                                <svg className="w-4 h-4 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                </svg>
                                Credenciais ainda não configuradas. Preencha Client ID, Secret e Merchant ID
                                para poder activar pagamento online.
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={saving}
                            className="w-full py-2.5 px-4 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors"
                        >
                            {saving ? 'A guardar…' : 'Guardar Configuração'}
                        </button>
                    </form>
                </div>
            )}
        </div>
    )
}

export default EscolaGpoSettings

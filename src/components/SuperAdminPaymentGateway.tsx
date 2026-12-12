/**
 * @component SuperAdminPaymentGateway
 * @description SUPERADMIN page to configure the payment gateway (GPO/ProxyPay/AppyPay)
 * @responsive true
 */

import React, { useEffect, useState } from 'react'
import {
    getPaymentGatewayAdminConfig,
    savePaymentGatewayAdminConfig,
    type PaymentGatewayAdminConfig,
} from '../utils/license'

type Provider = 'emis_gpo' | 'proxypay' | 'appypay' | 'manual'
type ModoIntegracao = 'api' | 'webframe'

const PROVIDER_LABELS: Record<Provider, string> = {
    emis_gpo: 'EMIS GPO',
    proxypay: 'ProxyPay',
    appypay: 'AppyPay',
    manual: 'Manual (sem gateway)',
}

const PROVIDER_DESCRIPTIONS: Record<Provider, string> = {
    emis_gpo: 'Gateway nacional Multicaixa Express via EMIS',
    proxypay: 'Referências de pagamento via ProxyPay Angola',
    appypay: 'Pagamentos via AppyPay Angola',
    manual: 'Apenas transferência bancária com aprovação manual',
}

const INTEGRACAO_LABELS: Record<ModoIntegracao, string> = {
    api: 'API',
    webframe: 'Webframe',
}

const INTEGRACAO_DESCRIPTIONS: Record<ModoIntegracao, string> = {
    api: 'Checkout por redireccionamento para a URL do gateway (recomendado)',
    webframe: 'Checkout embutido por Webframe dentro da aplicação',
}

function MaskedInput({
    value,
    onChange,
    placeholder,
    label,
}: {
    value: string
    onChange: (v: string) => void
    placeholder: string
    label: string
}) {
    const [show, setShow] = useState(false)
    return (
        <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">{label}</label>
            <div className="relative">
                <input
                    type={show ? 'text' : 'password'}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={placeholder}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 pr-10"
                />
                <button
                    type="button"
                    onClick={() => setShow(!show)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                    {show ? (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 4.411m0 0L21 21" />
                        </svg>
                    ) : (
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                    )}
                </button>
            </div>
            <p className="text-xs text-slate-500 mt-1">Deixe em branco para manter o valor actual</p>
        </div>
    )
}

export const SuperAdminPaymentGateway: React.FC = () => {
    const [loading, setLoading] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [success, setSuccess] = useState<string | null>(null)

    // Gateway config state
    const [onlineEnabled, setOnlineEnabled] = useState(false)
    const [provider, setProvider] = useState<Provider>('manual')
    const [ambiente, setAmbiente] = useState<'sandbox' | 'producao'>('sandbox')
    const [modoIntegracao, setModoIntegracao] = useState<ModoIntegracao>('api')
    const [merchantId, setMerchantId] = useState('')
    const [clientId, setClientId] = useState('')
    const [clientSecret, setClientSecret] = useState('')
    const [webhookSecret, setWebhookSecret] = useState('')
    const [apiUrl, setApiUrl] = useState('')
    const [webhookUrl, setWebhookUrl] = useState('')
    const [credenciaisConfiguradas, setCredenciaisConfiguradas] = useState(false)

    // Dados bancários
    const [banco, setBanco] = useState('')
    const [conta, setConta] = useState('')
    const [iban, setIban] = useState('')
    const [titular, setTitular] = useState('')
    const [instrucoesBancarias, setInstrucoesBancarias] = useState('')

    // WhatsApp
    const [whatsappNumero, setWhatsappNumero] = useState('')
    const [whatsappNome, setWhatsappNome] = useState('')

    // Copied state
    const [copied, setCopied] = useState(false)

    useEffect(() => {
        loadConfig()
    }, [])

    const loadConfig = async () => {
        setLoading(true)
        setError(null)
        try {
            const cfg = await getPaymentGatewayAdminConfig()
            if (cfg) {
                setOnlineEnabled(cfg.pagamento_online_habilitado ?? false)
                setProvider((cfg.provider_ativo as Provider) || 'manual')
                setAmbiente(cfg.ambiente || 'sandbox')
                setModoIntegracao(
                    cfg.modo_integracao === 'webframe' || (cfg.modo_integracao as string) === 'iframe'
                        ? 'webframe'
                        : 'api',
                )
                setMerchantId(cfg.merchant_id || '')
                setClientId(cfg.client_id || '')
                setWebhookUrl(cfg.webhook_url || '')
                setCredenciaisConfiguradas(cfg.credenciais_configuradas ?? false)
                // Blank out secrets — user must re-enter to change
                setClientSecret('')
                setWebhookSecret('')
                setApiUrl(cfg.api_url || '')

                if (cfg.dados_bancarios) {
                    setBanco(cfg.dados_bancarios.banco || '')
                    setConta(cfg.dados_bancarios.conta || '')
                    setIban(cfg.dados_bancarios.iban || '')
                    setTitular(cfg.dados_bancarios.titular || '')
                    setInstrucoesBancarias(cfg.dados_bancarios.instrucoes || '')
                }
                if (cfg.superadmin_whatsapp) {
                    setWhatsappNumero(cfg.superadmin_whatsapp.numero || '')
                    setWhatsappNome(cfg.superadmin_whatsapp.nome || '')
                }
            }
        } catch {
            setError('Erro ao carregar configuração do gateway')
        } finally {
            setLoading(false)
        }
    }

    const handleSave = async () => {
        setSaving(true)
        setError(null)
        setSuccess(null)

        const payload: Partial<PaymentGatewayAdminConfig> = {
            pagamento_online_habilitado: onlineEnabled,
            provider_ativo: provider,
            ambiente,
            modo_integracao: modoIntegracao,
            merchant_id: merchantId || undefined,
            api_url: apiUrl || undefined,
            dados_bancarios: {
                banco,
                conta,
                iban,
                titular,
                instrucoes: instrucoesBancarias || undefined,
            },
            superadmin_whatsapp: {
                numero: whatsappNumero,
                nome: whatsappNome,
            },
        }

        // Only send secrets if the user typed something
        if (clientId) (payload as any).client_id = clientId
        if (clientSecret) (payload as any).client_secret = clientSecret
        if (webhookSecret) (payload as any).webhook_secret = webhookSecret

        const result = await savePaymentGatewayAdminConfig(payload)
        if (result.success) {
            setSuccess('Configuração guardada com sucesso!')
            setClientSecret('')
            setWebhookSecret('')
            await loadConfig()
        } else {
            setError(result.error || 'Erro ao guardar configuração')
        }
        setSaving(false)
    }

    const handleCopyWebhook = () => {
        if (!webhookUrl) return
        navigator.clipboard.writeText(webhookUrl).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 2000)
        })
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center min-h-[400px]">
                <div className="w-10 h-10 border-4 border-primary-200 border-t-primary-600 rounded-full animate-spin" />
            </div>
        )
    }

    return (
        <div className="max-w-3xl mx-auto space-y-6 pb-12">
            {/* Page header */}
            <div>
                <h1 className="text-2xl font-bold text-slate-900">Gateway de Pagamentos</h1>
                <p className="text-slate-500 text-sm mt-1">Configure o processador de pagamentos online para subscrições</p>
            </div>

            {/* Alerts */}
            {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm flex items-start gap-2">
                    <svg className="w-5 h-5 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    {error}
                </div>
            )}
            {success && (
                <div className="bg-green-50 border border-green-200 rounded-xl p-4 text-green-700 text-sm flex items-start gap-2">
                    <svg className="w-5 h-5 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    {success}
                </div>
            )}

            {/* Card 1: Toggle online payments */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                        <h2 className="font-semibold text-slate-900">Pagamentos Online</h2>
                        <p className="text-xs text-slate-500 mt-0.5">Activar ou desactivar gateway de pagamento automático</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            const next = !onlineEnabled
                            if (next && provider === 'manual') {
                                setError(
                                    'Seleccione um gateway (EMIS GPO, ProxyPay ou AppyPay) e preencha as credenciais antes de activar pagamentos online.',
                                )
                                return
                            }
                            if (next && !credenciaisConfiguradas && !clientId && !clientSecret && !merchantId) {
                                setError(
                                    'Preencha Merchant ID, Client ID e Client Secret antes de activar pagamentos online.',
                                )
                                return
                            }
                            setError(null)
                            setOnlineEnabled(next)
                        }}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-2 ${
                            onlineEnabled ? 'bg-primary-600' : 'bg-slate-200'
                        }`}
                    >
                        <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                                onlineEnabled ? 'translate-x-6' : 'translate-x-1'
                            }`}
                        />
                    </button>
                </div>
                <div className="px-6 py-4">
                    <p className={`text-sm font-medium ${onlineEnabled ? 'text-green-700' : 'text-slate-500'}`}>
                        {onlineEnabled
                            ? '✅ Pagamentos online activados — os utilizadores verão o botão "Pagar online"'
                            : '⏸️ Modo manual — os utilizadores fazem transferência e enviam comprovativo'}
                    </p>
                </div>
            </div>

            {/* Card 2: Provider selection */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-900">Provider de Pagamento</h2>
                    <p className="text-xs text-slate-500 mt-0.5">Seleccione o gateway a utilizar</p>
                </div>
                <div className="px-6 py-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(Object.keys(PROVIDER_LABELS) as Provider[]).map((p) => (
                        <button
                            key={p}
                            type="button"
                            onClick={() => {
                                setProvider(p)
                                // Manual mode cannot run online payments
                                if (p === 'manual') setOnlineEnabled(false)
                            }}
                            className={`text-left px-4 py-3 rounded-xl border-2 transition-all ${
                                provider === p
                                    ? 'border-primary-500 bg-primary-50'
                                    : 'border-slate-200 hover:border-slate-300 bg-white'
                            }`}
                        >
                            <p className={`font-semibold text-sm ${provider === p ? 'text-primary-700' : 'text-slate-800'}`}>
                                {PROVIDER_LABELS[p]}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">{PROVIDER_DESCRIPTIONS[p]}</p>
                        </button>
                    ))}
                </div>
            </div>

            {/* Card 3: Integration mode (API | Webframe) */}
            {provider !== 'manual' && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-100">
                        <h2 className="font-semibold text-slate-900">Forma de Integração</h2>
                        <p className="text-xs text-slate-500 mt-0.5">Apenas API ou Webframe</p>
                    </div>
                    <div className="px-6 py-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(['api', 'webframe'] as ModoIntegracao[]).map((m) => (
                            <button
                                key={m}
                                type="button"
                                onClick={() => setModoIntegracao(m)}
                                className={`text-left px-4 py-3 rounded-xl border-2 transition-all ${
                                    modoIntegracao === m
                                        ? 'border-primary-500 bg-primary-50'
                                        : 'border-slate-200 hover:border-slate-300 bg-white'
                                }`}
                            >
                                <p className={`font-semibold text-sm ${modoIntegracao === m ? 'text-primary-700' : 'text-slate-800'}`}>
                                    {INTEGRACAO_LABELS[m]}
                                </p>
                                <p className="text-xs text-slate-500 mt-0.5">{INTEGRACAO_DESCRIPTIONS[m]}</p>
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Card 4: Credentials (only when not manual) */}
            {provider !== 'manual' && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                        <div>
                            <h2 className="font-semibold text-slate-900">Credenciais — {PROVIDER_LABELS[provider]}</h2>
                            <p className="text-xs text-slate-500 mt-0.5">As chaves secretas são armazenadas de forma segura</p>
                        </div>
                        {credenciaisConfiguradas && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-green-700 bg-green-100 px-2.5 py-1 rounded-full">
                                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                </svg>
                                Configuradas
                            </span>
                        )}
                    </div>
                    <div className="px-6 py-5 space-y-4">
                        {/* Ambiente */}
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">Ambiente</label>
                            <div className="flex gap-3">
                                {(['sandbox', 'producao'] as const).map((a) => (
                                    <button
                                        key={a}
                                        type="button"
                                        onClick={() => setAmbiente(a)}
                                        className={`flex-1 py-2 px-4 rounded-lg border-2 text-sm font-medium transition-all ${
                                            ambiente === a
                                                ? a === 'producao'
                                                    ? 'border-green-500 bg-green-50 text-green-700'
                                                    : 'border-amber-400 bg-amber-50 text-amber-700'
                                                : 'border-slate-200 text-slate-500 hover:border-slate-300'
                                        }`}
                                    >
                                        {a === 'sandbox' ? '🔧 Sandbox' : '🚀 Produção'}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Merchant ID */}
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">Merchant ID</label>
                            <input
                                type="text"
                                value={merchantId}
                                onChange={(e) => setMerchantId(e.target.value)}
                                placeholder="merchant_xxxx"
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                            />
                        </div>

                        {/* Client ID */}
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">Client ID</label>
                            <input
                                type="text"
                                value={clientId}
                                onChange={(e) => setClientId(e.target.value)}
                                placeholder="client_xxxx"
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                            />
                        </div>

                        {/* Client Secret */}
                        <MaskedInput
                            value={clientSecret}
                            onChange={setClientSecret}
                            placeholder="Deixe em branco para manter"
                            label="Client Secret"
                        />

                        {/* Webhook Secret */}
                        <MaskedInput
                            value={webhookSecret}
                            onChange={setWebhookSecret}
                            placeholder="Deixe em branco para manter"
                            label="Webhook Secret"
                        />

                        {/* API URL */}
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">API URL (opcional)</label>
                            <input
                                type="url"
                                value={apiUrl}
                                onChange={(e) => setApiUrl(e.target.value)}
                                placeholder="https://api.provider.com/v1"
                                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                            />
                        </div>

                        {/* Webhook URL (read-only, copyable) */}
                        {webhookUrl && (
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">Webhook URL (para configurar no provider)</label>
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        readOnly
                                        value={webhookUrl}
                                        className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-600 font-mono cursor-default"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleCopyWebhook}
                                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg text-sm font-medium text-slate-700 transition-colors flex items-center gap-1.5"
                                    >
                                        {copied ? (
                                            <>
                                                <svg className="w-4 h-4 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                                </svg>
                                                Copiado
                                            </>
                                        ) : (
                                            <>
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                                </svg>
                                                Copiar
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Card 4: Dados bancários */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-900">Dados para Transferência Bancária</h2>
                    <p className="text-xs text-slate-500 mt-0.5">Exibidos nas instruções de pagamento manual</p>
                </div>
                <div className="px-6 py-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Banco</label>
                        <input
                            type="text"
                            value={banco}
                            onChange={(e) => setBanco(e.target.value)}
                            placeholder="ex: BAI, BFA, BIC"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Titular</label>
                        <input
                            type="text"
                            value={titular}
                            onChange={(e) => setTitular(e.target.value)}
                            placeholder="Nome do titular da conta"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Número de Conta</label>
                        <input
                            type="text"
                            value={conta}
                            onChange={(e) => setConta(e.target.value)}
                            placeholder="000.000.000-00"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">IBAN</label>
                        <input
                            type="text"
                            value={iban}
                            onChange={(e) => setIban(e.target.value)}
                            placeholder="AO06.0000.0000.0000.0000.0000.0"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                        />
                    </div>
                    <div className="sm:col-span-2">
                        <label className="block text-sm font-medium text-slate-700 mb-1">Instruções adicionais (opcional)</label>
                        <textarea
                            value={instrucoesBancarias}
                            onChange={(e) => setInstrucoesBancarias(e.target.value)}
                            placeholder="ex: Indicar referência no descritivo da transferência"
                            rows={2}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500 resize-none"
                        />
                    </div>
                </div>
            </div>

            {/* Card 5: WhatsApp de suporte */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100">
                    <h2 className="font-semibold text-slate-900">Contacto WhatsApp do Suporte</h2>
                    <p className="text-xs text-slate-500 mt-0.5">Número para onde os utilizadores enviam comprovativos</p>
                </div>
                <div className="px-6 py-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Nome</label>
                        <input
                            type="text"
                            value={whatsappNome}
                            onChange={(e) => setWhatsappNome(e.target.value)}
                            placeholder="ex: Suporte EduGest"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                        />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Número (formato internacional)</label>
                        <input
                            type="text"
                            value={whatsappNumero}
                            onChange={(e) => setWhatsappNumero(e.target.value)}
                            placeholder="+244 9XX XXX XXX"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-primary-500"
                        />
                    </div>
                </div>
            </div>

            {/* Save button */}
            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="px-6 py-2.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-60 text-white rounded-xl font-semibold text-sm transition-colors flex items-center gap-2 shadow-sm"
                >
                    {saving ? (
                        <>
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            A guardar...
                        </>
                    ) : (
                        <>
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                            </svg>
                            Guardar Configuração
                        </>
                    )}
                </button>
            </div>
        </div>
    )
}

export default SuperAdminPaymentGateway

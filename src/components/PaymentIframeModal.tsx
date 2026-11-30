/**
 * Modal that embeds the GPO checkout URL in an iframe.
 */

import React from 'react'

interface PaymentIframeModalProps {
    url: string
    title?: string
    onClose: () => void
}

export const PaymentIframeModal: React.FC<PaymentIframeModalProps> = ({
    url,
    title = 'Pagamento Online',
    onClose,
}) => {
    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
            <div className="bg-white w-full sm:max-w-3xl sm:rounded-2xl rounded-t-2xl shadow-xl flex flex-col max-h-[95vh] sm:max-h-[90vh]">
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                    <div>
                        <h3 className="font-semibold text-slate-900 text-sm sm:text-base">{title}</h3>
                        <p className="text-xs text-slate-500">Conclua o pagamento na janela abaixo</p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        aria-label="Fechar"
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
                <div className="flex-1 min-h-[60vh] bg-slate-50">
                    <iframe
                        src={url}
                        title={title}
                        className="w-full h-full min-h-[60vh] border-0"
                        allow="payment *"
                        sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-top-navigation-by-user-activation"
                    />
                </div>
                <div className="px-4 py-3 border-t border-slate-200 flex justify-end gap-2">
                    <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-primary-600 hover:underline px-3 py-2"
                    >
                        Abrir numa nova janela
                    </a>
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 rounded-lg bg-slate-100 text-slate-700 text-sm font-medium hover:bg-slate-200"
                    >
                        Fechar
                    </button>
                </div>
            </div>
        </div>
    )
}

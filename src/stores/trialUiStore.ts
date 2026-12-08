import { create } from 'zustand'

interface TrialUiState {
    plansModalOpen: boolean
    plansModalReason: string
    openPlansModal: (reason?: string) => void
    closePlansModal: () => void
}

export const TRIAL_EXIT_PLANS_REASON =
    'Sair do modo de teste e activar a assinatura paga. Escolha um plano para usar o EduGest sem limites de demonstração.'

const DEFAULT_REASON = TRIAL_EXIT_PLANS_REASON

export const useTrialUiStore = create<TrialUiState>((set) => ({
    plansModalOpen: false,
    plansModalReason: DEFAULT_REASON,
    openPlansModal: (reason) =>
        set({
            plansModalOpen: true,
            plansModalReason: reason?.trim() || DEFAULT_REASON,
        }),
    closePlansModal: () => set({ plansModalOpen: false }),
}))

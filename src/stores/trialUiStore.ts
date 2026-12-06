import { create } from 'zustand'

interface TrialUiState {
    plansModalOpen: boolean
    plansModalReason: string
    openPlansModal: (reason?: string) => void
    closePlansModal: () => void
}

const DEFAULT_REASON =
    'Limite do período de teste atingido. Escolha um plano para continuar a usar o EduGest sem restrições.'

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

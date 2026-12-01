/**
 * Finance / propinas policy for hybrid mode.
 *
 * Rule (product): keep financial flows online-only ONLY when GPO online payments
 * are configured for the school. Manual desk registration may work offline otherwise.
 */

import { getMeta, setMeta } from './db'
import { getConnectivitySnapshot } from './connectivity'
import { isEscolaPropinasOnlineEnabled } from '../utils/escolaGpo'

function gpoMetaKey(escolaId: string) {
    return `gpo_propinas_enabled:${escolaId}`
}

/** Persist last-known GPO flag (used when offline). */
export async function cacheGpoPropinasEnabled(escolaId: string, enabled: boolean): Promise<void> {
    await setMeta(gpoMetaKey(escolaId), enabled)
}

export async function getCachedGpoPropinasEnabled(escolaId: string): Promise<boolean | null> {
    const v = await getMeta<boolean>(gpoMetaKey(escolaId))
    return typeof v === 'boolean' ? v : null
}

/**
 * Returns true when financial mutations must require a live server (GPO configured).
 */
export async function isFinanceOnlineOnly(escolaId: string): Promise<boolean> {
    if (!escolaId) return false

    const probe = getConnectivitySnapshot()
    if (probe.browserOnline && probe.serverReachable) {
        try {
            const enabled = await isEscolaPropinasOnlineEnabled(escolaId)
            await cacheGpoPropinasEnabled(escolaId, enabled)
            return enabled
        } catch {
            const cached = await getCachedGpoPropinasEnabled(escolaId)
            return cached === true
        }
    }

    // Offline: trust last synced configuration (default allow offline manual if unknown)
    const cached = await getCachedGpoPropinasEnabled(escolaId)
    return cached === true
}

/**
 * GPO checkout / online portal always needs the network.
 */
export function assertGpoCheckoutOnline(): void {
    const probe = getConnectivitySnapshot()
    if (!probe.browserOnline || !probe.serverReachable) {
        throw new Error(
            'O pagamento online (GPO) requer ligação à Internet. Tente novamente quando estiver online.',
        )
    }
}

/**
 * Guard for desk/manual financial mutations.
 * If GPO is configured for the school, require online connectivity.
 */
export async function assertManualFinanceAllowed(escolaId: string): Promise<'online' | 'offline-ok'> {
    const onlineOnly = await isFinanceOnlineOnly(escolaId)
    const probe = getConnectivitySnapshot()
    const reachable = probe.browserOnline && probe.serverReachable

    if (onlineOnly && !reachable) {
        throw new Error(
            'Esta escola tem pagamentos online (GPO) activos. Os movimentos financeiros só podem ser feitos com Internet.',
        )
    }

    return reachable ? 'online' : 'offline-ok'
}

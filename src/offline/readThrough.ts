/**
 * Read-through helpers: online fetch + mirror, or local IndexedDB fallback.
 */

import { getConnectivitySnapshot } from './connectivity'
import { listEntities, putEntities } from './entityStore'

export type ReadSource = 'online' | 'local'

export async function readThroughList<T extends { id: string }>(options: {
    escolaId: string
    table: string
    fetchOnline: () => Promise<T[]>
    /** When true, replace is handled by caller/pull; here we upsert fetched rows */
    mirror?: boolean
}): Promise<{ data: T[]; source: ReadSource }> {
    const { escolaId, table, fetchOnline, mirror = true } = options
    const probe = getConnectivitySnapshot()
    const canOnline = probe.browserOnline && probe.serverReachable

    if (canOnline) {
        try {
            const data = await fetchOnline()
            if (mirror && escolaId) {
                await putEntities(
                    escolaId,
                    table,
                    data.map((row) => ({
                        id: row.id,
                        data: row as unknown as Record<string, unknown>,
                        updatedAt:
                            typeof (row as { updated_at?: string }).updated_at === 'string'
                                ? (row as { updated_at?: string }).updated_at
                                : undefined,
                    })),
                )
            }
            return { data, source: 'online' }
        } catch (err) {
            console.warn(`[offline] online read failed for ${table}, falling back to local`, err)
        }
    }

    const local = await listEntities<T>(escolaId, table)
    return { data: local, source: 'local' }
}

/**
 * Paginated Supabase REST reads.
 * PostgREST defaults to max ~1000 rows; without .range() large schools lose notas.
 */

const DEFAULT_PAGE = 1000

type RangeResult = PromiseLike<{ data: unknown[] | null; error: { message?: string } | null }>

type RangeQuery = {
    range: (from: number, to: number) => RangeResult
}

/**
 * Drain a filter builder with .range() until a short page is returned.
 * Caller must NOT already apply .range(); prefer .order('id') for stable pages.
 */
export async function fetchAllPaged<T extends Record<string, unknown>>(
    buildQuery: () => RangeQuery,
    options?: { pageSize?: number; maxRows?: number },
): Promise<{ data: T[]; error: Error | null }> {
    const pageSize = options?.pageSize ?? DEFAULT_PAGE
    const maxRows = options?.maxRows ?? 200_000
    const all: T[] = []

    for (let from = 0; from < maxRows; from += pageSize) {
        const to = from + pageSize - 1
        const { data, error } = await buildQuery().range(from, to)
        if (error) {
            return { data: all, error: new Error(error.message || 'Falha ao paginar dados') }
        }
        const rows = (data || []) as T[]
        all.push(...rows)
        if (rows.length < pageSize) break
    }

    return { data: all, error: null }
}

/**
 * Chunk an `.in(column, ids)` query so URL length stays safe, with pagination per chunk.
 */
export async function fetchAllInChunks<T extends Record<string, unknown>>(
    ids: string[],
    buildForIds: (chunk: string[]) => RangeQuery,
    options?: { chunkSize?: number; pageSize?: number },
): Promise<{ data: T[]; error: Error | null }> {
    const chunkSize = options?.chunkSize ?? 40
    const all: T[] = []
    for (let i = 0; i < ids.length; i += chunkSize) {
        const chunk = ids.slice(i, i + chunkSize)
        if (!chunk.length) continue
        const { data, error } = await fetchAllPaged<T>(() => buildForIds(chunk), {
            pageSize: options?.pageSize,
        })
        if (error) return { data: all, error }
        all.push(...data)
    }
    return { data: all, error: null }
}

type SimpleResult<T> = PromiseLike<{ data: T[] | null; error: { message?: string } | null }>

/**
 * Chunk an `.in(column, ids)` query without pagination (for small result sets / aggregates).
 * Keeps PostgREST URL length under the ~8–16KB limit that otherwise returns HTTP 400.
 */
export async function fetchInChunks<T>(
    ids: string[],
    buildForIds: (chunk: string[]) => SimpleResult<T>,
    options?: { chunkSize?: number },
): Promise<{ data: T[]; error: Error | null }> {
    const chunkSize = options?.chunkSize ?? 40
    const all: T[] = []
    for (let i = 0; i < ids.length; i += chunkSize) {
        const chunk = ids.slice(i, i + chunkSize)
        if (!chunk.length) continue
        const { data, error } = await buildForIds(chunk)
        if (error) {
            return { data: all, error: new Error(error.message || 'Falha ao carregar dados') }
        }
        all.push(...(data || []))
    }
    return { data: all, error: null }
}

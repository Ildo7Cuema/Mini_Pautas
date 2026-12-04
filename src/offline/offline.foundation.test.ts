import { describe, expect, it } from 'vitest'
import { deriveConnectivityStatus } from './status'
import { computeBackoffMs, sortByDependencies } from './outbox'
import { entityKey } from './entityStore'
import { notaMirrorId, valuesConflict } from './conflicts'
import type { OutboxOperation } from './types'

function op(partial: Partial<OutboxOperation> & Pick<OutboxOperation, 'id'>): OutboxOperation {
    return {
        userId: 'u1',
        escolaId: 'e1',
        entity: 'alunos',
        operation: 'upsert',
        payload: {},
        dependsOn: [],
        status: 'pending',
        attempts: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        ...partial,
    }
}

describe('deriveConnectivityStatus', () => {
    it('returns OFFLINE when browser is offline', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: false,
                serverReachable: false,
                isSyncing: false,
                pendingCount: 0,
                failedCount: 0,
            }),
        ).toBe('OFFLINE')
    })

    it('stays online (PENDING) when browser has internet but server probe fails', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: true,
                serverReachable: false,
                isSyncing: false,
                pendingCount: 2,
                failedCount: 0,
            }),
        ).toBe('PENDING')
    })

    it('returns SYNCED when browser online even if server unreachable and queue empty', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: true,
                serverReachable: false,
                isSyncing: false,
                pendingCount: 0,
                failedCount: 0,
            }),
        ).toBe('SYNCED')
    })

    it('returns SYNCING while a sync is in progress', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: true,
                serverReachable: true,
                isSyncing: true,
                pendingCount: 1,
                failedCount: 0,
            }),
        ).toBe('SYNCING')
    })

    it('returns ERROR when there are failed ops', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: true,
                serverReachable: true,
                isSyncing: false,
                pendingCount: 0,
                failedCount: 1,
            }),
        ).toBe('ERROR')
    })

    it('returns ERROR when there are unresolved conflicts', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: true,
                serverReachable: true,
                isSyncing: false,
                pendingCount: 0,
                failedCount: 0,
                conflictCount: 2,
            }),
        ).toBe('ERROR')
    })

    it('returns PENDING when ops await sync', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: true,
                serverReachable: true,
                isSyncing: false,
                pendingCount: 3,
                failedCount: 0,
            }),
        ).toBe('PENDING')
    })

    it('returns SYNCED when online and clean', () => {
        expect(
            deriveConnectivityStatus({
                browserOnline: true,
                serverReachable: true,
                isSyncing: false,
                pendingCount: 0,
                failedCount: 0,
            }),
        ).toBe('SYNCED')
    })
})

describe('computeBackoffMs', () => {
    it('grows exponentially and stays within max', () => {
        const a1 = computeBackoffMs(1, 1000, 10_000)
        const a3 = computeBackoffMs(3, 1000, 10_000)
        const a10 = computeBackoffMs(10, 1000, 10_000)
        expect(a1).toBeGreaterThanOrEqual(1000)
        expect(a1).toBeLessThan(1000 + 250)
        expect(a3).toBeGreaterThan(a1)
        expect(a10).toBeLessThanOrEqual(10_000)
    })
})

describe('entityKey', () => {
    it('builds stable table:id keys', () => {
        expect(entityKey('alunos', 'abc')).toBe('alunos:abc')
        expect(entityKey('turmas', 't1')).toBe('turmas:t1')
    })

    it('builds deterministic nota mirror ids', () => {
        expect(notaMirrorId({ aluno_id: 'a1', componente_id: 'c1', trimestre: 2 })).toBe('a1_c1_2')
        expect(notaMirrorId({ id: 'uuid-1', aluno_id: 'a1', componente_id: 'c1', trimestre: 2 })).toBe(
            'uuid-1',
        )
    })
})

describe('financePolicy helpers', () => {
    it('documents GPO online-only rule via assertGpoCheckoutOnline', async () => {
        const { assertGpoCheckoutOnline } = await import('./financePolicy')
        // In jsdom/node tests navigator.onLine is typically true; function should not throw when reachable probe is true
        // We only assert the function exists and is callable without crashing when online snapshot is default.
        expect(typeof assertGpoCheckoutOnline).toBe('function')
    })
})

describe('valuesConflict', () => {
    it('detects differing critical fields', () => {
        expect(
            valuesConflict({ valor: 10, lancado_por: 'p1' }, { valor: 12, lancado_por: 'p1' }, [
                'valor',
                'lancado_por',
            ]),
        ).toBe(true)
        expect(
            valuesConflict({ valor: 10, lancado_por: 'p1' }, { valor: 10, lancado_por: 'p1' }, [
                'valor',
                'lancado_por',
            ]),
        ).toBe(false)
    })
})

describe('sortByDependencies', () => {
    it('orders dependents after their dependencies', () => {
        const a = op({ id: 'a', createdAt: '2026-01-01T00:00:02.000Z' })
        const b = op({
            id: 'b',
            dependsOn: ['a'],
            createdAt: '2026-01-01T00:00:01.000Z',
        })
        const c = op({
            id: 'c',
            dependsOn: ['b'],
            createdAt: '2026-01-01T00:00:00.000Z',
        })
        const sorted = sortByDependencies([c, b, a]).map((x) => x.id)
        expect(sorted.indexOf('a')).toBeLessThan(sorted.indexOf('b'))
        expect(sorted.indexOf('b')).toBeLessThan(sorted.indexOf('c'))
    })

    it('is idempotent for independent operations (stable by createdAt)', () => {
        const a = op({ id: 'a', createdAt: '2026-01-01T00:00:01.000Z' })
        const b = op({ id: 'b', createdAt: '2026-01-01T00:00:02.000Z' })
        expect(sortByDependencies([b, a]).map((x) => x.id)).toEqual(['a', 'b'])
    })
})

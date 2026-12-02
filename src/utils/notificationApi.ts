// Notification API functions for Supabase integration

import { supabase } from '../lib/supabaseClient'
import { AppNotification, NotificationType } from './notificationUtils'

/**
 * Create a new notification
 */
export async function createNotification(
    destinatarioId: string,
    tipo: NotificationType,
    titulo: string,
    mensagem?: string,
    dadosAdicionais?: Record<string, any>
): Promise<{ data: AppNotification | null; error: Error | null }> {
    try {
        const { link: linkFromDados, ...restDados } = dadosAdicionais || {}
        const { data, error } = await supabase
            .from('notificacoes')
            .insert({
                destinatario_id: destinatarioId,
                tipo,
                titulo,
                mensagem: mensagem || '',
                link: linkFromDados || '',
                lida: false,
                dados_adicionais:
                    restDados && Object.keys(restDados).length > 0
                        ? restDados
                        : {},
            })
            .select()
            .single()

        if (error) throw error

        return { data, error: null }
    } catch (err) {
        console.error('Error creating notification:', err)
        return { data: null, error: err as Error }
    }
}

/**
 * Fetch notifications for the current user
 */
export async function fetchNotifications(
    userId: string,
    limit: number = 50
): Promise<{ data: AppNotification[]; error: Error | null }> {
    try {
        const { data, error } = await supabase
            .from('notificacoes')
            .select('*')
            .eq('destinatario_id', userId)
            .order('created_at', { ascending: false })
            .limit(limit)

        if (error) throw error

        return { data: data || [], error: null }
    } catch (err) {
        console.error('Error fetching notifications:', err)
        return { data: [], error: err as Error }
    }
}

/**
 * Fetch unread notification count
 */
export async function fetchUnreadCount(
    userId: string
): Promise<{ count: number; error: Error | null }> {
    try {
        const { count, error } = await supabase
            .from('notificacoes')
            .select('*', { count: 'exact', head: true })
            .eq('destinatario_id', userId)
            .eq('lida', false)

        if (error) throw error

        return { count: count || 0, error: null }
    } catch (err) {
        console.error('Error fetching unread count:', err)
        return { count: 0, error: err as Error }
    }
}

/**
 * Mark a notification as read
 */
export async function markAsRead(
    notificationId: string
): Promise<{ success: boolean; error: Error | null }> {
    try {
        const { error } = await supabase
            .from('notificacoes')
            .update({ lida: true })
            .eq('id', notificationId)

        if (error) throw error

        return { success: true, error: null }
    } catch (err) {
        console.error('Error marking notification as read:', err)
        return { success: false, error: err as Error }
    }
}

/**
 * Mark all notifications as read for a user
 */
export async function markAllAsRead(
    userId: string
): Promise<{ success: boolean; error: Error | null }> {
    try {
        const { error } = await supabase
            .from('notificacoes')
            .update({ lida: true })
            .eq('destinatario_id', userId)
            .eq('lida', false)

        if (error) throw error

        return { success: true, error: null }
    } catch (err) {
        console.error('Error marking all notifications as read:', err)
        return { success: false, error: err as Error }
    }
}

/**
 * Delete a notification
 */
export async function deleteNotification(
    notificationId: string
): Promise<{ success: boolean; error: Error | null }> {
    try {
        const { error } = await supabase
            .from('notificacoes')
            .delete()
            .eq('id', notificationId)

        if (error) throw error

        return { success: true, error: null }
    } catch (err) {
        console.error('Error deleting notification:', err)
        return { success: false, error: err as Error }
    }
}

/**
 * Delete all notifications for a user
 */
export async function deleteAllNotifications(
    userId: string
): Promise<{ success: boolean; error: Error | null }> {
    try {
        const { error } = await supabase
            .from('notificacoes')
            .delete()
            .eq('destinatario_id', userId)

        if (error) throw error

        return { success: true, error: null }
    } catch (err) {
        console.error('Error deleting all notifications:', err)
        return { success: false, error: err as Error }
    }
}

/**
 * Subscribe to real-time notifications (optional feature)
 */
export function subscribeToNotifications(
    userId: string,
    callback: (notification: AppNotification) => void
) {
    // Avoid noisy WebSocket failures while offline; notifications require network.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return () => undefined
    }

    const channel = supabase
        .channel('notifications')
        .on(
            'postgres_changes',
            {
                event: 'INSERT',
                schema: 'public',
                table: 'notificacoes',
                filter: `destinatario_id=eq.${userId}`
            },
            (payload) => {
                callback(payload.new as AppNotification)
            }
        )
        .subscribe()

    return () => {
        supabase.removeChannel(channel)
    }
}

/**
 * Get SuperAdmin user_id (first active SUPERADMIN)
 */
export async function getSuperAdminUserId(): Promise<{ userId: string | null; error: Error | null }> {
    try {
        const { data, error } = await supabase
            .from('user_profiles')
            .select('user_id')
            .eq('tipo_perfil', 'SUPERADMIN')
            .eq('ativo', true)
            .limit(1)
            .maybeSingle()

        if (error) throw error

        return { userId: data?.user_id || null, error: null }
    } catch (err) {
        console.error('Error fetching SuperAdmin user_id:', err)
        return { userId: null, error: err as Error }
    }
}

/**
 * Send a suggestion to all SuperAdmin inboxes (+ Web Push via DB trigger).
 * Callable without authentication (public login page) through SECURITY DEFINER RPC.
 */
export async function sendSuggestionToSuperAdmin(
    nomeRemetente: string,
    emailRemetente: string,
    mensagem: string,
    telemovelRemetente?: string
): Promise<{ success: boolean; error: string | null }> {
    try {
        const { data, error: rpcError } = await supabase.rpc('enviar_sugestao_superadmin', {
            p_nome: nomeRemetente.trim(),
            p_email: emailRemetente.trim(),
            p_mensagem: mensagem.trim(),
            p_telemovel: telemovelRemetente?.trim() || null,
        })

        if (rpcError) throw rpcError

        if (data && typeof data === 'object' && 'success' in data && data.success === false) {
            return { success: false, error: 'Não foi possível registar a sugestão.' }
        }

        return { success: true, error: null }
    } catch (err) {
        console.error('Error sending suggestion:', err)
        const msg = err instanceof Error ? err.message : ''
        if (/nome é obrigatório/i.test(msg)) {
            return { success: false, error: 'Indique o seu nome.' }
        }
        if (/email inválido/i.test(msg)) {
            return { success: false, error: 'Indique um email válido.' }
        }
        if (/demasiado curta/i.test(msg)) {
            return { success: false, error: 'Descreva a sugestão com mais detalhe.' }
        }
        if (/nenhum administrador/i.test(msg)) {
            return { success: false, error: 'Nenhum administrador do sistema encontrado.' }
        }
        return { success: false, error: 'Ocorreu um erro ao enviar a sugestão. Tente novamente mais tarde.' }
    }
}

/** Mensagem pré-preenchida para enviar a sugestão ao WhatsApp da área técnica/administrativa */
export function buildSuggestionWhatsAppMessage(
    nomeRemetente: string,
    emailRemetente: string,
    telemovelRemetente: string,
    mensagem: string
): string {
    const data = new Date().toLocaleString('pt-PT', { timeZone: 'Africa/Luanda' })
    return [
        '💡 *Nova sugestão — EduGest*',
        `Nome: ${nomeRemetente.trim() || '—'}`,
        `Email: ${emailRemetente.trim() || '—'}`,
        `Telemóvel: ${telemovelRemetente.trim() || '—'}`,
        `Data: ${data}`,
        '',
        '*Sugestão:*',
        mensagem.trim(),
    ].join('\n')
}

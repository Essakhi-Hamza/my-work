import { getSupabaseClient } from './supabaseClient'

export type NotificationEvent = {
  id: string
  agency_id: string
  client_id: string | null
  booking_id: string | null
  event_type: 'return_due_6h' | 'payment_due' | 'document_expiry'
  channel: 'email' | 'whatsapp'
  status: 'pending' | 'sent' | 'failed' | 'cancelled'
  scheduled_at: string
  sent_at: string | null
  read_at: string | null
  provider_message_id: string | null
  failure_reason: string | null
  created_at: string
  clients?: { full_name: string; phone: string } | null
  fleet_bookings?: {
    vehicles?: { brand: string; model: string; registration_number: string } | null
  } | null
}

export async function listNotificationEvents(agencyId: string) {
  const client = await getSupabaseClient()
  const { data, error } = await client
    .from('notification_events')
    .select('*, clients(full_name, phone), fleet_bookings(vehicles(brand, model, registration_number))')
    .eq('agency_id', agencyId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as NotificationEvent[]
}

export async function markNotificationRead(eventId: string, agencyId: string) {
  const client = await getSupabaseClient()
  const { error } = await client
    .from('notification_events')
    .update({ read_at: new Date().toISOString() })
    .eq('id', eventId)
    .eq('agency_id', agencyId)
  if (error) throw error
}

export async function markAllNotificationEventsRead(agencyId: string) {
  const client = await getSupabaseClient()
  const { error } = await client
    .from('notification_events')
    .update({ read_at: new Date().toISOString() })
    .eq('agency_id', agencyId)
    .is('read_at', null)
  if (error) throw error
}
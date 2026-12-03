import { getSupabaseClient } from './supabaseClient'

export type ClientRow = {
  id: string
  full_name: string
  email: string | null
  phone: string
  city: string | null
  created_at: string
}

export type NewClientInput = {
  full_name: string
  email: string | null
  phone: string
  city: string | null
}

const clientColumns = 'id, full_name, email, phone, city, created_at'

export async function listClients(agencyId: string) {
  const client = await getSupabaseClient()
  const { data, error } = await client
    .from('clients')
    .select(clientColumns)
    .eq('agency_id', agencyId)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as ClientRow[]
}

export async function createClient(agencyId: string, input: NewClientInput) {
  const client = await getSupabaseClient()
  const { data, error } = await client
    .from('clients')
    .insert({ agency_id: agencyId, ...input })
    .select(clientColumns)
    .single()
  if (error) throw error
  return data as ClientRow
}

export async function archiveClient(clientId: string) {
  const client = await getSupabaseClient()
  const { error } = await client
    .from('clients')
    .update({ archived_at: new Date().toISOString() })
    .eq('id', clientId)
  if (error) throw error
}

export async function updateClient(clientId: string, input: { full_name: string; email: string | null; phone: string; city: string | null }) {
  const client = await getSupabaseClient()
  const { data, error } = await client
    .from('clients')
    .update(input)
    .eq('id', clientId)
    .select(clientColumns)
    .single()
  if (error) throw error
  return data as ClientRow
}

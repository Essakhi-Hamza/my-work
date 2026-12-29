import { getSupabaseClient } from './supabaseClient'

export type BookingPaymentKind = 'rental_payment' | 'deposit_received' | 'rental_refund' | 'deposit_refund'
export type BookingPaymentMethod = 'cash' | 'bank_transfer' | 'card'

export type BookingPaymentRow = {
  id: string
  amount: number | string
  kind: BookingPaymentKind
  method: BookingPaymentMethod
  created_at: string
}

export type RentalBookingRow = {
  id: string
  vehicle_id: string
  client_id: string | null
  status: 'active' | 'completed'
  starts_at: string
  ends_at: string
  total_amount: number | string
  deposit_amount: number | string
  additional_charges: number | string
  extension_charges: number | string
  destination: string | null
  destination_review_required: boolean
  pickup_fuel_percent: number | null
  returned_at: string | null
  return_mileage_km: number | null
  return_fuel_percent: number | null
  return_damages: string | null
  return_photos: string[] | null
  client: { full_name: string; phone: string } | null
  vehicle: { brand: string; model: string; registration_number: string; daily_price: number | string; mileage_km: number } | null
  payments: BookingPaymentRow[] | null
}

const rentalColumns = [
  'id, vehicle_id, client_id, status, starts_at, ends_at',
  'total_amount, deposit_amount, additional_charges, extension_charges',
  'destination, destination_review_required',
  'pickup_fuel_percent, returned_at, return_mileage_km, return_fuel_percent, return_damages, return_photos',
  'client:clients(full_name, phone)',
  'vehicle:vehicles(brand, model, registration_number, daily_price, mileage_km)',
  'payments:payment_transactions(id, amount, kind, method, created_at)',
].join(', ')

export async function listRentalBookings(agencyId: string, historyLimit = 200) {
  const client = await getSupabaseClient()
  const [active, completed] = await Promise.all([
    client
      .from('fleet_bookings')
      .select(rentalColumns)
      .eq('agency_id', agencyId)
      .eq('status', 'active')
      .order('ends_at', { ascending: true }),
    client
      .from('fleet_bookings')
      .select(rentalColumns)
      .eq('agency_id', agencyId)
      .eq('status', 'completed')
      .order('returned_at', { ascending: false, nullsFirst: false })
      .limit(historyLimit),
  ])
  if (active.error) throw active.error
  if (completed.error) throw completed.error
  return {
    active: (active.data ?? []) as unknown as RentalBookingRow[],
    completed: (completed.data ?? []) as unknown as RentalBookingRow[],
  }
}

export type RentalBookingPatch = Partial<{
  starts_at: string
  ends_at: string
  total_amount: number
  deposit_amount: number
  additional_charges: number
  extension_charges: number
  destination: string | null
  destination_review_required: boolean
}>

export async function updateRentalBooking(agencyId: string, bookingId: string, patch: RentalBookingPatch) {
  if (!Object.keys(patch).length) return
  const client = await getSupabaseClient()
  const { error } = await client
    .from('fleet_bookings')
    .update(patch)
    .eq('id', bookingId)
    .eq('agency_id', agencyId)
  if (error) throw error
}

export type ReturnInspection = {
  returned_at: string
  return_mileage_km: number
  return_fuel_percent: number
  return_damages: string | null
  return_photos: string[]
  additional_charges: number
}

export async function completeRentalBooking(agencyId: string, bookingId: string, vehicleId: string, inspection: ReturnInspection) {
  const client = await getSupabaseClient()
  const { error } = await client
    .from('fleet_bookings')
    .update({ status: 'completed', ...inspection })
    .eq('id', bookingId)
    .eq('agency_id', agencyId)
  if (error) throw error

  const { error: vehicleError } = await client
    .from('vehicles')
    .update({ mileage_km: inspection.return_mileage_km, status: 'available' })
    .eq('id', vehicleId)
    .eq('agency_id', agencyId)
    .eq('status', 'rented')
  if (vehicleError) throw vehicleError
}

export async function createBookingPayment(
  agencyId: string,
  bookingId: string,
  payment: { amount: number; kind: BookingPaymentKind; method: BookingPaymentMethod; note?: string | null },
) {
  const client = await getSupabaseClient()
  const { data, error } = await client
    .from('payment_transactions')
    .insert({ agency_id: agencyId, booking_id: bookingId, ...payment })
    .select('id, amount, kind, method, created_at')
    .single()
  if (error) throw error
  return data as BookingPaymentRow
}
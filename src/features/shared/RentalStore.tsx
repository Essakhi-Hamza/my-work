import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { useBackendAuth } from '../../backend/authContext'
import {
  completeRentalBooking,
  createBookingPayment,
  listRentalBookings,
  updateRentalBooking,
  type BookingPaymentKind,
  type BookingPaymentMethod,
  type BookingPaymentRow,
  type RentalBookingPatch,
  type RentalBookingRow,
} from '../../backend/rentalsService'
import { createDemoRentals } from '../rentals/demoRentals'
import type { PaymentKind, PaymentMethod, PaymentTransaction, Rental } from '../rentals/rentalTypes'
import { RentalStoreContext } from './RentalStoreContext'

/** Fire this after creating or changing a booking elsewhere (e.g. ReservationsPage) to refresh rentals. */
export const RENTALS_CHANGED_EVENT = 'luxrent-rentals-changed'

const kindToDb: Record<PaymentKind, BookingPaymentKind> = {
  rental: 'rental_payment',
  deposit: 'deposit_received',
  rentalRefund: 'rental_refund',
  depositRefund: 'deposit_refund',
}
const kindFromDb: Record<BookingPaymentKind, PaymentKind> = {
  rental_payment: 'rental',
  deposit_received: 'deposit',
  rental_refund: 'rentalRefund',
  deposit_refund: 'depositRefund',
}
const methodToDb: Record<PaymentMethod, BookingPaymentMethod> = { cash: 'cash', transfer: 'bank_transfer', card: 'card' }
const methodFromDb: Record<BookingPaymentMethod, PaymentMethod> = { cash: 'cash', bank_transfer: 'transfer', card: 'card' }

/**
 * The pages work with numeric ids; the database uses uuids.
 * Each uuid gets a stable number for the lifetime of the app.
 */
function useNumericIds() {
  const toNumber = useRef(new Map<string, number>())
  const toUuid = useRef(new Map<number, string>())
  const next = useRef(1)
  const numberFor = useCallback((uuid: string) => {
    let value = toNumber.current.get(uuid)
    if (value === undefined) {
      value = next.current++
      toNumber.current.set(uuid, value)
      toUuid.current.set(value, uuid)
    }
    return value
  }, [])
  const uuidFor = useCallback((value: number) => toUuid.current.get(value), [])
  return { numberFor, uuidFor }
}

export function RentalStoreProvider({ children }: PropsWithChildren) {
  const auth = useBackendAuth()
  const isPreview = auth.status === 'preview'
  const agencyId = auth.agencyId
  const isLive = !isPreview && Boolean(agencyId)

  const [rentals, setRentals] = useState<Rental[]>(() => (isPreview ? loadPreviewRentals() : []))
  const [history, setHistory] = useState<Rental[]>(() => (isPreview ? loadPreviewHistory() : []))
  const [loading, setLoading] = useState(isLive)
  const [error, setError] = useState('')
  const rentalsRef = useRef(rentals)
  const historyRef = useRef(history)
  const nextPreviewTransactionId = useRef(1000)
  const tempTransactionId = useRef(-1)
  const ids = useNumericIds()

  // Keep refs in sync with state after render (not during render).
  useEffect(() => {
    rentalsRef.current = rentals
  }, [rentals])
  useEffect(() => {
    historyRef.current = history
  }, [history])

  // Preview mode keeps the old local behaviour.
  useEffect(() => {
    if (isPreview) localStorage.setItem('luxrent-preview-rentals', JSON.stringify(rentals))
  }, [isPreview, rentals])
  useEffect(() => {
    if (isPreview) localStorage.setItem('luxrent-preview-rental-history', JSON.stringify(history))
  }, [isPreview, history])

  const toPayment = useCallback((row: BookingPaymentRow): PaymentTransaction => ({
    id: ids.numberFor(row.id),
    amount: Number(row.amount),
    method: methodFromDb[row.method],
    kind: kindFromDb[row.kind],
    date: row.created_at,
  }), [ids])

  const toRental = useCallback((row: RentalBookingRow): Rental => {
    const payments = (row.payments ?? [])
      .slice()
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(toPayment)
    const pickupMileage = row.vehicle?.mileage_km ?? 0
    const completed = row.status === 'completed'
    return {
      id: ids.numberFor(row.id),
      client: row.client?.full_name ?? '—',
      phone: row.client?.phone ?? '',
      vehicle: row.vehicle ? `${row.vehicle.brand} ${row.vehicle.model}` : '—',
      vehicleId: ids.numberFor(row.vehicle_id),
      plate: row.vehicle?.registration_number ?? '',
      startAt: row.starts_at,
      returnAt: row.ends_at,
      dailyPrice: Number(row.vehicle?.daily_price ?? 0),
      rentalTotal: Number(row.total_amount),
      deposit: Number(row.deposit_amount),
      payments,
      destination: row.destination ?? '',
      destinationStatus: row.destination_review_required ? 'outside' : 'inside',
      mileage: completed ? row.return_mileage_km ?? pickupMileage : pickupMileage,
      fuel: completed ? row.return_fuel_percent ?? 0 : row.pickup_fuel_percent ?? 100,
      additionalCharges: Number(row.additional_charges),
      extensionCharges: Number(row.extension_charges),
      // Live status (normal / dueSoon / urgent / overdue) is computed by the pages from returnAt.
      status: completed ? 'completed' : 'normal',
      damages: row.return_damages ?? undefined,
      returnPhotos: row.return_photos ?? [],
      returnedAt: row.returned_at ?? undefined,
    }
  }, [ids, toPayment])

  const refresh = useCallback(async () => {
    if (!isLive || !agencyId) return
    setError('')
    try {
      const { active, completed } = await listRentalBookings(agencyId)
      setRentals(active.map(toRental))
      setHistory(completed.map(toRental))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setLoading(false)
    }
  }, [agencyId, isLive, toRental])

  useEffect(() => {
    if (!isLive) return
    void refresh()
    const onChange = () => void refresh()
    window.addEventListener(RENTALS_CHANGED_EVENT, onChange)
    window.addEventListener('focus', onChange)
    const timer = window.setInterval(onChange, 60_000)
    return () => {
      window.removeEventListener(RENTALS_CHANGED_EVENT, onChange)
      window.removeEventListener('focus', onChange)
      window.clearInterval(timer)
    }
  }, [isLive, refresh])

  const replaceLocal = (id: number, next: Rental) => {
    setRentals((current) => current.map((rental) => (rental.id === id ? next : rental)))
    setHistory((current) => current.map((rental) => (rental.id === id ? next : rental)))
  }

  const updateRental = (id: number, update: (rental: Rental) => Rental) => {
    const previous = [...rentalsRef.current, ...historyRef.current].find((rental) => rental.id === id)
    if (!previous) return
    const next = update(previous)
    replaceLocal(id, next)
    if (!isLive || !agencyId) return
    const bookingId = ids.uuidFor(id)
    if (!bookingId) return
    updateRentalBooking(agencyId, bookingId, bookingPatch(previous, next)).catch((cause: unknown) => {
      replaceLocal(id, previous)
      setError(errorMessage(cause))
    })
  }

  const addRental = (rental: Rental) => {
    if (isLive) {
      // Bookings are created in the database (ReservationsPage); just reload.
      void refresh()
      return
    }
    setRentals((current) => [rental, ...current.filter((item) => item.id !== rental.id)])
  }

  const completeRental = (id: number, completed: Rental) => {
    const previous = rentalsRef.current.find((rental) => rental.id === id)
    setRentals((current) => current.filter((rental) => rental.id !== id))
    setHistory((current) => [completed, ...current.filter((rental) => rental.id !== id)])
    if (!isLive || !agencyId || !previous) return
    const bookingId = ids.uuidFor(id)
    const vehicleId = ids.uuidFor(completed.vehicleId)
    if (!bookingId || !vehicleId) return
    completeRentalBooking(agencyId, bookingId, vehicleId, {
      returned_at: completed.returnedAt ?? new Date().toISOString(),
      return_mileage_km: completed.mileage,
      return_fuel_percent: completed.fuel,
      return_damages: completed.damages || null,
      return_photos: completed.returnPhotos ?? [],
      additional_charges: completed.additionalCharges,
    }).catch((cause: unknown) => {
      setHistory((current) => current.filter((rental) => rental.id !== id))
      setRentals((current) => [previous, ...current])
      setError(errorMessage(cause))
    })
  }

  const addTransaction = (id: number, transaction: Omit<PaymentTransaction, 'id'>) => {
    if (!isLive || !agencyId) {
      const withId = { ...transaction, id: nextPreviewTransactionId.current++ }
      updateLocalPayments(id, (payments) => [...payments, withId])
      return
    }
    const bookingId = ids.uuidFor(id)
    if (!bookingId) return
    const tempId = tempTransactionId.current--
    updateLocalPayments(id, (payments) => [...payments, { ...transaction, id: tempId }])
    createBookingPayment(agencyId, bookingId, {
      amount: transaction.amount,
      kind: kindToDb[transaction.kind],
      method: methodToDb[transaction.method],
    })
      .then((row) => updateLocalPayments(id, (payments) => payments.map((payment) => (payment.id === tempId ? toPayment(row) : payment))))
      .catch((cause: unknown) => {
        updateLocalPayments(id, (payments) => payments.filter((payment) => payment.id !== tempId))
        setError(errorMessage(cause))
      })
  }

  const updateLocalPayments = (id: number, change: (payments: PaymentTransaction[]) => PaymentTransaction[]) => {
    const apply = (rental: Rental) => (rental.id === id ? { ...rental, payments: change(rental.payments) } : rental)
    setRentals((current) => current.map(apply))
    setHistory((current) => current.map(apply))
  }

  return (
    <RentalStoreContext.Provider value={{ rentals, history, addRental, updateRental, completeRental, addTransaction, loading, error, refresh }}>
      {error && (
        <div className="clients-demo-notice" role="alert">
          <div><strong>Rentals sync failed</strong><span>{error}</span></div>
          <button type="button" className="client-cancel-button" onClick={() => void refresh()}>Retry</button>
        </div>
      )}
      {children}
    </RentalStoreContext.Provider>
  )
}

function bookingPatch(previous: Rental, next: Rental): RentalBookingPatch {
  const patch: RentalBookingPatch = {}
  if (next.startAt !== previous.startAt) patch.starts_at = new Date(next.startAt).toISOString()
  if (next.returnAt !== previous.returnAt) patch.ends_at = new Date(next.returnAt).toISOString()
  if (next.rentalTotal !== previous.rentalTotal) patch.total_amount = next.rentalTotal
  if (next.deposit !== previous.deposit) patch.deposit_amount = next.deposit
  if (next.additionalCharges !== previous.additionalCharges) patch.additional_charges = next.additionalCharges
  if (next.extensionCharges !== previous.extensionCharges) patch.extension_charges = next.extensionCharges
  if (next.destination !== previous.destination) patch.destination = next.destination || null
  if (next.destinationStatus !== previous.destinationStatus) patch.destination_review_required = next.destinationStatus === 'outside'
  return patch
}

function errorMessage(cause: unknown) {
  if (cause instanceof Error && cause.message) return cause.message
  if (cause && typeof cause === 'object' && 'message' in cause) return String((cause as { message: unknown }).message)
  return String(cause)
}

function loadPreviewRentals(): Rental[] {
  try {
    const stored = localStorage.getItem('luxrent-preview-rentals')
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed)) return parsed as Rental[]
    }
  } catch {
    // Keep labeled demo rentals if browser storage is unavailable or invalid.
  }
  return createDemoRentals()
}

function loadPreviewHistory(): Rental[] {
  try {
    const stored = localStorage.getItem('luxrent-preview-rental-history')
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed)) return parsed as Rental[]
    }
  } catch {
    // Keep history empty if browser storage is unavailable or invalid.
  }
  return []
}

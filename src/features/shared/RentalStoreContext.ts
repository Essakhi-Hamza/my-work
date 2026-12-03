import { createContext, useContext } from 'react'
import type { PaymentTransaction, Rental } from '../rentals/rentalTypes'

export type RentalStore = {
  rentals: Rental[]
  history: Rental[]
  addRental: (rental: Rental) => void
  updateRental: (id: number, update: (rental: Rental) => Rental) => void
  completeRental: (id: number, completed: Rental) => void
  addTransaction: (id: number, transaction: Omit<PaymentTransaction, 'id'>) => void
  /** New: true while the first load from Supabase runs. */
  loading?: boolean
  /** New: last Supabase error ('' when fine). */
  error?: string
  /** New: reload rentals from Supabase. */
  refresh?: () => Promise<void>
}

export const RentalStoreContext = createContext<RentalStore | null>(null)

export function useRentalStore() {
  const store = useContext(RentalStoreContext)
  if (!store) throw new Error('useRentalStore must be used within RentalStoreProvider')
  return store
}

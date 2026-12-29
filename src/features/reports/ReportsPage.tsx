import { useEffect, useState } from 'react'
import {
  ChartNoAxesCombined,
  Clock3,
  Download,
  FileSpreadsheet,
  ShieldAlert,
  TriangleAlert,
} from 'lucide-react'

import { useBackendAuth } from '../../backend/authContext'
import {
  getDepositHeld,
  getRentalOutstanding,
  getRentalPaid,
} from '../rentals/rentalFinance'
import { getSupabaseClient } from '../../backend/supabaseClient'

import type { Rental } from '../rentals/rentalTypes'
import { useRentalStore } from '../shared/RentalStoreContext'

type Props = {
  t: (key: string) => string
  language: string
}

type ReportData = {
  title: string
  period: string
  summaryTitle: string
  summary: { label: string; value: number }[]
  currency: string
  locale: string
  currencyColumns: number[]
  columns: string[]
  rows: (string | number)[][]
}

type ExportResult = {
  success: boolean
  canceled?: boolean
  filePath?: string
  error?: string
}

type DesktopBridge = {
  isElectron: boolean
  exportPDF: (report: ReportData) => Promise<ExportResult>
  exportExcel: (report: ReportData) => Promise<ExportResult>
}

export default function ReportsPage({ t, language }: Props) {
  const auth = useBackendAuth()
  const isPreview = auth.status === 'preview'
  const { rentals, history } = useRentalStore()
  const allRentals = [...rentals, ...history]

  const [period, setPeriod] = useState<7 | 30 | 90>(30)
  const [now, setNow] = useState(() => Date.now())
  const [exportMessage, setExportMessage] = useState('')
  const [exporting, setExporting] = useState(false)
  const [currencyCode, setCurrencyCode] = useState<string | null>(() => isPreview ? 'MAD' : null)
  const [currencyError, setCurrencyError] = useState('')

  const locale =
    language === 'ar'
      ? 'ar-MA'
      : language === 'fr'
        ? 'fr-FR'
        : 'en-GB'

  useEffect(() => {
    if (isPreview) {
      setCurrencyCode('MAD')
      setCurrencyError('')
      return
    }

    let active = true
    setCurrencyCode(null)
    setCurrencyError('')

    if (!auth.agencyId) {
      setCurrencyError(t('reportCurrencyNoAgency'))
      return () => {
        active = false
      }
    }

    void (async () => {
      try {
        const supabase = await getSupabaseClient()
        const { data, error } = await supabase
          .from('agencies')
          .select('currency')
          .eq('id', auth.agencyId)
          .single()

        if (error) throw error
        if (!data || typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) {
          throw new Error('The agency currency is invalid.')
        }

        if (active) setCurrencyCode(data.currency)
      } catch (cause) {
        if (active) {
          setCurrencyError(cause instanceof Error ? cause.message : String(cause))
        }
      }
    })()

    return () => {
      active = false
    }
  }, [auth.agencyId, isPreview, t])

  useEffect(() => {
    const timer = window.setInterval(
      () => setNow(Date.now()),
      60_000,
    )

    return () => window.clearInterval(timer)
  }, [])

  const cutoff = now - period * 86_400_000

  const reportRentals = allRentals.filter((rental) => {
    const start = new Date(rental.startAt).getTime()
    return start >= cutoff && start <= now
  })

  // Include payments made during the selected period,
  // even when the rental started before that period.
  const reportTransactions = allRentals
    .flatMap((rental) => rental.payments)
    .filter((transaction) => {
      const date = new Date(transaction.date).getTime()
      return date >= cutoff && date <= now
    })

  const revenue = reportTransactions.reduce(
    (total, transaction) => {
      if (transaction.kind === 'rental') {
        return total + transaction.amount
      }

      if (transaction.kind === 'rentalRefund') {
        return total - transaction.amount
      }

      return total
    },
    0,
  )

  // Current balances across all rentals.
  const deposits = allRentals.reduce(
    (total, rental) => total + getDepositHeld(rental),
    0,
  )

  const outstanding = allRentals.reduce(
    (total, rental) => total + getRentalOutstanding(rental),
    0,
  )

  const refunds = reportTransactions.reduce(
    (total, transaction) =>
      transaction.kind.endsWith('Refund')
        ? total + transaction.amount
        : total,
    0,
  )

  const dueWithinDay = rentals.filter((rental) => {
    const remaining =
      new Date(rental.returnAt).getTime() - now

    return remaining >= 0 && remaining <= 24 * 3_600_000
  }).length

  const overdue = rentals.filter(
    (rental) => new Date(rental.returnAt).getTime() < now,
  ).length

  const reportRows = [...reportRentals].sort(
    (first, second) =>
      second.startAt.localeCompare(first.startAt),
  )

  const formatMoney = (value: number) =>
    new Intl.NumberFormat(locale, {
      maximumFractionDigits: 2,
    }).format(value)

  const formatCurrency = (value: number) => currencyCode
    ? new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: currencyCode,
      }).format(value)
    : formatMoney(value)

  const formatDate = (value: string) => {
    const date = new Date(value)

    if (Number.isNaN(date.getTime())) return '—'

    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
    }).format(date)
  }

  const buildReport = (): ReportData => {
    if (!currencyCode) throw new Error('Agency currency is unavailable.')

    return {
      title: 'LuxRent - ' + t('reportsTitle'),
      period: `${t('reportPeriod')}: ${period} ${t('reportDays')}`,
      summaryTitle: t('reportSummary'),
      summary: [
        { label: t('reportRentalRevenue'), value: revenue },
        { label: t('depositsHeld'), value: deposits },
        { label: t('refundsIssued'), value: refunds },
        { label: t('totalOutstanding'), value: outstanding },
      ],
      currency: currencyCode,
      locale,
      currencyColumns: [4, 5, 6],
      columns: [
        t('reportRental'),
        t('vehicle'),
        t('registrationNumber'),
        t('reportStartDate'),
        `${t('rentalPrice')} (${currencyCode})`,
        `${t('receivedPayments')} (${currencyCode})`,
        `${t('outstandingBalance')} (${currencyCode})`,
      ],
      rows: reportRows.map((rental) => [
        rental.client,
        rental.vehicle,
        rental.plate,
        formatDate(rental.startAt),
        rental.rentalTotal +
          rental.additionalCharges +
          rental.extensionCharges,
        getRentalPaid(rental),
        getRentalOutstanding(rental),
      ]),
    }
  }

  const handleExport = async (format: 'pdf' | 'excel') => {
    setExportMessage('')

    const desktop = (
      window as Window & {
        luxrentDesktop?: DesktopBridge
      }
    ).luxrentDesktop

    if (!desktop?.isElectron) {
      setExportMessage(
        'Open LuxRent Desktop to export reports.',
      )
      return
    }

    setExporting(true)

    try {
      const report = buildReport()

      const result =
        format === 'pdf'
          ? await desktop.exportPDF(report)
          : await desktop.exportExcel(report)

      if (result.canceled) return

      if (result.success) {
        setExportMessage(
          `Report saved successfully: ${result.filePath ?? ''}`,
        )
      } else {
        setExportMessage(
          `Export failed: ${result.error ?? 'Unknown error'}`,
        )
      }
    } catch (error) {
      setExportMessage(`Export failed: ${String(error)}`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="reports-page">
      <div className="reports-heading">
        <div>
          <p className="section-kicker">LUXRENT</p>
          <h2>{t('reportsTitle')}</h2>
          <p>{t('reportsSubtitle')}</p>
        </div>

        <label className="report-period-filter">
          <span>{t('reportPeriod')}</span>

          <select
            value={period}
            onChange={(event) => {
              setPeriod(
                Number(event.target.value) as 7 | 30 | 90,
              )
              setExportMessage('')
            }}
          >
            <option value={7}>{t('reportLast7Days')}</option>
            <option value={30}>{t('reportLast30Days')}</option>
            <option value={90}>{t('reportLast90Days')}</option>
          </select>
        </label>
      </div>

      {isPreview && (
        <div className="clients-demo-notice">
          <ShieldAlert size={18} />
          <div><strong>{t('demoTag')}</strong><span>{t('reportsDemoNotice')}</span></div>
        </div>
      )}
      {!currencyCode && !currencyError && <p role="status">{t('reportCurrencyLoading')}</p>}
      {currencyError && <p className="client-form-error" role="alert">{t('reportCurrencyUnavailable')} {currencyError}</p>}

      <div className="report-summary-grid">
        <article className="report-summary-card">
          <span className="report-summary-icon report-revenue-icon">
            <ChartNoAxesCombined size={19} />
          </span>
          <div>
            <span>{t('reportRentalRevenue')}</span>
            <strong>{formatCurrency(revenue)}</strong>
          </div>
        </article>

        <article className="report-summary-card">
          <span className="report-summary-icon report-deposit-icon">
            <FileSpreadsheet size={19} />
          </span>
          <div>
            <span>{t('depositsHeld')}</span>
            <strong>{formatCurrency(deposits)}</strong>
          </div>
        </article>

        <article className="report-summary-card">
          <span className="report-summary-icon report-refund-icon">
            <Download size={19} />
          </span>
          <div>
            <span>{t('refundsIssued')}</span>
            <strong>{formatCurrency(refunds)}</strong>
          </div>
        </article>

        <article className="report-summary-card">
          <span className="report-summary-icon report-outstanding-icon">
            <TriangleAlert size={19} />
          </span>
          <div>
            <span>{t('totalOutstanding')}</span>
            <strong>{formatCurrency(outstanding)}</strong>
          </div>
        </article>
      </div>

      <section className="report-operations-grid">
        <article className="panel report-operation-card">
          <span className="report-operation-icon">
            <Clock3 size={19} />
          </span>
          <div>
            <span>{t('reportActiveRentals')}</span>
            <strong>{rentals.length}</strong>
            <small>{t('reportActiveRentalsHint')}</small>
          </div>
        </article>

        <article className="panel report-operation-card">
          <span className="report-operation-icon report-alert-icon">
            <TriangleAlert size={19} />
          </span>
          <div>
            <span>{t('reportReturnsDue')}</span>
            <strong>{dueWithinDay}</strong>
            <small>{t('reportReturnsDueHint')}</small>
          </div>
        </article>

        <article className="panel report-operation-card">
          <span className="report-operation-icon report-overdue-icon">
            <Clock3 size={19} />
          </span>
          <div>
            <span>{t('reportOverdue')}</span>
            <strong>{overdue}</strong>
            <small>{t('reportOverdueHint')}</small>
          </div>
        </article>

        <article className="panel report-operation-card">
          <span className="report-operation-icon report-completed-icon">
            <ChartNoAxesCombined size={19} />
          </span>
          <div>
            <span>{t('reportCompletedRentals')}</span>
            <strong>{history.length}</strong>
            <small>{t('reportCompletedHint')}</small>
          </div>
        </article>
      </section>

      <section className="panel reports-directory">
        <div className="panel-heading">
          <div>
            <h3>{t('reportRentalActivity')}</h3>
            <p>
              {reportRows.length} {t('reportRowsShown')}
            </p>
          </div>

          <div className="report-export-actions">
            <button
              type="button"
              disabled={exporting || reportRows.length === 0 || !currencyCode}
              onClick={() => void handleExport('pdf')}
            >
              <Download size={15} />
              PDF
            </button>

            <button
              type="button"
              disabled={exporting || reportRows.length === 0 || !currencyCode}
              onClick={() => void handleExport('excel')}
            >
              <FileSpreadsheet size={15} />
              Excel
            </button>
          </div>
        </div>

        {exportMessage && (
          <p role="status">{exportMessage}</p>
        )}

        {reportRows.length ? (
          <div className="report-table-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>{t('reportRental')}</th>
                  <th>{t('reportStartDate')}</th>
                  <th>{t('rentalPrice')}</th>
                  <th>{t('receivedPayments')}</th>
                  <th>{t('outstandingBalance')}</th>
                </tr>
              </thead>

              <tbody>
                {reportRows.map((rental) => (
                  <ReportRow
                    key={rental.id}
                    rental={rental}
                    formatCurrency={formatCurrency}
                    formatDate={formatDate}
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="document-empty-state">
            <ChartNoAxesCombined size={22} />
            <p>{t('noReportData')}</p>
          </div>
        )}
      </section>
    </div>
  )
}

function ReportRow({
  rental,
  formatCurrency,
  formatDate,
}: {
  rental: Rental
  formatCurrency: (value: number) => string
  formatDate: (value: string) => string
}) {
  const total =
    rental.rentalTotal +
    rental.additionalCharges +
    rental.extensionCharges

  return (
    <tr>
      <td>
        <strong>{rental.client}</strong>
        <span>
          {rental.vehicle} · {rental.plate}
        </span>
      </td>

      <td>{formatDate(rental.startAt)}</td>
      <td>{formatCurrency(total)}</td>
      <td>{formatCurrency(getRentalPaid(rental))}</td>
      <td>
        {formatCurrency(getRentalOutstanding(rental))}
      </td>
    </tr>
  )
}
import {
  app,
  BrowserWindow,
  dialog,
  shell,
  ipcMain,
} from 'electron'

import { writeFile } from 'node:fs/promises'
import ExcelJS from 'exceljs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electronUpdater from 'electron-updater'

const { autoUpdater } = electronUpdater

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const developmentOrigin = 'http://localhost:5173'
const allowedReportLocales = new Set(['en-GB', 'fr-FR', 'ar-MA'])
const maxReportRows = 10_000
const maxReportColumns = 32
const maxReportCells = 100_000
const maxReportStringBytes = 64 * 1024
const maxReportPayloadBytes = 5 * 1024 * 1024
let mainWindow = null

// Escape text before displaying it in the PDF.
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function hasExactKeys(value, expectedKeys) {
  const keys = Object.keys(value)
  return keys.length === expectedKeys.length &&
    expectedKeys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
}

function validateReport(report) {
  if (
    !report ||
    typeof report !== 'object' ||
    Array.isArray(report) ||
    !hasExactKeys(report, [
      'title',
      'period',
      'summaryTitle',
      'summary',
      'currency',
      'locale',
      'currencyColumns',
      'columns',
      'rows',
    ]) ||
    typeof report.title !== 'string' ||
    typeof report.period !== 'string' ||
    typeof report.summaryTitle !== 'string' ||
    typeof report.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(report.currency) ||
    !allowedReportLocales.has(report.locale) ||
    !Array.isArray(report.columns) ||
    !Array.isArray(report.rows) ||
    !Array.isArray(report.summary) ||
    report.summary.length !== 4 ||
    !Array.isArray(report.currencyColumns) ||
    report.columns.length === 0 ||
    report.columns.length > maxReportColumns ||
    report.rows.length > maxReportRows ||
    report.rows.length * report.columns.length > maxReportCells ||
    !report.columns.every((column) => typeof column === 'string') ||
    !report.currencyColumns.length ||
    report.currencyColumns.length > maxReportColumns ||
    !report.currencyColumns.every((column) =>
      Number.isInteger(column) && column >= 0 && column < report.columns.length
    ) ||
    new Set(report.currencyColumns).size !== report.currencyColumns.length ||
    !report.summary.every((item) =>
      item &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      hasExactKeys(item, ['label', 'value']) &&
      typeof item.label === 'string' &&
      typeof item.value === 'number' &&
      Number.isFinite(item.value)
    ) ||
    !report.rows.every((row) =>
      Array.isArray(row) &&
      row.length === report.columns.length &&
      row.every((cell) =>
        typeof cell === 'string' ||
        (typeof cell === 'number' && Number.isFinite(cell))
      ) &&
      report.currencyColumns.every((column) => typeof row[column] === 'number')
    )
  ) {
    throw new Error('Invalid report data')
  }

  const strings = [
    report.title,
    report.period,
    report.summaryTitle,
    ...report.columns,
    ...report.summary.map((item) => item.label),
    ...report.rows.flatMap((row) => row.filter((cell) => typeof cell === 'string')),
  ]
  const textBytes = strings.reduce((total, value) => {
    const bytes = Buffer.byteLength(value, 'utf8')
    if (bytes > maxReportStringBytes) throw new Error('Report text is too long')
    const nextTotal = total + bytes
    if (nextTotal > maxReportPayloadBytes) {
      throw new Error('Report data exceeds the export size limit')
    }
    return nextTotal
  }, 0)
  if (Buffer.byteLength(JSON.stringify(report), 'utf8') > maxReportPayloadBytes) {
    throw new Error('Report data exceeds the export size limit')
  }
}

function isTrustedApplicationFrame(frameUrl) {
  try {
    const url = new URL(frameUrl)
    if (!app.isPackaged) return url.origin === developmentOrigin
    return url.protocol === 'file:' &&
      path.resolve(fileURLToPath(url)) === path.resolve(__dirname, '../dist/index.html')
  } catch {
    return false
  }
}

function getTrustedReportParent(event) {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    event.sender !== mainWindow.webContents ||
    !event.senderFrame ||
    event.senderFrame !== mainWindow.webContents.mainFrame ||
    !isTrustedApplicationFrame(event.senderFrame.url)
  ) {
    throw new Error('Report export is not allowed from this frame')
  }
  return mainWindow
}

function formatCurrency(value, report) {
  return new Intl.NumberFormat(report.locale, {
    style: 'currency',
    currency: report.currency,
    maximumFractionDigits: new Intl.NumberFormat(report.locale, {
      style: 'currency',
      currency: report.currency,
    }).resolvedOptions().maximumFractionDigits,
  }).format(value)
}

function excelCurrencyFormat(report) {
  const digits = new Intl.NumberFormat(report.locale, {
    style: 'currency',
    currency: report.currency,
  }).resolvedOptions().maximumFractionDigits
  const decimals = digits ? `.${'0'.repeat(digits)}` : ''
  return `#,##0${decimals} "${report.currency}";[Red]-#,##0${decimals} "${report.currency}"`
}

// PDF EXPORT
ipcMain.handle('reports:export-pdf', async (event, report) => {
  let parent
  let pdfWindow

  try {
    parent = getTrustedReportParent(event)
    validateReport(report)

    const result = await dialog.showSaveDialog(parent, {
      title: 'Save PDF report',
      defaultPath: 'LuxRent-Report.pdf',
      filters: [
        { name: 'PDF Document', extensions: ['pdf'] },
      ],
    })

    if (result.canceled || !result.filePath) {
      return { success: false, canceled: true }
    }

    const headers = report.columns
      .map((column) => `<th>${escapeHtml(column)}</th>`)
      .join('')

    const summaryRows = report.summary
      .map((item) => `<tr><th>${escapeHtml(item.label)}</th><td>${escapeHtml(formatCurrency(item.value, report))}</td></tr>`)
      .join('')
    const currencyColumns = new Set(report.currencyColumns)
    const rows = report.rows
      .map((row) => `
        <tr>
          ${report.columns
            .map((_, index) => {
              const value = currencyColumns.has(index) && typeof row[index] === 'number'
                ? formatCurrency(row[index], report)
                : row[index]
              return `<td>${escapeHtml(value)}</td>`
            })
            .join('')}
        </tr>
      `)
      .join('')

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8">
          <style>
            body {
              font-family: Arial, sans-serif;
              padding: 20px;
              color: #172033;
            }
            h1 {
              font-size: 24px;
              margin-bottom: 8px;
            }
            p {
              font-size: 13px;
              color: #555;
            }
            table {
              width: 100%;
              border-collapse: collapse;
              margin-top: 24px;
              font-size: 11px;
            }
            .summary-table {
              width: auto;
              margin: 8px 0 24px;
            }
            th, td {
              border: 1px solid #ccc;
              padding: 8px;
              text-align: left;
              overflow-wrap: anywhere;
            }
            th {
              background: #e8edf5;
            }
            thead {
              display: table-header-group;
            }
            tr {
              break-inside: avoid;
            }
          </style>
        </head>
        <body>
          <h1>${escapeHtml(report.title || 'LuxRent Report')}</h1>
          <p>${escapeHtml(report.period || '')}</p>
          <h2>${escapeHtml(report.summaryTitle)}</h2>
          <table class="summary-table"><tbody>${summaryRows}</tbody></table>
          <table>
            <thead><tr>${headers}</tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </body>
      </html>
    `

    pdfWindow = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    await pdfWindow.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
    )

    const pdf = await pdfWindow.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      landscape: report.columns.length > 6,
    })

    await writeFile(result.filePath, pdf)

    return { success: true, filePath: result.filePath }
  } catch (error) {
    console.error('PDF export failed:', error)
    return { success: false, error: String(error) }
  } finally {
    if (pdfWindow && !pdfWindow.isDestroyed()) {
      pdfWindow.destroy()
    }
  }
})

// EXCEL EXPORT
ipcMain.handle('reports:export-excel', async (event, report) => {
  let parent

  try {
    parent = getTrustedReportParent(event)
    validateReport(report)

    const result = await dialog.showSaveDialog(parent, {
      title: 'Save Excel report',
      defaultPath: 'LuxRent-Report.xlsx',
      filters: [
        { name: 'Excel Workbook', extensions: ['xlsx'] },
      ],
    })

    if (result.canceled || !result.filePath) {
      return { success: false, canceled: true }
    }

    const workbook = new ExcelJS.Workbook()
    workbook.creator = 'LuxRent'

    const sheet = workbook.addWorksheet('Report')

    sheet.addRow([report.title || 'LuxRent Report'])
    sheet.addRow([report.period || ''])
    sheet.addRow([])
    sheet.addRow([report.summaryTitle]).font = { bold: true }

    const currencyFormat = excelCurrencyFormat(report)
    for (const item of report.summary) {
      const summaryRow = sheet.addRow([item.label, item.value])
      summaryRow.getCell(1).font = { bold: true }
      summaryRow.getCell(2).numFmt = currencyFormat
    }

    sheet.addRow([])

    const header = sheet.addRow(report.columns)

    header.font = { bold: true }
    header.alignment = { vertical: 'middle' }

    for (const row of report.rows) {
      const dataRow = sheet.addRow(
        report.columns.map((_, index) => {
          const value = row[index]
          return typeof value === 'number'
            ? value
            : String(value ?? '')
        })
      )
      for (const column of report.currencyColumns) {
        dataRow.getCell(column + 1).numFmt = currencyFormat
      }
    }

    sheet.columns.forEach((column) => {
      column.width = 22
    })

    sheet.views = [{ state: 'frozen', ySplit: header.number }]

    await workbook.xlsx.writeFile(result.filePath)

    return { success: true, filePath: result.filePath }
  } catch (error) {
    console.error('Excel export failed:', error)
    return { success: false, error: String(error) }
  }
})

// MAIN APPLICATION WINDOW
function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#f4f5f7',
    title: 'LuxRent',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  mainWindow = window
  window.once('closed', () => {
    if (mainWindow === window) mainWindow = null
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (app.isPackaged) {
    void window.loadFile(path.join(__dirname, '../dist/index.html'))
  } else {
    void window.loadURL('http://localhost:5173')
  }
}

// AUTOMATIC UPDATER
function setupAutoUpdater() {
  if (!app.isPackaged) return

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('error', (error) => {
    console.error('LuxRent update error:', error)
  })

  autoUpdater.on('update-available', (info) => {
    console.log('LuxRent update available:', info.version)
  })

  autoUpdater.on('update-downloaded', (info) => {
    console.log('LuxRent update downloaded:', info.version)

    void dialog.showMessageBox({
      type: 'info',
      title: 'LuxRent update ready',
      message: `Version ${info.version} is ready to install.`,
      detail: 'Restart LuxRent now to install the update, or choose Later to install when you quit.',
      buttons: ['Restart and install', 'Later'],
      defaultId: 0,
      cancelId: 1,
    }).then(({ response }) => {
      if (response === 0) autoUpdater.quitAndInstall(false, true)
    }).catch((error) => {
      console.error('LuxRent update prompt failed:', error)
    })
  })

  autoUpdater.checkForUpdates().catch((error) => {
    console.error('LuxRent update check failed:', error)
  })
}

app.whenReady().then(() => {
  setupAutoUpdater()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
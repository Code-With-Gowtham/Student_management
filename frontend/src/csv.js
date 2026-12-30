// Reads and writes CSV files, the plain spreadsheet format that Excel can open and save.

export function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, '')
  const heading = source.split(/\r?\n/, 1)[0]
  // Excel uses semicolons in some regions.
  const separator = !heading.includes(',') && heading.includes(';') ? ';' : ','
  const rows = [['']]
  let quoted = false
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    const row = rows[rows.length - 1]
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { row[row.length - 1] += '"'; index += 1 } else if (char === '"') quoted = false
      else row[row.length - 1] += char
    } else if (char === '"') quoted = true
    else if (char === separator) row.push('')
    else if (char === '\n') rows.push([''])
    else if (char !== '\r') row[row.length - 1] += char
  }
  return rows
}

export function downloadCsv(name, rows) {
  const quote = (value) => {
    // A leading apostrophe stops spreadsheets from running text such as "=1+1" as a formula.
    const text = String(value)
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
    return `"${safe.replaceAll('"', '""')}"`
  }
  const url = URL.createObjectURL(new Blob(['\uFEFF', rows.map((row) => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv' }))
  Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

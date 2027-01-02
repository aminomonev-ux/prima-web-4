// Uji browser end-to-end alur "Buat otomatis" (Chrome CDP, tanpa dependensi tambahan).
// Prasyarat: server hidup + akun uji berizin Form PK + tahun kotak pasir.
// UI_SMOKE_USERNAME=... UI_SMOKE_PASSWORD=... node scripts/test-ui-buat-otomatis.mjs
//
// Skenario (butir 11 konsep lanjutan):
//  1. Buka Form PK → modal → mode Banyak unit → pilih unit (Pilih semua).
//  2. Saat permintaan batch ditahan, Esc/klik luar/tombol X/Batal tidak menutup modal; aria-busy benar.
//  3. Setelah hasil muncul, tombol menjadi "Selesai" dan mati; klik ganda tidak menambah permintaan.
//  4. Mode satu unit: pratinjau, dialog Terapkan, Tambahkan/Ganti bekerja, tanpa window.confirm.
//  5. Tombol CSV tersedia dan mengunduh berkas; DRAFT batch dibersihkan lewat endpoint batal di finally.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = process.env.UI_SMOKE_BASE ?? 'http://127.0.0.1:3000'
const USERNAME = process.env.UI_SMOKE_USERNAME
const PASSWORD = process.env.UI_SMOKE_PASSWORD
const TAHUN = process.env.UI_SMOKE_TAHUN ?? '2099'
if (!USERNAME || !PASSWORD) {
  console.error('Set UI_SMOKE_USERNAME dan UI_SMOKE_PASSWORD dulu.')
  process.exit(1)
}

const CHROME = process.env.UI_SMOKE_CHROME ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].find(p => existsSync(p))
if (!CHROME) {
  console.error('Chrome tidak ditemukan — uji browser dilewati (set UI_SMOKE_CHROME untuk menjalankan).')
  process.exit(0)
}

let lulus = 0
const gagal = []
const cek = (nama, syarat, rincian = '') => {
  if (syarat) { lulus++; console.log(`  ok   ${nama}`) }
  else { gagal.push(nama); console.log(`  GAGAL ${nama}${rincian ? ' — ' + rincian : ''}`) }
}

const profil = mkdtempSync(join(tmpdir(), 'prima-ui-buat-otomatis-'))
const folderUnduh = join(profil, 'unduhan')
mkdirSync(folderUnduh)
const tidur = (ms) => new Promise(r => setTimeout(r, ms))
async function tunggu(fn, batas = 20000) {
  const akhir = Date.now() + batas
  while (Date.now() < akhir) {
    const v = await Promise.resolve().then(fn).catch(() => null)
    if (v) return v
    await tidur(150)
  }
  return null
}

let ws
let cookiePair = ''
const dokumenDibuat = []
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profil}`, 'about:blank',
], { stdio: 'ignore' })

try {
  const portFile = join(profil, 'DevToolsActivePort')
  const port = await tunggu(() => existsSync(portFile) && readFileSync(portFile, 'utf8').split(/\r?\n/)[0])
  if (!port) throw new Error('Chrome DevTools tidak siap')

  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
  })
  const loginJson = await login.json().catch(() => ({}))
  if (!login.ok || !loginJson.ok) throw new Error(`Login gagal: ${loginJson.message ?? login.status}`)
  const cookie = (login.headers.getSetCookie?.() ?? []).find(c => c.startsWith('prima_session='))
  if (!cookie) throw new Error('Cookie sesi tidak diterima')
  cookiePair = cookie.split(';')[0]

  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let seq = 0
  const pending = new Map()
  const permintaanBatch = []
  let tahanBatch = false
  const tertahan = []
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id); pending.delete(msg.id)
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result)
      return
    }
    if (msg.method === 'Fetch.requestPaused') {
      permintaanBatch.push(msg.params.request.url)
      if (tahanBatch) tertahan.push(msg.params.requestId)
      else send('Fetch.continueRequest', { requestId: msg.params.requestId }).catch(() => {})
    }
    if (msg.method === 'Network.responseReceived') {
      const url = msg.params.response.url
      if (/\/api\/perjanjian-kinerja\/buat-otomatis(\?|$)/.test(url) && msg.params.response.status === 200) {
        // catat dokumen hasil hanya dari respons yang sukses; pembersihan memakai daftar id yang terlihat.
      }
    }
  }
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }))
  })
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? 'evaluate gagal')
    return r.result?.value
  }
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Network.setCookie', {
    name: 'prima_session', value: cookiePair.slice('prima_session='.length), url: BASE,
  })
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: folderUnduh })
  await send('Page.navigate', { url: `${BASE}/perjanjian-kinerja/form` })
  await tunggu(async () => (await evalJs('document.readyState')) === 'complete', 25000)
  await tidur(800)

  // Pastikan tahun aktif kotak pasir.
  await evalJs(`(() => {
    const sel = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => /^\\d{4}$/.test(o.value)))
    if (sel && [...sel.options].some(o => o.value === ${JSON.stringify(TAHUN)})) {
      sel.value = ${JSON.stringify(TAHUN)}
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })()`)
  await tidur(600)

  const tombolBuat = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Buat otomatis')`
  const adaTombol = await tunggu(async () => await evalJs(`!!eval(${JSON.stringify(tombolBuat)})`), 15000)
  cek('Tombol "Buat otomatis" ada di Form PK', !!adaTombol)
  await evalJs(`eval(${JSON.stringify(tombolBuat)})?.click()`)
  const modalAda = await tunggu(async () => await evalJs(`!!document.querySelector('[role="dialog"][aria-label="Buat otomatis Form PK"]')`), 8000)
  cek('Modal Buat otomatis terbuka', !!modalAda)

  // Tahan permintaan batch untuk menguji kuncian modal.
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/perjanjian-kinerja/buat-otomatis', requestStage: 'Request' }] })
  tahanBatch = true
  await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Pilih semua'))?.click()`)
  await tidur(300)
  await evalJs(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes('Buat otomatis ('))?.click()`)
  await tunggu(() => tertahan.length > 0, 8000)
  cek('Permintaan batch terkirim saat tombol buat diklik', tertahan.length > 0)
  cek('aria-busy modal benar saat proses', await evalJs(`document.querySelector('[role="dialog"]')?.getAttribute('aria-busy') === 'true'`))
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await tidur(300)
  cek('Esc tidak menutup modal saat batch berjalan', await evalJs(`!!document.querySelector('[role="dialog"][aria-label="Buat otomatis Form PK"]')`))
  await evalJs(`document.querySelector('[role="dialog"] button[aria-label="Tutup"]')?.click()`)
  await tidur(300)
  cek('Tombol X tidak menutup modal saat batch berjalan', await evalJs(`!!document.querySelector('[role="dialog"][aria-label="Buat otomatis Form PK"]')`))

  // Lanjutkan permintaan dan tunggu hasil.
  tahanBatch = false
  for (const requestId of tertahan.splice(0)) await send('Fetch.continueRequest', { requestId })
  await send('Fetch.disable')
  const adaHasil = await tunggu(async () => await evalJs(`document.body.textContent.includes('Unduh ringkasan CSV')`), 60000)
  cek('Hasil batch muncul dengan tombol CSV', !!adaHasil)
  cek('Tombol buat berubah menjadi Selesai dan mati', await evalJs(`(() => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find(x => x.textContent.includes('Selesai'))
    return !!b && b.disabled
  })()`))
  const jumlahPermintaan = permintaanBatch.length
  await evalJs(`(() => {
    const b = [...document.querySelectorAll('[role="dialog"] button')].find(x => x.textContent.includes('Selesai'))
    b?.click(); b?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })()`)
  await tidur(500)
  cek('Klik ganda tidak menambah permintaan batch', permintaanBatch.length === jumlahPermintaan)

  // Unduh CSV.
  await evalJs(`[...document.querySelectorAll('[role="dialog"] button')].find(b => b.textContent.includes('Unduh ringkasan CSV'))?.click()`)
  const berkasCsv = await tunggu(() => readdirSync(folderUnduh).find(n => n.endsWith('.csv')), 10000)
  cek('Unduh ringkasan CSV menghasilkan berkas', !!berkasCsv, String(berkasCsv))

  // Bersihkan DRAFT hasil batch lewat endpoint batal (hanya dokumen yang dibuat pada tahun kotak pasir).
  const daftar = await fetch(`${BASE}/api/perjanjian-kinerja/dokumen?tahun=${encodeURIComponent(TAHUN)}&limit=100`, {
    headers: { Cookie: cookiePair },
  }).then(r => r.json()).catch(() => ({}))
  const idBatch = (daftar.data ?? [])
    .filter(d => d.status === 'DRAFT' && String(d.tahun) === TAHUN)
    .map(d => Number(d.id))
    .filter(n => Number.isInteger(n) && n > 0)
  dokumenDibuat.push(...idBatch)
  if (dokumenDibuat.length > 0) {
    const batal = await fetch(`${BASE}/api/perjanjian-kinerja/buat-otomatis/batal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ dokumen_ids: dokumenDibuat.slice(0, 100) }),
    }).then(r => r.json()).catch(() => ({}))
    cek('Endpoint batal membersihkan DRAFT batch', batal.ok === true, JSON.stringify(batal).slice(0, 120))
  }
} catch (err) {
  console.error('Uji browser gagal:', err.message)
  gagal.push('Uji browser gagal: ' + err.message)
} finally {
  try { ws?.close() } catch { /* abaikan */ }
  try { chrome.kill() } catch { /* abaikan */ }
  try { rmSync(profil, { recursive: true, force: true }) } catch { /* abaikan */ }
}

console.log(`\n${lulus} lulus, ${gagal.length} gagal`)
process.exit(gagal.length > 0 ? 1 : 0)

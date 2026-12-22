// Reset (hapus) passphrase Super Admin langsung dari server — jalan keluar kalau passphrase lupa.
// Jalankan di folder aplikasi: node scripts/reset-passphrase-admin.mjs [username]   (bawaan: superadmin)
// Sesudah dihapus, buka /admin dan buat passphrase baru (minimal 12 karakter, huruf dan angka).
import mysql from 'mysql2/promise'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

for (const berkas of ['.env.local', '.env']) {
  const p = join(process.cwd(), berkas)
  if (!existsSync(p)) continue
  for (const baris of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const t = baris.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i === -1) continue
    const kunci = t.slice(0, i).trim()
    if (process.env[kunci] !== undefined) continue
    process.env[kunci] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
}

const username = process.argv[2] ?? 'superadmin'

const ssl = process.env.MYSQL_SSL === 'true' ? { rejectUnauthorized: false } : undefined
const c = await mysql.createConnection({
  host: process.env.MYSQL_HOST || 'localhost', port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER, password: process.env.MYSQL_PASSWORD, database: process.env.MYSQL_DATABASE,
  ssl, allowPublicKeyRetrieval: !ssl,
})
try {
  await c.beginTransaction()
  const [akun] = await c.query("SELECT id FROM users WHERE username = ? AND role = 'SUPER_ADMIN' FOR UPDATE", [username])
  if (akun.length !== 1) {
    console.error(`Akun SUPER_ADMIN "${username}" tidak ditemukan — tidak ada yang diubah.`)
    await c.rollback()
    process.exit(1)
  }
  const id = akun[0].id
  const [hasil] = await c.query('DELETE FROM admin_passphrase WHERE user_id = ?', [id])
  await c.query(
    "INSERT INTO audit_log (user_id, username, event_type, detail, target_user_id) VALUES (NULL, 'server', 'ADMIN_PASSPHRASE_SET', ?, ?)",
    [`Passphrase Super Admin ${username} direset lewat scripts/reset-passphrase-admin.mjs`, id],
  )
  await c.commit()
  console.log(hasil.affectedRows > 0
    ? `Passphrase Super Admin "${username}" dihapus. Buka /admin untuk membuat passphrase baru.`
    : `Akun "${username}" belum punya passphrase. Buka /admin untuk membuat passphrase baru.`)
} catch (e) {
  await c.rollback().catch(() => {})
  if (e.code === 'ER_NO_SUCH_TABLE') {
    console.error('Tabel admin_passphrase belum ada. Jalankan docs/migrations/migration-admin-passphrase.sql dulu.')
  } else {
    console.error('GAGAL:', e.code ?? '', e.message)
  }
  process.exitCode = 1
} finally {
  await c.end()
}

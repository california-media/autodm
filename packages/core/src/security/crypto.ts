import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

/** AES-256-GCM keys by id. The active key encrypts; every listed key can decrypt (rotation). */
export interface Keyring {
  active: { id: string; key: Buffer }
  byId: Map<string, Buffer>
}

/** Stored form of an encrypted secret (all base64). Safe to persist; never send to a browser. */
export interface EncryptedSecret {
  keyId: string
  iv: string
  tag: string
  ciphertext: string
}

const ALGORITHM = 'aes-256-gcm'

/** Parses `id:base64,id:base64`. The first entry is the active key. */
export function parseKeyring(spec: string): Keyring {
  const byId = new Map<string, Buffer>()
  for (const entry of spec.split(',').map((e) => e.trim())) {
    const sep = entry.indexOf(':')
    const id = entry.slice(0, sep)
    const key = Buffer.from(entry.slice(sep + 1), 'base64')
    if (sep <= 0 || key.length !== 32) throw new Error('Each encryption key must be id:base64 of 32 bytes')
    byId.set(id, key)
  }
  const [first] = byId.entries()
  if (!first) throw new Error('At least one encryption key is required')
  return { active: { id: first[0], key: first[1] }, byId }
}

export function encryptSecret(plain: string, keyring: Keyring): EncryptedSecret {
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGORITHM, keyring.active.key, iv)
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return {
    keyId: keyring.active.id,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }
}

export function decryptSecret(enc: EncryptedSecret, keyring: Keyring): string {
  const key = keyring.byId.get(enc.keyId)
  if (!key) throw new Error('Unknown encryption key')
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(enc.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(enc.tag, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(enc.ciphertext, 'base64')), decipher.final()]).toString('utf8')
}

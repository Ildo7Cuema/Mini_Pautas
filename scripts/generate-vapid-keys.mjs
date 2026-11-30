#!/usr/bin/env node
/**
 * Gera um par de chaves VAPID para Web Push.
 * Uso: node scripts/generate-vapid-keys.mjs
 */
import { generateKeyPairSync } from 'node:crypto'

function b64url(buf) {
    return Buffer.from(buf)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '')
}

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const pubJwk = publicKey.export({ format: 'jwk' })
const privJwk = privateKey.export({ format: 'jwk' })

const x = Buffer.from(pubJwk.x, 'base64url')
const y = Buffer.from(pubJwk.y, 'base64url')
const uncompressed = Buffer.concat([Buffer.from([0x04]), x, y])

const publicKeyB64 = b64url(uncompressed)
const privateKeyB64 = privJwk.d

console.log(`
VAPID keys geradas. Guarde a privada só em secrets (nunca no frontend).

# Frontend (.env)
VITE_VAPID_PUBLIC_KEY=${publicKeyB64}

# Supabase Edge Function secrets
#   supabase secrets set VAPID_PUBLIC_KEY="${publicKeyB64}"
#   supabase secrets set VAPID_PRIVATE_KEY="${privateKeyB64}"
#   supabase secrets set VAPID_SUBJECT="mailto:seu-email@dominio.ao"
#   supabase secrets set PUSH_DISPATCH_SECRET="$(openssl rand -hex 24)"

VAPID_PUBLIC_KEY=${publicKeyB64}
VAPID_PRIVATE_KEY=${privateKeyB64}
`)

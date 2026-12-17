#!/usr/bin/env bun
/**
 * Cloudflare API tokens, read from the macOS login Keychain, so this Mac needs
 * no `wrangler login`. That login is an account-wide OAuth token that refreshes
 * itself; each token here reaches only what its job needs.
 *
 *   bun run cf <wrangler args>   Wrangler with the deploy token
 *
 * Keychain items are generic passwords holding the token. The account field
 * holds the Cloudflare account ID: Wrangler needs it because a scoped token
 * cannot list accounts, and R2's S3 endpoint is per account.
 *
 *   nickczj-cloudflare-deploy  Account: Cloudflare Pages Edit, D1 Edit,
 *                              Workers Scripts Edit, Workers Tail Read.
 *                              Used by `bun run deploy` and `bun run cf`.
 *   nickczj-cloudflare-media   R2 Object Read & Write on `nickczj-media` only
 *                              (R2 > Manage API tokens; store the Token value).
 *                              Used by `bun run watches:photos --upload`
 *                              through R2's S3 API: Cloudflare's REST API, and
 *                              so Wrangler, refuses bucket-scoped tokens.
 *
 * Add or replace one (`security` prompts for the token, so it stays out of
 * shell history):
 *
 *   security add-generic-password -U -s nickczj-cloudflare-deploy -a <account id> -w
 *
 * CLOUDFLARE_API_TOKEN (with CLOUDFLARE_ACCOUNT_ID) already in the environment
 * wins over the deploy token. Account-wide work the tokens do not cover, such
 * as bucket settings or a custom domain, needs `bunx wrangler login`; run
 * `bunx wrangler logout` straight after.
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export type TokenKind = 'deploy' | 'media'

export const KEYCHAIN_SERVICE: Record<TokenKind, string> = {
  deploy: 'nickczj-cloudflare-deploy',
  media: 'nickczj-cloudflare-media'
}

async function security(args: string[]): Promise<{ code: number, out: string }> {
  try {
    const proc = Bun.spawn(['security', ...args], { stdout: 'pipe', stderr: 'ignore' })
    const [out, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])
    return { code, out: out.trim() }
  } catch {
    return { code: 1, out: '' } // no `security`: not macOS
  }
}

/** The `kind` token and its account ID from the login Keychain. */
async function keychainToken(kind: TokenKind): Promise<{ token: string, account: string }> {
  const service = KEYCHAIN_SERVICE[kind]
  const token = await security(['find-generic-password', '-s', service, '-w'])
  const item = await security(['find-generic-password', '-s', service])
  const account = /"acct"<blob>="([0-9a-f]{32})"/i.exec(item.out)?.[1]
  if (token.code !== 0 || !token.out || !account) {
    throw new Error([
      `No Cloudflare ${kind} token in the login Keychain (${service}). Add it with:`,
      `  security add-generic-password -U -s ${service} -a <account id> -w`,
      'scripts/cloudflare-auth.ts lists the permissions it needs.'
    ].join('\n'))
  }
  return { token: token.out, account }
}

/** Environment for a Wrangler child process: the `kind` token and its account ID. */
export async function cloudflareEnv(kind: TokenKind = 'deploy'): Promise<Record<string, string>> {
  if (process.env.CLOUDFLARE_API_TOKEN) return {}
  const { token, account } = await keychainToken(kind)
  return { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account }
}

export interface R2Credentials {
  accessKeyId: string
  secretAccessKey: string
  endpoint: string
}

/**
 * S3 credentials for R2, derived from the `kind` token as Cloudflare documents:
 * the access key ID is the token's ID, and the secret is the SHA-256 of the
 * token value. https://developers.cloudflare.com/r2/api/tokens/
 */
export async function r2Credentials(kind: TokenKind = 'media'): Promise<R2Credentials> {
  const { token, account } = await keychainToken(kind)
  const verify = token.startsWith('cfat_')
    ? `https://api.cloudflare.com/client/v4/accounts/${account}/tokens/verify`
    : 'https://api.cloudflare.com/client/v4/user/tokens/verify'
  const response = await fetch(verify, { headers: { Authorization: `Bearer ${token}` } })
  const body = await response.json().catch(() => ({})) as { result?: { id?: string, status?: string } }
  const { id, status } = body.result ?? {}
  if (!response.ok || !id || status !== 'active') {
    throw new Error(`Cloudflare did not accept the ${kind} token (${KEYCHAIN_SERVICE[kind]}): HTTP ${response.status}${status ? `, ${status}` : ''}`)
  }
  return {
    accessKeyId: id,
    secretAccessKey: createHash('sha256').update(token).digest('hex'),
    endpoint: `https://${account}.r2.cloudflarestorage.com`
  }
}

async function main(argv: string[]) {
  if (!argv.length) {
    console.error('usage: bun run cf <wrangler args>')
    process.exit(2)
  }
  const env = { ...process.env, ...await cloudflareEnv('deploy') }
  const wrangler = join(import.meta.dir, '..', 'node_modules', '.bin', 'wrangler')
  const proc = Bun.spawn([wrangler, ...argv], { env, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' })
  process.exit(await proc.exited)
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}

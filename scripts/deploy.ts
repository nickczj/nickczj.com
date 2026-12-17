#!/usr/bin/env bun
/**
 * Production deploy for nickczj.com (Cloudflare Pages, Direct Upload).
 *
 *   bun run deploy              check, build, upload to production, verify
 *   bun run deploy --dry-run    the same checks and build, without the upload
 *
 * Steps:
 *   1. Refuses to run unless `main` is checked out and the working tree is
 *      clean. Pages picks the environment from the branch, so a deploy from
 *      any other branch would quietly become a preview, and a dirty tree would
 *      ship code that is in no commit. Commits not on origin/main yet only get
 *      a warning.
 *   2. Runs `bun run check` (tests, typecheck, audit).
 *   3. Deletes any `.output` left by a local `bun run build` or `bun run preview`
 *      (during prerender Nuxt Content can fetch its SQL dumps from there, so
 *      a stale one ships old content), then builds with `bun run build:cf` and
 *      checks the build left the tree clean.
 *   4. Uploads `dist` to the `main` branch with the repo's pinned Wrangler,
 *      using the deploy token from the login Keychain (scripts/cloudflare-auth.ts).
 *   5. Waits until nickczj.com serves the new build, checks a few key pages
 *      return 200, and checks Cloudflare lists this commit as production.
 */
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { cloudflareEnv } from './cloudflare-auth'

const PROJECT = 'nickczj-com'
const SITE = 'https://nickczj.com'
const PRODUCTION_BRANCH = 'main'
/** Pages every deploy must serve with a 200, without redirects. */
const SMOKE_PATHS = ['/', '/blog/', '/sitemap/', '/sitemap.xml', '/robots.txt']

function fail(message: string): never {
  console.error(`\n✗ ${message}`)
  process.exit(1)
}

function step(message: string) {
  console.log(`\n▸ ${message}`)
}

async function capture(cmd: string[], cwd?: string, env?: Record<string, string>): Promise<{ code: number, out: string, err: string }> {
  const proc = Bun.spawn(cmd, { cwd, stdout: 'pipe', stderr: 'pipe', ...(env && { env: { ...process.env, ...env } }) })
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ])
  return { code, out: out.trim(), err: err.trim() }
}

async function git(root: string, ...args: string[]): Promise<string> {
  const { code, out, err } = await capture(['git', ...args], root)
  if (code !== 0) fail(`git ${args.join(' ')} failed: ${err}`)
  return out
}

async function run(root: string, cmd: string[], label: string, env?: Record<string, string>) {
  const proc = Bun.spawn(cmd, { cwd: root, stdout: 'inherit', stderr: 'inherit', ...(env && { env: { ...process.env, ...env } }) })
  if (await proc.exited !== 0) fail(`${label} failed.`)
}

const wrangler = (root: string) => join(root, 'node_modules', '.bin', 'wrangler')

async function retry<T>(attempts: number, delayMs: number, task: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task()
    } catch (error) {
      if (attempt >= attempts) throw error
      await Bun.sleep(delayMs)
    }
  }
}

const bust = (path: string) => `${SITE}${path}${path.includes('?') ? '&' : '?'}deploy=${Date.now()}`

/** Waits until the live site serves `buildId`, then checks the smoke pages. */
export async function verifyLive(buildId: string, attempts = 20) {
  try {
    await retry(attempts, 3000, async () => {
      const res = await fetch(bust('/_nuxt/builds/latest.json'))
      if (!res.ok) throw new Error(`/_nuxt/builds/latest.json returned ${res.status}`)
      const { id } = await res.json() as { id: string }
      if (id !== buildId) throw new Error(`${SITE} still serves build ${id}, not ${buildId}`)
    })
  } catch (error) {
    fail(`${(error as Error).message}.`)
  }
  console.log(`  serves build ${buildId}`)

  for (const path of SMOKE_PATHS) {
    const res = await fetch(bust(path), { redirect: 'manual' })
    if (res.status !== 200) fail(`${SITE}${path} returned ${res.status}.`)
    console.log(`  200 ${path}`)
  }
}

/** Checks Cloudflare lists `sha` as the newest production deployment. */
export async function verifyCloudflare(root: string, sha: string, env?: Record<string, string>): Promise<string> {
  const { code, out, err } = await capture([
    wrangler(root), 'pages', 'deployment', 'list',
    '--project-name', PROJECT, '--environment', 'production', '--json'
  ], root, env)
  if (code !== 0) fail(`Could not list deployments: ${err}`)
  const [latest] = JSON.parse(out) as { Source?: string, Branch?: string, Deployment?: string }[]
  if (!latest?.Source || !sha.startsWith(latest.Source) || latest.Branch !== PRODUCTION_BRANCH) {
    fail(`Cloudflare's newest production deployment is ${latest?.Source ?? 'missing'} on ${latest?.Branch ?? '?'}, not ${sha.slice(0, 7)} on ${PRODUCTION_BRANCH}.`)
  }
  console.log(`  Cloudflare lists ${latest.Source} as production`)
  return latest.Deployment ?? ''
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const root = (await capture(['git', 'rev-parse', '--show-toplevel'])).out
  if (!root) fail('Run this from inside the nickczj.com repository.')

  step('Checking the branch and working tree')
  const branch = await git(root, 'branch', '--show-current')
  if (branch !== PRODUCTION_BRANCH) {
    fail(`On ${branch ? `branch "${branch}"` : 'a detached HEAD'}, not ${PRODUCTION_BRANCH}. Pages would make a preview deployment; merge into ${PRODUCTION_BRANCH} and deploy from there.`)
  }
  const dirty = await git(root, 'status', '--porcelain')
  if (dirty) fail(`The working tree has uncommitted changes:\n${dirty}\nCommit or stash them first, so production matches a commit.`)

  const sha = await git(root, 'rev-parse', 'HEAD')
  const subject = await git(root, 'log', '-1', '--format=%s')
  console.log(`  ${PRODUCTION_BRANCH} @ ${sha.slice(0, 7)} ${subject}`)

  const ahead = await capture(['git', 'rev-list', '--count', `origin/${PRODUCTION_BRANCH}..HEAD`], root)
  if (ahead.code !== 0) {
    console.warn(`  ! Could not compare with origin/${PRODUCTION_BRANCH}.`)
  } else if (Number(ahead.out) > 0) {
    console.warn(`  ! ${ahead.out} commit(s) not on origin/${PRODUCTION_BRANCH} (as of the last fetch); production will be ahead of GitHub.`)
  }

  // The upload authenticates with the deploy token from the login Keychain,
  // not a wrangler login. Read it now so a missing token fails before the build.
  const cf: Record<string, string> = dryRun ? {} : await cloudflareEnv('deploy').catch((error: Error) => fail(error.message))

  step('Running tests, typecheck and audit (bun run check)')
  await run(root, ['bun', 'run', 'check'], 'bun run check')

  step('Building for Cloudflare Pages (bun run build:cf)')
  // A leftover .output from a local node build can feed the prerender stale
  // Nuxt Content dumps, so the deploy would quietly ship old content.
  await rm(join(root, '.output'), { recursive: true, force: true })
  await run(root, ['bun', 'run', 'build:cf'], 'The build')
  const after = await git(root, 'status', '--porcelain')
  if (after) fail(`The build changed tracked files, so dist would not match ${sha.slice(0, 7)}:\n${after}`)
  const { id: buildId } = JSON.parse(await readFile(join(root, 'dist', '_nuxt', 'builds', 'latest.json'), 'utf8')) as { id: string }
  console.log(`  build ${buildId}`)

  if (dryRun) {
    console.log(`\n✓ Dry run: ${sha.slice(0, 7)} passes the checks and builds. Nothing was uploaded.`)
    return
  }

  step(`Uploading to Cloudflare Pages (${PROJECT}, branch ${PRODUCTION_BRANCH})`)
  await run(root, [
    wrangler(root), 'pages', 'deploy',
    '--project-name', PROJECT,
    '--branch', PRODUCTION_BRANCH,
    '--commit-hash', sha,
    '--commit-message', subject,
    '--commit-dirty=false'
  ], 'The upload', cf)

  step(`Checking ${SITE}`)
  await verifyLive(buildId)
  const url = await verifyCloudflare(root, sha, cf)

  console.log(`\n✓ ${sha.slice(0, 7)} is live on ${SITE}${url ? ` (${url})` : ''}`)
}

if (import.meta.main) await main()

/**
 * Static checks of the GitHub Actions workflows (.github/workflows/*.yml).
 * The workflows cannot run locally, so these tests pin the security and
 * release invariants that a typo would otherwise only reveal on GitHub.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { GECKO_ID } from '../config/manifest';
import { readSource } from './helpers/read-source';

type Step = {
  name?: string;
  id?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
};
type Job = {
  'runs-on'?: string;
  'timeout-minutes'?: number;
  permissions?: Record<string, string> | string;
  needs?: string | string[];
  if?: string;
  environment?: string | { name: string };
  outputs?: Record<string, string>;
  env?: Record<string, unknown>;
  steps: Step[];
};
type Workflow = {
  name?: string;
  on: Record<string, unknown>;
  permissions?: Record<string, string> | string;
  concurrency?: { group: string; 'cancel-in-progress'?: boolean | string };
  env?: Record<string, unknown>;
  jobs: Record<string, Job>;
};

const FILES = ['ci.yml', 'release.yml'] as const;
const SECRET_NAMES = ['AMO_JWT_ISSUER', 'AMO_JWT_SECRET'];
/** A `secrets.X` context reference or the workflow token (not `steps.secrets.outputs`). */
const SECRET_REF = /(?<![.\w])secrets\.\w|github\.token/;
const SHA_PIN = /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/;
const WEB_EXT_FLAGS_THAT_DO_NOT_EXIST = [
  '--approval-notes',
  '--release-notes',
  '--id',
  '--api-url-prefix',
  '--use-submission-api',
];

async function text(file: string): Promise<string> {
  return readSource(`.github/workflows/${file}`);
}

async function workflow(file: string): Promise<Workflow> {
  return parse(await text(file)) as Workflow;
}

function steps(wf: Workflow): Step[] {
  return Object.values(wf.jobs).flatMap((j) => j.steps);
}

function runs(wf: Workflow): string[] {
  return steps(wf)
    .map((s) => s.run)
    .filter((r): r is string => typeof r === 'string');
}

/** Every string in the tree with its path (keys / indexes). */
function strings(node: unknown, path: (string | number)[] = []): { path: (string | number)[]; value: string }[] {
  if (typeof node === 'string') return [{ path, value: node }];
  if (Array.isArray(node)) return node.flatMap((v, i) => strings(v, [...path, i]));
  if (node && typeof node === 'object') {
    return Object.entries(node).flatMap(([k, v]) => strings(v, [...path, k]));
  }
  return [];
}

function permissionsOf(p: Job['permissions']): Record<string, string> {
  if (p === undefined) return {};
  if (typeof p === 'string') return { '*': p };
  return p;
}

describe.each(FILES)('%s (common invariants)', (file) => {
  it('parses and has jobs', async () => {
    const wf = await workflow(file);
    expect(Object.keys(wf.jobs).length).toBeGreaterThan(0);
  });

  it('defaults to read-only permissions at the top level', async () => {
    expect((await workflow(file)).permissions).toEqual({ contents: 'read' });
  });

  it('never uses pull_request_target or workflow_run', async () => {
    const t = await text(file);
    expect(t).not.toMatch(/pull_request_target/);
    expect(t).not.toMatch(/workflow_run/);
  });

  it('grants write access only to contents, and only in github-release and amo-sign', async () => {
    const wf = await workflow(file);
    for (const [name, job] of Object.entries(wf.jobs)) {
      for (const [scope, level] of Object.entries(permissionsOf(job.permissions))) {
        if (level === 'read' || level === 'none') continue;
        expect(`${name}: ${scope}: ${level}`).toMatch(/^(github-release|amo-sign): contents: write$/);
      }
    }
  });

  it('declares explicit read-only permissions on every job that does not need write access', async () => {
    const wf = await workflow(file);
    for (const [name, job] of Object.entries(wf.jobs)) {
      if (name === 'github-release' || name === 'amo-sign') continue;
      if (file === 'release.yml') expect(job.permissions, name).toEqual({ contents: 'read' });
      for (const [scope, level] of Object.entries(permissionsOf(job.permissions))) {
        expect(`${scope}: ${level}`).toMatch(/: (read|none)$/);
      }
    }
  });

  it('gives every job a runner and a timeout', async () => {
    for (const [name, job] of Object.entries((await workflow(file)).jobs)) {
      expect(job['runs-on'], name).toBe('ubuntu-latest');
      expect(job['timeout-minutes'], name).toBeGreaterThan(0);
    }
  });

  it('pins every action to a full commit SHA with a version comment', async () => {
    const t = await text(file);
    const wf = await workflow(file);
    const uses = steps(wf)
      .map((s) => s.uses)
      .filter((u): u is string => !!u);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) {
      expect(u).toMatch(SHA_PIN);
      const line = t.split('\n').find((l) => l.includes(`uses: ${u}`));
      expect(line, u).toMatch(/ # v\d+\.\d+\.\d+$/);
    }
  });

  it('pins the same commit for the same action and version everywhere', async () => {
    const pins = new Map<string, string>();
    for (const f of FILES) {
      for (const m of (await text(f)).matchAll(/uses: ([^@\s]+)@([0-9a-f]{40}) # (v\S+)/g)) {
        const key = `${m[1]}@${m[2]}`;
        expect(pins.get(key) ?? m[3], key).toBe(m[3]);
        pins.set(key, m[3]!);
      }
    }
  });

  it('does not persist the checkout token', async () => {
    for (const s of steps(await workflow(file))) {
      if (s.uses?.startsWith('actions/checkout@')) expect(s.with?.['persist-credentials']).toBe(false);
    }
  });

  it('uses the Bun version from docs/DEVELOPMENT.md (1.4.4) wherever Bun is set up', async () => {
    const dev = await readSource('docs/DEVELOPMENT.md');
    expect(dev).toContain('Bun](https://bun.sh) 1.4.4');
    const bunSteps = steps(await workflow(file)).filter((s) => s.uses?.startsWith('oven-sh/setup-bun@'));
    expect(bunSteps.length).toBeGreaterThan(0);
    for (const s of bunSteps) expect(String(s.with?.['bun-version'])).toBe('1.4.4');
  });

  it('installs with the frozen lockfile', async () => {
    const all = runs(await workflow(file)).join('\n');
    expect(all).toContain('bun install --frozen-lockfile');
    expect(all).not.toMatch(/bun install(?! --frozen-lockfile)/);
  });

  it('does not hard-code the add-on id (config/manifest.ts is the single source)', async () => {
    expect(await text(file)).not.toContain(GECKO_ID);
  });

  it('has no ${{ }} expressions inside run scripts (env indirection only)', async () => {
    for (const r of runs(await workflow(file))) expect(r).not.toContain('${{');
  });

  it('reads secrets and tokens only in step-level env mappings', async () => {
    const wf = await workflow(file);
    for (const { path, value } of strings(wf)) {
      if (!SECRET_REF.test(value)) continue;
      // jobs.<job>.steps.<i>.env.<NAME>
      expect(path.slice(0, 1).concat(path.slice(2, 3), path.slice(4, 5)), path.join('.')).toEqual([
        'jobs',
        'steps',
        'env',
      ]);
      expect(path).toHaveLength(6);
    }
    expect(await text(file)).not.toMatch(/secrets:\s*inherit/);
  });

  it('never names the AMO secrets or the web-ext credential variables in a run script', async () => {
    for (const r of runs(await workflow(file))) {
      for (const name of [...SECRET_NAMES, 'WEB_EXT_API_KEY', 'WEB_EXT_API_SECRET', '--api-key', '--api-secret']) {
        expect(r).not.toContain(name);
      }
    }
  });
});

describe('ci.yml', () => {
  it('runs on pushes to main and on pull requests', async () => {
    const on = (await workflow('ci.yml')).on;
    expect(Object.keys(on).sort()).toEqual(['pull_request', 'push']);
    expect(on.push).toEqual({ branches: ['main'] });
  });

  it('cancels superseded runs', async () => {
    const c = (await workflow('ci.yml')).concurrency;
    expect(c?.group).toContain('github.ref');
    expect(c?.['cancel-in-progress']).toBe(true);
  });

  it('uses no secrets and no write permissions', async () => {
    const t = await text('ci.yml');
    expect(t).not.toMatch(SECRET_REF);
    expect(t).not.toMatch(/: write/);
  });

  it('tests and builds both targets', async () => {
    const all = runs(await workflow('ci.yml')).join('\n');
    for (const cmd of ['bun run test', 'bun run build', 'bun run build:firefox']) expect(all).toContain(cmd);
  });
});

describe('release.yml', () => {
  it('runs on vX.Y.Z tag pushes and manual dispatch only', async () => {
    const on = (await workflow('release.yml')).on;
    expect(Object.keys(on).sort()).toEqual(['push', 'workflow_dispatch']);
    expect(on.push).toEqual({ tags: ['v[0-9]+.[0-9]+.[0-9]+'] });
  });

  it('has a dry_run input that defaults to true and a ref input', async () => {
    const inputs = (
      (await workflow('release.yml')).on.workflow_dispatch as {
        inputs: Record<string, { type: string; default?: unknown; required?: boolean }>;
      }
    ).inputs;
    expect(inputs.dry_run?.type).toBe('boolean');
    expect(inputs.dry_run?.default).toBe(true);
    expect(inputs.ref?.type).toBe('string');
  });

  it('never lets two runs for the same tag overlap or cancel each other', async () => {
    const c = (await workflow('release.yml')).concurrency;
    expect(c?.group).toMatch(/release-.*(ref_name|inputs\.ref)/);
    expect(c?.['cancel-in-progress']).toBe(false);
  });

  it('has the build, github-release, amo-credentials and amo-sign jobs with the right dependencies', async () => {
    const { jobs } = await workflow('release.yml');
    expect(Object.keys(jobs)).toEqual(['build', 'github-release', 'amo-credentials', 'amo-sign']);
    expect(jobs['github-release']?.needs).toEqual('build');
    expect(jobs['amo-credentials']?.needs).toEqual('build');
    // The credential check is a hard prerequisite of the submission.
    expect(jobs['amo-sign']?.needs).toEqual(['build', 'github-release', 'amo-credentials']);
    expect(jobs['amo-sign']?.if ?? '').not.toMatch(/always\(\)|failure\(\)|cancelled\(\)/);
  });

  it('puts only the jobs that read the AMO secrets in the amo environment', async () => {
    const { jobs } = await workflow('release.yml');
    for (const [name, job] of Object.entries(jobs)) {
      const usesSecrets = JSON.stringify(job).includes('secrets.AMO_JWT');
      expect(job.environment === 'amo', name).toBe(usesSecrets);
    }
  });

  it('has a check_amo input that defaults to true', async () => {
    const inputs = (
      (await workflow('release.yml')).on.workflow_dispatch as { inputs: Record<string, { type: string; default?: unknown }> }
    ).inputs;
    expect(inputs.check_amo?.type).toBe('boolean');
    expect(inputs.check_amo?.default).toBe(true);
  });

  it('has a new_addon input (default false)', async () => {
    const wf = await workflow('release.yml');
    const inputs = (wf.on.workflow_dispatch as { inputs: Record<string, { type: string; default?: unknown }> }).inputs;
    expect(inputs.new_addon?.type).toBe('boolean');
    expect(inputs.new_addon?.default).toBe(false);
  });

  it('resolves first-submission mode from the new_addon input or the AMO_FIRST_SUBMISSION variable (env only)', async () => {
    const { jobs } = await workflow('release.yml');
    const resolve = jobs.build!.steps.find((s) => s.id === 'resolve')!;
    expect(resolve.env?.NEW_ADDON).toBe('${{ inputs.new_addon }}');
    expect(resolve.env?.AMO_FIRST_SUBMISSION).toBe('${{ vars.AMO_FIRST_SUBMISSION }}');
    expect(resolve.run).toContain('first_submission=');
    expect(jobs.build!.outputs?.first_submission).toBe('${{ steps.resolve.outputs.first_submission }}');
  });

  it('reads repository variables only in the resolve step env', async () => {
    const wf = await workflow('release.yml');
    const refs = strings(wf).filter(({ value }) => /(?<![.\w])vars\./.test(value));
    expect(refs.map((r) => r.path.join('.'))).toEqual(['jobs.build.steps.0.env.AMO_FIRST_SUBMISSION']);
  });

  it('passes first-submission mode to the credential check as ALLOW_NEW_ADDON', async () => {
    const check = (await workflow('release.yml')).jobs['amo-credentials']!.steps.find((s) => s.id === 'check')!;
    expect(check.env?.ALLOW_NEW_ADDON).toBe("${{ needs.build.outputs.first_submission == 'true' && '1' || '0' }}");
  });

  it('skips the AMO signing job in first-submission mode', async () => {
    const job = (await workflow('release.yml')).jobs['amo-sign']!;
    expect(job.if).toBe("needs.build.outputs.publish == 'true' && needs.build.outputs.first_submission != 'true'");
  });

  describe('resolve step script (run with bash)', () => {
    type Out = { status: number | null; outputs: Record<string, string>; log: string };
    let bashWorks = false;
    let spawn: ((cmd: string, args: string[], o: { input: string; encoding: 'utf8' }) => {
      status: number | null;
      stdout: string;
      error?: Error;
    }) | undefined;

    async function runResolve(env: Record<string, string>): Promise<Out> {
      const resolve = (await workflow('release.yml')).jobs.build!.steps.find((s) => s.id === 'resolve')!;
      const exports = Object.entries(env)
        .map(([k, v]) => `export ${k}='${v}'`)
        .join('\n');
      const script = [
        'export GITHUB_OUTPUT="$(mktemp)"',
        exports,
        `( ${'\n'}${resolve.run}${'\n'} )`,
        'status=$?',
        'echo "---OUTPUT---"',
        'cat "$GITHUB_OUTPUT"',
        'rm -f "$GITHUB_OUTPUT"',
        'echo "---STATUS---$status"',
      ].join('\n');
      const res = spawn!('bash', ['-s'], { input: script, encoding: 'utf8' });
      const stdout = String(res.stdout).replace(/\r\n/g, '\n');
      const [log = '', rest = ''] = stdout.split('---OUTPUT---\n');
      const [outText = '', statusText = ''] = rest.split('---STATUS---');
      const outputs = Object.fromEntries(
        outText
          .split('\n')
          .filter((l) => l.includes('='))
          .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
      );
      return { status: Number(statusText.trim()), outputs, log };
    }

    const base = { EVENT_NAME: 'push', REF_NAME: 'v0.4.0', REF_TYPE: 'tag', INPUT_REF: '', DRY_RUN: '', NEW_ADDON: '' };

    beforeAll(async () => {
      const cp = (await import(/* @vite-ignore */ 'node:child_process'.toString())) as { spawnSync: typeof spawn };
      spawn = cp.spawnSync;
      const probe = spawn!('bash', ['-s'], { input: 'x=ABC; echo "${x,,}"', encoding: 'utf8' });
      bashWorks = !probe.error && probe.status === 0 && String(probe.stdout).trim() === 'abc';
      if (!bashWorks) console.warn('bash (4+) not available: skipping the resolve script tests');
    });

    it('a tag push without the variable is a normal release (signing runs)', async () => {
      if (!bashWorks) return;
      for (const value of ['', 'false', '0']) {
        const r = await runResolve({ ...base, AMO_FIRST_SUBMISSION: value });
        expect(r.status, value).toBe(0);
        expect(r.outputs, value).toMatchObject({ publish: 'true', first_submission: 'false', tag: 'v0.4.0' });
        expect(r.log).not.toMatch(/First AMO submission/);
      }
    });

    it('a tag push with AMO_FIRST_SUBMISSION=true enables first-submission mode with a notice', async () => {
      if (!bashWorks) return;
      for (const value of ['true', 'TRUE', 'True']) {
        const r = await runResolve({ ...base, AMO_FIRST_SUBMISSION: value });
        expect(r.status, value).toBe(0);
        expect(r.outputs, value).toMatchObject({ publish: 'true', first_submission: 'true' });
        expect(r.log).toMatch(/::notice title=First AMO submission::.*signing job is skipped/);
        expect(r.log).toMatch(/Submit a New Add-on/);
        expect(r.log).toContain('AMO_FIRST_SUBMISSION');
      }
    });

    it('a dispatch with new_addon enables first-submission mode just like the variable', async () => {
      if (!bashWorks) return;
      const dispatch = { ...base, EVENT_NAME: 'workflow_dispatch', REF_NAME: 'main', REF_TYPE: 'branch', AMO_FIRST_SUBMISSION: '' };
      const on = await runResolve({ ...dispatch, NEW_ADDON: 'true', DRY_RUN: 'true' });
      expect(on.status).toBe(0);
      expect(on.outputs).toMatchObject({ publish: 'false', first_submission: 'true' });
      const off = await runResolve({ ...dispatch, NEW_ADDON: 'false', DRY_RUN: 'true' });
      expect(off.outputs).toMatchObject({ publish: 'false', first_submission: 'false' });
      const real = await runResolve({ ...dispatch, INPUT_REF: 'v0.4.0', NEW_ADDON: 'true', DRY_RUN: 'false' });
      expect(real.outputs).toMatchObject({ publish: 'true', first_submission: 'true' });
    });
  });

  it('documents AMO_FIRST_SUBMISSION in docs/DEVELOPMENT.md', async () => {
    const dev = await readSource('docs/DEVELOPMENT.md');
    expect(dev).toContain('AMO_FIRST_SUBMISSION');
  });

  it('checks the AMO credentials read-only on dispatch (check_amo) and before every real submission', async () => {
    const job = (await workflow('release.yml')).jobs['amo-credentials']!;
    expect(job.environment).toBe('amo');
    expect(job.permissions).toEqual({ contents: 'read' });
    expect(job.if).toContain("needs.build.outputs.publish == 'true'");
    expect(job.if).toContain("github.event_name == 'workflow_dispatch' && inputs.check_amo");

    const check = job.steps[0]!;
    expect(check.id).toBe('secrets');
    expect(Object.values(check.env ?? {})).toEqual([
      "${{ secrets.AMO_JWT_ISSUER != '' }}",
      "${{ secrets.AMO_JWT_SECRET != '' }}",
    ]);
    for (const s of job.steps.slice(1)) expect(s.if, s.name).toContain("steps.secrets.outputs.configured == 'true'");

    const run = job.steps.find((s) => s.id === 'check')!;
    expect(run.run).toContain('bun scripts/amo-check-credentials.ts');
    expect(run.env?.AMO_JWT_ISSUER).toBe('${{ secrets.AMO_JWT_ISSUER }}');
    expect(run.env?.AMO_JWT_SECRET).toBe('${{ secrets.AMO_JWT_SECRET }}');
    expect(run.env?.TARGET_VERSION).toBe('${{ needs.build.outputs.version }}');
    expect(run.env?.DRY_RUN).toBe("${{ needs.build.outputs.publish != 'true' }}");
    const withCreds = job.steps.filter((s) => JSON.stringify(s.env ?? {}).includes('secrets.AMO_JWT_SECRET'));
    expect(withCreds.map((s) => s.id)).toEqual(['secrets', 'check']);
    expect(job.env).toBeUndefined();
  });

  it('only publishes when the build job says so (tag pushes, or a non-dry-run dispatch of a tag)', async () => {
    const { jobs } = await workflow('release.yml');
    expect(jobs['github-release']?.if).toContain("needs.build.outputs.publish == 'true'");
    expect(jobs['amo-sign']?.if).toContain("needs.build.outputs.publish == 'true'");
    const resolve = jobs.build?.steps.find((s) => s.id === 'resolve');
    expect(resolve?.env?.DRY_RUN).toBe('${{ inputs.dry_run }}');
    expect(resolve?.run).toMatch(/EVENT_NAME.*push/);
    expect(jobs.build?.outputs?.publish).toBe('${{ steps.resolve.outputs.publish }}');
  });

  it('takes the tag from github.ref_name via env and verifies it with scripts/verify-tag.ts', async () => {
    const { jobs } = await workflow('release.yml');
    const resolve = jobs.build?.steps.find((s) => s.id === 'resolve');
    expect(resolve?.env?.REF_NAME).toBe('${{ github.ref_name }}');
    const all = jobs.build?.steps.map((s) => s.run ?? '').join('\n');
    expect(all).toMatch(/bun scripts\/verify-tag\.ts "\$RELEASE_TAG"/);
    expect(all).toMatch(/bun scripts\/release-notes\.ts/);
    for (const cmd of ['bun run test', 'bun run zip', 'bun run zip:firefox', 'bun run check:release']) {
      expect(all).toContain(cmd);
    }
  });

  it('uploads the three zips and the notes as artifacts', async () => {
    const up = (await workflow('release.yml')).jobs.build?.steps.find((s) =>
      s.uses?.startsWith('actions/upload-artifact@'),
    );
    const path = String(up?.with?.path);
    for (const kind of ['chrome', 'firefox', 'sources']) expect(path).toContain(`-${kind}.zip`);
    expect(path).toContain('release-notes.md');
    expect(up?.with?.['if-no-files-found']).toBe('error');
  });

  it('creates the GitHub Release idempotently with gh and contents: write', async () => {
    const job = (await workflow('release.yml')).jobs['github-release']!;
    expect(job.permissions).toEqual({ contents: 'write' });
    const all = job.steps.map((s) => s.run ?? '').join('\n');
    expect(all).toContain('gh release create "$TAG"');
    expect(all).toContain('--verify-tag');
    expect(all).toContain('--notes-file');
    expect(all).toContain('gh release upload "$TAG"');
    expect(all).toContain('--clobber');
  });

  it('signs in the amo environment with contents: write for attaching the .xpi', async () => {
    const job = (await workflow('release.yml')).jobs['amo-sign']!;
    expect(job.environment).toEqual('amo');
    expect(job.permissions).toEqual({ contents: 'write' });
  });

  it('skips AMO signing when the secrets are not configured, without printing them', async () => {
    const job = (await workflow('release.yml')).jobs['amo-sign']!;
    const check = job.steps[0]!;
    expect(check.id).toBe('secrets');
    expect(Object.values(check.env ?? {})).toEqual([
      "${{ secrets.AMO_JWT_ISSUER != '' }}",
      "${{ secrets.AMO_JWT_SECRET != '' }}",
    ]);
    for (const s of job.steps.slice(1)) expect(s.if, s.name).toContain("steps.secrets.outputs.configured == 'true'");
  });

  it('passes the AMO credentials only as WEB_EXT_API_KEY / WEB_EXT_API_SECRET to the sign step', async () => {
    const job = (await workflow('release.yml')).jobs['amo-sign']!;
    const withCreds = job.steps.filter((s) => JSON.stringify(s.env ?? {}).includes('secrets.AMO_JWT_SECRET'));
    expect(withCreds.map((s) => s.id)).toEqual(['secrets', 'sign']);
    const sign = job.steps.find((s) => s.id === 'sign')!;
    expect(sign.env?.WEB_EXT_API_KEY).toBe('${{ secrets.AMO_JWT_ISSUER }}');
    expect(sign.env?.WEB_EXT_API_SECRET).toBe('${{ secrets.AMO_JWT_SECRET }}');
    expect(job.env).toBeUndefined();
  });

  it('runs a version-pinned web-ext sign on Node 22 with existing flags only', async () => {
    const job = (await workflow('release.yml')).jobs['amo-sign']!;
    const node = job.steps.find((s) => s.uses?.startsWith('actions/setup-node@'));
    expect(String(node?.with?.['node-version'])).toBe('22');
    const sign = job.steps.find((s) => s.id === 'sign')!.run ?? '';
    expect(sign).toMatch(/npx --yes web-ext@\d+\.\d+\.\d+ sign/);
    // Every web-ext command is the pinned npx call (no global or unpinned web-ext).
    expect(sign).not.toMatch(/npx (--yes )?web-ext(?!@\d+\.\d+\.\d+ )/);
    expect(sign).not.toMatch(/^\s*web-ext\s/m);
    for (const flag of [
      '--channel unlisted',
      '--source-dir',
      '--artifacts-dir',
      '--upload-source-code',
      '--amo-metadata',
      '--approval-timeout',
      '--timeout',
      '--no-input',
    ]) {
      expect(sign, flag).toContain(flag);
    }
    for (const flag of WEB_EXT_FLAGS_THAT_DO_NOT_EXIST) expect(sign).not.toMatch(new RegExp(`${flag}\\b`));
  });

  it('builds the AMO metadata from the reviewer notes and the changelog notes', async () => {
    const all = (await workflow('release.yml')).jobs['amo-sign']!.steps.map((s) => s.run ?? '').join('\n');
    expect(all).toMatch(/bun scripts\/amo-metadata\.ts .*store\/amo-reviewer-notes\.txt/);
  });

  it('attaches the signed .xpi to the release and uploads it as an artifact', async () => {
    const job = (await workflow('release.yml')).jobs['amo-sign']!;
    const all = job.steps.map((s) => s.run ?? '').join('\n');
    expect(all).toMatch(/gh release upload "\$TAG" .*\.xpi.* --clobber/);
    expect(job.steps.some((s) => s.uses?.startsWith('actions/upload-artifact@'))).toBe(true);
  });
});

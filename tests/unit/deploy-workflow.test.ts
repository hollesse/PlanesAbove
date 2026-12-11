import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = resolve(__dirname, '../..');
const load = (f: string) => parse(readFileSync(resolve(root, f), 'utf8'));

describe('deploy workflow (ADR 0022)', () => {
  const wf = load('.github/workflows/deploy.yml');

  it('triggers on push to main', () => {
    expect(wf.on.push.branches).toEqual(['main']);
  });

  it('publishes only after the test and e2e jobs (a failing test publishes no image)', () => {
    expect(wf.jobs.publish.needs).toEqual(['test', 'e2e']);
    const steps = wf.jobs.test.steps.map((s: { run?: string }) => s.run).filter(Boolean);
    expect(steps).toEqual(['npm ci', 'npm run typecheck', 'npm test', 'npm run build', 'npm run build-storybook']);
    expect(wf.jobs.publish.permissions.packages).toBe('write');
  });

  it('makes e2e a blocking gate before publish (ADR 0022 amendment 2026-10-28), running alongside test', () => {
    expect(wf.jobs.e2e.needs).toBeUndefined(); // parallel to test; publish waits for both
    expect(wf.jobs.e2e['continue-on-error']).toBeUndefined();
    const runs = wf.jobs.e2e.steps.map((s: { run?: string }) => s.run).filter(Boolean);
    expect(runs).toContain('npm run e2e -- ${{ matrix.args }}');
    // WebKit is the required engine (ADR 0003). Every project runs completely: WebKit as a list and its inverse,
    // Chromium + editor as shards 1/2 and 2/2.
    const args = (wf.jobs.e2e.strategy.matrix.include as { args: string }[]).map((l) => l.args);
    const list = '--test-list tests/e2e/webkit-own-runner.txt';
    expect(args).toEqual([
      `--project=webkit ${list}`,
      `--project=webkit ${list.replace('--test-list', '--test-list-invert')}`,
      '--project=chromium --project=editor-chromium --shard=1/2',
      '--project=chromium --project=editor-chromium --shard=2/2',
    ]);
    expect(readFileSync(resolve(root, 'tests/e2e/webkit-own-runner.txt'), 'utf8')).toMatch(/^stories\.spec\.ts$/m);
  });

  it('ships the builds of the test job: dist and storybook-static replace the Dockerfiles\' build stage', () => {
    const steps = wf.jobs.publish.steps as { uses?: string; with?: Record<string, unknown> }[];
    const svc = steps.find((s) => s.uses?.startsWith('docker/build-push-action') && s.with?.context === '.' && !s.with?.file);
    const sb = steps.find((s) => s.with?.file === 'docker/storybook/Dockerfile');
    expect(svc?.with?.['build-contexts']).toBe('build=${{ runner.temp }}/service');
    expect(sb?.with?.['build-contexts']).toBe('build=${{ runner.temp }}/storybook');
    const dl = steps.filter((s) => s.uses?.startsWith('actions/download-artifact')).map((s) => s.with?.path);
    expect(dl).toEqual(['${{ runner.temp }}/service/app/dist', '${{ runner.temp }}/storybook/app/storybook-static']);
    // Both Dockerfiles copy from a stage named `build` at /app/...
    expect(readFileSync(resolve(root, 'Dockerfile'), 'utf8')).toMatch(/^COPY --from=build \/app\/dist /m);
    expect(readFileSync(resolve(root, 'docker/storybook/Dockerfile'), 'utf8')).toMatch(/^COPY --from=build \/app\/storybook-static /m);
  });

  it('pushes images only from main (a manual run on another branch is a dry run)', () => {
    expect(wf.jobs.publish.env.PUSH).toBe("${{ github.ref == 'refs/heads/main' }}");
    const steps = wf.jobs.publish.steps as { uses?: string; with?: Record<string, unknown>; if?: string }[];
    const builds = steps.filter((s) => s.uses?.startsWith('docker/build-push-action'));
    expect(builds.length).toBe(3);
    for (const b of builds) expect(b.with?.push).toBe("${{ env.PUSH == 'true' }}");
    expect(steps.find((s) => s.uses?.startsWith('docker/login-action'))?.if).toBe("env.PUSH == 'true'");
  });

  it('builds Piper only on a push-range change, force_tts or a missing image', () => {
    const steps = wf.jobs.publish.steps as { uses?: string; with?: Record<string, unknown>; id?: string; run?: string; if?: string }[];
    const checkout = steps.find((s) => s.uses?.startsWith('actions/checkout'));
    expect(checkout?.with?.['fetch-depth']).toBe(0);
    const decide = steps.find((s) => s.id === 'tts');
    expect(decide?.run).toContain('github.event.before');
    expect(decide?.run).toContain('github.sha');
    expect(decide?.run).toContain('docker/piper');
    expect(decide?.run).not.toContain('HEAD^');
    expect(decide?.run).toContain('force_tts');
    expect(decide?.run).toContain('docker manifest inspect');
    const build = steps.find((s) => s.uses?.startsWith('docker/build-push-action') && s.with?.context === 'docker/piper');
    expect(build?.if).toBe("steps.tts.outputs.build == 'true'");
  });

  it('passes GIT_SHA=github.sha as build-arg to the service image only', () => {
    const steps = wf.jobs.publish.steps as { uses?: string; with?: Record<string, unknown> }[];
    const svc = steps.find((s) => s.uses?.startsWith('docker/build-push-action') && s.with?.context === '.');
    const piper = steps.find((s) => s.uses?.startsWith('docker/build-push-action') && s.with?.context === 'docker/piper');
    expect(String(svc?.with?.['build-args'])).toContain('GIT_SHA=${{ github.sha }}');
    expect(piper?.with?.['build-args']).toBeUndefined();
  });

  it('Dockerfile declares ARG GIT_SHA and ENV GIT_SHA in the runtime stage', () => {
    const df = readFileSync(resolve(root, 'Dockerfile'), 'utf8');
    const runtime = df.slice(df.lastIndexOf('FROM '));
    expect(runtime).toMatch(/^ARG GIT_SHA/m);
    expect(runtime).toMatch(/^ENV GIT_SHA=\$GIT_SHA/m);
  });
});

describe('docker-compose.yml (ADR 0022)', () => {
  const c = load('docker-compose.yml');
  const label = 'com.centurylinklabs.watchtower.enable=true';

  it('hands the PLANESABOVE_* variables and secrets through (ADR 0030)', () => {
    const env = c.services.planesabove.environment;
    for (const k of ['PLANESABOVE_LAT', 'PLANESABOVE_LON', 'PLANESABOVE_PLACE']) expect(env[k]).toMatch(/^\$\{PLANESABOVE_[A-Z]+:\?/);
    for (const k of ['PLANESABOVE_RADIUS_KM', 'PLANESABOVE_SPEECH_ADAPTER', 'PLANESABOVE_SPEECH_ENDPOINT', 'PLANESABOVE_SPEECH_VOICE', 'PLANESABOVE_FLIGHTAWARE_ENABLED', 'PLANESABOVE_CONFIG_OVERRIDE', 'ELEVENLABS_API_KEY', 'FLIGHTAWARE_API_KEY', 'HEARTBEAT_URL']) expect(env).toHaveProperty(k);
    expect(env.PLANESABOVE_DATA_DIR).toBe('/data');
  });

  it('the Dockerfile ships the repo config.yaml and the ignore files let it through', () => {
    expect(readFileSync(resolve(root, 'Dockerfile'), 'utf8')).toMatch(/^COPY config\.yaml /m);
    expect(readFileSync(resolve(root, '.dockerignore'), 'utf8')).not.toMatch(/^config\.yaml$/m);
    expect(readFileSync(resolve(root, '.gitignore'), 'utf8')).not.toMatch(/^config\.yaml$/m);
  });

  it('points planesabove and tts at GHCR with the watchtower label', () => {
    expect(c.services.planesabove.image).toBe('ghcr.io/hollesse/planesabove:main');
    expect(c.services.tts.image).toBe('ghcr.io/hollesse/planesabove-tts:main');
    expect(c.services.planesabove.labels).toContain(label);
    expect(c.services.tts.labels).toContain(label);
    expect(c.services.planesabove.build).toBeDefined();
  });

  it('has a label-filtered watchtower with the docker socket', () => {
    const w = c.services.watchtower;
    expect(w.image).toContain('watchtower');
    expect(w.image).not.toContain('containrrr');
    expect(w.image).toMatch(/^nickfedor\/watchtower:\d+\.\d+\.\d+$/); // pinned, updated deliberately (e.g. Renovate), never :latest
    // Env, not `command:` - a UI import passed the command string as one argument (ADR 0025).
    expect(w.command).toBeUndefined();
    expect(w.environment).toEqual({ WATCHTOWER_LABEL_ENABLE: 'true', WATCHTOWER_CLEANUP: 'true', WATCHTOWER_POLL_INTERVAL: '60' });
    expect(w.volumes).toContain('/var/run/docker.sock:/var/run/docker.sock');
  });
});

describe('docker-compose.zimaos.yml (UI import on ZimaOS)', () => {
  const c = load('docker-compose.zimaos.yml');
  const label = 'com.centurylinklabs.watchtower.enable=true';
  const volumes = (Object.values(c.services) as { volumes?: string[] }[]).flatMap((s) => s.volumes ?? []);

  it('has no build, no profiles, no relative bind mount and no storybook', () => {
    for (const svc of Object.values(c.services) as Record<string, unknown>[]) {
      expect(svc.build).toBeUndefined();
      expect(svc.profiles).toBeUndefined();
    }
    expect(c.services.storybook).toBeUndefined();
    expect(volumes.length).toBeGreaterThan(0);
    for (const v of volumes) expect(v.split(':')[0].startsWith('/')).toBe(true);
  });

  it('runs planesabove and tts from GHCR with the watchtower label', () => {
    expect(c.services.planesabove.image).toBe('ghcr.io/hollesse/planesabove:main');
    expect(c.services.tts.image).toBe('ghcr.io/hollesse/planesabove-tts:main');
    expect(c.services.planesabove.labels).toContain(label);
    expect(c.services.tts.labels).toContain(label);
    const p = c.services.planesabove;
    expect(p.healthcheck).toBeDefined();
    expect(p.ports).toContain('8080:8080');
    // Layered config (ADR 0030): required location from the environment, secrets passed through, /config only for the optional override file.
    for (const k of ['PLANESABOVE_LAT', 'PLANESABOVE_LON', 'PLANESABOVE_PLACE']) expect(p.environment[k]).toMatch(/^\$\{PLANESABOVE_[A-Z]+:\?/);
    expect(p.environment.CONFIG_PATH).toBeUndefined();
    expect(p.environment.PLANESABOVE_DATA_DIR).toBe('/data');
    expect(p.environment.PLANESABOVE_SPEECH_ENDPOINT).toBe('http://tts:5000');
    for (const k of ['PLANESABOVE_FLIGHTAWARE_ENABLED', 'PLANESABOVE_CONFIG_OVERRIDE', 'ELEVENLABS_API_KEY', 'FLIGHTAWARE_API_KEY', 'HEARTBEAT_URL']) expect(p.environment).toHaveProperty(k);
    expect(p.environment.TZ).toBeDefined();
  });

  it('uses the maintained watchtower fork, not containrrr', () => {
    const w = c.services.watchtower;
    expect(w.image).toMatch(/^nickfedor\/watchtower:\d+\.\d+\.\d+$/); // pinned, updated deliberately (e.g. Renovate), never :latest
    // Env, not `command:` - a UI import passed the command string as one argument (ADR 0025).
    expect(w.command).toBeUndefined();
    expect(w.environment).toEqual({ WATCHTOWER_LABEL_ENABLE: 'true', WATCHTOWER_CLEANUP: 'true', WATCHTOWER_POLL_INTERVAL: '60' });
    expect(w.volumes).toContain('/var/run/docker.sock:/var/run/docker.sock');
  });
});

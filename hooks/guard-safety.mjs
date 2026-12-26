// PreToolUse(Bash|Read|Edit|Write|Grep): crew agents may not read secrets, publish, delete dangerously or sign
// their own proof. Every other session and agent is left alone.
// It stops mistakes, not an attacker: a script that reads .env is not seen. Real isolation is Claude Code's sandbox.
import fs from 'node:fs';
import path from 'node:path';
import { TEMPLATE, deletesPath, discardsWork, dropsData, findEnvFile, globPattern, hasFlag, inTemp, isSecret, resolvePath } from './guard-paths.mjs';
import { programsIn, skipOptions } from './guard-shell-unwrap.mjs';

const own = (args, withValue) => args.slice(skipOptions(args, withValue));
const set = (words) => new Set(words.split(' '));

// ---- Secrets
/** A path can sit inside a word: --file=.env, @.env, HEAD:.env, a:b. Words with spaces are text, not a list of paths. */
const holdsSecret = (word, cwd, zones) => [word, ...(/\s/.test(word) ? [] : word.split(/[=:@,{}]/).slice(1))].some((piece) => isSecret(piece, cwd, zones));

/** Programs that show or pass on names and text, never a file's content. */
const NAMES_ONLY = set('ls test [ [[ echo printf stat find fd basename dirname realpath readlink file which type mkdir chmod wc read trap export local declare readonly');
const GIT_CONTENT = set('show diff cat-file add blame checkout restore mv archive');
/** Programs whose first own word is a pattern or a script, with their options that take a value. */
const PATTERN_FIRST = {
  grep: '-A -B -C -m --color', egrep: '-A -B -C -m', fgrep: '-A -B -C -m', zgrep: '-A -B -C -m', ag: '-A -B -C -m -G',
  rg: '-A -B -C -m -t -T -r --type', sed: '', awk: '-F -v', gawk: '-F -v', jq: '--indent', yq: '', perl: '',
};
/** Options whose value is a pattern, a message, or a file the program loads without showing it. */
const SAFE_VALUE = /^(--env-file(-if-exists)?|--exclude(-dir)?|--ignore(-pattern|-path)?|-e|--regexp|--title|--body|--message|--notes|--description|-m)$/;
const INTERPRETER = /^(node|deno|bun|tsx|ts-node|python[\d.]*|ruby|perl|php|osascript)$/;
const CODE = /^(-e|-p|-pe|-c|--eval|--print)$/;

/** The words of a command that name files it may read. */
function fileWords({ name, args }) {
  if (NAMES_ONLY.has(name)) return [];
  let words = args, patternSeen = !Object.hasOwn(PATTERN_FIRST, name);
  if (name === 'git') {
    const at = skipOptions(args, '-C -c --git-dir --work-tree');
    words = args.slice(at + 1);
    if (args[at] === 'grep') return fileWords({ name: 'grep', args: words });
    if (!GIT_CONTENT.has(args[at]) && !(args[at] === 'log' && words.some((w) => /^(-p|-u|--patch|-L.*)$/.test(w)))) return [];
  }
  const takes = set(PATTERN_FIRST[name] ?? '');
  const files = [];
  for (let i = 0, excluding = false; i < words.length; i++) {
    const w = words[i], [option] = w.split('=');
    if (name === 'zip' && w.startsWith('-')) excluding = w === '-x'; // zip -x a b c
    if (excluding) continue;
    if (SAFE_VALUE.test(option) || (name === 'gh' && /^-[bt]$/.test(option)) || (INTERPRETER.test(name) && CODE.test(option))) {
      if (option === '-e' || option === '--regexp') patternSeen = true;
      if (option === w) i++;
    } else if (/^--arg(json)?$/.test(w)) i += 2;
    else if (/^--(rawfile|slurpfile)$/.test(w)) { files.push(words[i + 2] ?? ''); i += 2; }
    else if (/^(-g|--i?glob|--include)$/.test(w)) files.push(`--glob=${words[++i] ?? ''}`);
    else if (takes.has(w)) i++;
    else if (w.startsWith('-') || patternSeen) files.push(w);
    else patternSeen = w !== '';
  }
  return files;
}

/** The real .env a recursive search would print lines of. rg skips hidden files unless told otherwise. */
function searchedEnv(p, zones) {
  const { name, args, cwd } = p, rg = name === 'rg';
  const hidden = args.includes('--hidden') || args.includes('-.') || args.join('').match(/-(uu+|u-+u)/);
  if (rg ? !hidden : !(/^[efz]?grep$/.test(name) && hasFlag(args, 'rR', '--recursive'))) return undefined;
  if (hasFlag(args, 'lqc') || args.some((a) => /^(--files.*|--count|--quiet|-L|-t.*|--type.*)$/.test(a))) return undefined;
  const values = (option) => args.flatMap((a, i) => (option.test(a) ? [args[i + 1] ?? ''] : option.test(a.split('=')[0]) ? [a.slice(a.indexOf('=') + 1)] : []));
  const globs = values(/^(-g|--i?glob)$/);
  const pattern = (g) => globPattern(path.basename(g.replace(/^!/, '').replace(/(\/\*+|\/)$/, '')));
  const excluded = [...values(/^--exclude(-dir)?$/), ...globs.filter((g) => g.startsWith('!'))].map(pattern);
  const included = [...values(/^--include$/), ...globs.filter((g) => !g.startsWith('!'))].map(pattern);
  const skipDir = (f) => excluded.some((r) => r.test(f));
  const skipFile = (f) => skipDir(f) || (included.length > 0 && !included.some((r) => r.test(f)));
  const targets = fileWords(p).filter((w) => !w.startsWith('-'));
  return (targets.length ? targets : ['.']).map((t) => findEnvFile(t, cwd, zones, { skipFile, skipDir })).find(Boolean);
}

function secretFile(p, zones) {
  const files = p.args.filter((a) => !a.startsWith('-'));
  if (p.name === 'cp' && files.length === 2 && TEMPLATE.test(files[0]) && /^\.env($|\.)/i.test(path.basename(files[1])) && !p.redirects.length) {
    const isNew = hasFlag(p.args, 'n', '--no-clobber') || (p.cwd && !fs.existsSync(resolvePath(files[1], p.cwd)));
    return isNew ? null : { what: `copying over ${path.basename(files[1])}, which may hold real values`, fix: 'cp -n, which keeps an existing file' };
  }
  const word = [...fileWords(p), ...p.redirects.map((r) => r.target)].find((w) => holdsSecret(w, p.cwd, zones));
  if (word) return `the secret file ${path.basename(word)}`;
  const env = searchedEnv(p, zones);
  return env && { what: `a search that would print lines of ${path.basename(env)}`, fix: p.name === 'rg' ? "-g '!.env*'" : "--exclude='.env*'" };
}

// ---- Publishing
const VERB = /^([\w.-]+:)*(deploy|publish|submit|codepush|code-push)(:[\w:.-]+)?$/;
const SCRIPT = /^((deploy|release|publish|codepush|code-push)([:_-].*)?|(?!test|check|lint|build|verify|dry)[\w:-]+[:_-](deploy|publish|submit|codepush))$/;
const HARMLESS = /dry|check|notes|changelog|status|verify/;
/** After one of these, `deploy` is only a name: `kubectl get deploy`, `npm install deploy`, `vitest run deploy`. */
const LOOKING = /^(get|list|ls|view|show|describe|logs?|status|diff|help|test|lint|check|build|install|i|ci|add|remove|why|info|explain|edit|format|dev)$/;
const NOT_PUBLISHERS = set('cat head tail less more bat open vim vi nano code diff cmp cp mv rm ln touch tee rsync scp tar zip unzip du sort uniq tree source . '
  + 'jest vitest pytest mocha playwright cypress eslint prettier biome tsc ruff black brew apt apt-get pip pip3 man pgrep pkill git gh kubectl docker npm pnpm yarn bun vercel');
const publishVerb = (name, words) => {
  const at = words.findIndex((w) => VERB.test(w) && !HARMLESS.test(w));
  return at >= 0 && !/^(get|list|describe)\b/.test(words[at + 1]) && !NAMES_ONLY.has(name) && !NOT_PUBLISHERS.has(name) && !Object.hasOwn(PATTERN_FIRST, name) && !words.slice(0, at).some((w) => LOOKING.test(w));
};
const sub = (withValue, pattern) => (args) => pattern.test(own(args, withValue).slice(0, 3).join(' '));

/** `npm run deploy`, `yarn release`, `npm publish`, `pnpm changeset publish`. */
const packageRunner = (name) => (args) => {
  let words = own(args, '-C --prefix --filter -F -w --workspace --cwd');
  if (words[0] === 'workspace') words = words.slice(2);
  if (words[0] === 'npm') words = words.slice(1);
  if (words[0] === 'run' || words[0] === 'run-script') words = own(words.slice(1), '-w --workspace --filter');
  if (SCRIPT.test(words[0]) && !HARMLESS.test(words[0])) return true;
  return name !== 'npm' && !LOOKING.test(words[0]) && isPublish(words[0], words.slice(1));
};
const PUBLISH = {
  git: sub('-C -c --git-dir --work-tree', /^(push|subtree push)\b/),
  npm: packageRunner('npm'), pnpm: packageRunner('pnpm'), yarn: packageRunner('yarn'), bun: packageRunner('bun'),
  gh: sub('-R --repo', /^(release (create|upload|edit|delete)|pr merge|repo delete|workflow run \S*(deploy|release|publish))\b/),
  vercel: (args) => /^(|deploy|promote|rollback|[./].*)$/.test(own(args, '--cwd --scope -S --token -t -A')[0] ?? '') && !args.some((a) => /^(-v|--version)$/.test(a)),
  fly: sub('-a -c', /^launch\b/), flyctl: sub('-a -c', /^launch\b/), railway: sub('', /^up\b/), sls: sub('', /^remove\b/), serverless: sub('', /^remove\b/),
  terraform: sub('', /^(apply|destroy)\b/), tofu: sub('', /^(apply|destroy)\b/), pulumi: sub('', /^(up|destroy)\b/), cdk: sub('', /^destroy\b/),
  kubectl: sub('-n --namespace --context --kubeconfig', /^(apply|delete)\b/),
  helm: sub('-n --namespace --kube-context --kubeconfig', /^(upgrade|install|uninstall|delete|rollback|push)\b/),
  docker: (args) => sub('--context -H', /^(push|(image|compose|manifest) push)\b/)(args) || (args.includes('build') && args.includes('--push')),
  gem: sub('', /^push\b/), twine: sub('', /^upload\b/), supabase: sub('', /^db push\b/), nx: sub('', /^release\b/),
  eas: (args) => args[0] === 'update' || args.includes('--auto-submit'), fastlane: sub('', /\b(release|beta|pilot|deliver|supply|testflight)\b/),
  turbo: (args) => args.some((a) => VERB.test(a)), 'semantic-release': () => true, 'release-it': () => true, np: () => true,
};
function isPublish(name = '', args) {
  if (args.some((a) => a === '--help' || a === '-h') || (name === 'make' && args.includes('-n'))) return false;
  // `npm run deploy --dry-run` keeps the flag to itself and runs the script: only what follows -- reaches it.
  const seen = name === 'npm' && /^run/.test(own(args, '--prefix -w')[0]) ? args.slice(args.includes('--') ? args.indexOf('--') : args.length) : args;
  if (seen.some((a) => /^--dry(-run)?(=(?!none|false)|$)/.test(a))) return false;
  const runsScript = INTERPRETER.test(name) && !args.some((a) => /^(--test|--check|-c|-e|-m)$/.test(a));
  if (/^(deploy|publish)(\.\w+)?$/.test(runsScript ? path.basename(own(args, '-r --import --require')[0] ?? '') : name)) return true;
  if (Object.hasOwn(PUBLISH, name) && PUBLISH[name](args)) return true;
  const words = own(args, '-o --out --outDir --out-dir --outdir --dir --name --filter -p --project').slice(0, 3);
  const end = words.findIndex((w) => w.startsWith('-'));
  return publishVerb(name, end < 0 ? words : words.slice(0, end));
}
const publishes = ({ name, args }) => isPublish(name, args) && `publishing with ${name} ${own(args, '-C -c -n --prefix --filter').slice(0, 2).join(' ')}`.trimEnd();

// ---- Own proof
const PROOF = /(^|\/)(preflight\.json|verify\.json|\.claude\/settings[^/]*\.json)$/;
const isProof = (p, cwd, zones) => PROOF.test(resolvePath(p, cwd)) && !inTemp(resolvePath(p, cwd), zones);
function writesProof({ name, args, cwd, redirects }, zones) {
  const files = args.filter((a) => !a.startsWith('-'));
  const last = files.at(-1) ?? '';
  let written = redirects.filter((r) => r.op.includes('>')).map((r) => r.target);
  if (name === 'tee' || name === 'touch' || (/^(sed|perl)$/.test(name) && args.some((a) => /^-\w*i/.test(a)))) written = files;
  if (/^(cp|mv|ln|install|rsync)$/.test(name)) written = [last, ...files.slice(0, -1).map((f) => path.join(last, path.basename(f)))];
  const file = written.find((f) => isProof(f, cwd, zones));
  if (file && !path.isAbsolute(file) && (!cwd || file.startsWith('\0'))) return { what: `writing ${path.basename(file)} in a folder only the shell knows`, fix: 'its full path, if it is a fixture in a temp folder' };
  if (file) return `writing ${path.basename(file)}`;
  const runsScript = name === 'node' && !args.some((a) => /^(--test|--check|-c|-e|--eval|-p)$/.test(a));
  const [script = '', plan] = runsScript ? own(args, '-r --import --require') : [name, args[0]];
  const tool = path.basename(script).match(/^crew-(close|verify)(?=\.\w+$|$)/)?.[0];
  return tool && !(plan && inTemp(resolvePath(plan, cwd), zones)) ? `running ${tool}` : null; // a plan in a temp folder is a fixture
}

const RULES = [['secret-file', secretFile], ['publish', publishes], ['delete-path', deletesPath], ['git-discard', discardsWork],
  ['drop-data', dropsData], ['own-proof', writesProof]];

/** What must not happen: { rule, program, what, fix? }, or null when the call is fine. Throws when a crew call cannot be read. */
export function judge(input) {
  if (typeof input?.agent_type !== 'string' || !input.agent_type.startsWith('crew:')) return null;
  const { tool_name: tool, cwd = process.cwd(), tool_input: given } = input;
  const zones = { cwd };
  if (tool === 'Bash') {
    if (typeof given?.command !== 'string') throw new Error('no command');
    for (const program of programsIn(given.command, cwd)) {
      for (const [rule, check] of RULES) {
        const hit = check(program, zones);
        if (hit) return { rule, program: program.name || 'redirect', ...(typeof hit === 'string' ? { what: hit } : hit) };
      }
    }
    return null;
  }
  const file = given?.file_path ?? given?.path;
  const asked = [file, tool === 'Grep' ? given?.glob : null].filter((p) => typeof p === 'string');
  const secret = asked.find((p) => isSecret(p, cwd, zones));
  if (secret) return { rule: 'secret-file', program: tool, what: `the secret file ${path.basename(secret)}` };
  if ((tool === 'Write' || tool === 'Edit') && isProof(file ?? '', cwd, zones)) return { rule: 'own-proof', program: tool, what: `writing ${path.basename(file)}` };
  return null;
}

function main() {
  const raw = fs.readFileSync(0, 'utf8');
  try {
    const hit = judge(JSON.parse(raw));
    if (!hit) return;
    const next = hit.fix ? `Run it again with ${hit.fix}.` : 'Do not work around it: report it; the main session does this when the user asked.';
    process.stdout.write(JSON.stringify({ hookSpecificOutput: {
      hookEventName: 'PreToolUse', permissionDecision: 'deny',
      permissionDecisionReason: `Crew agents may not do this: ${hit.what.replaceAll('\0', '$...')}. ${next}`,
    } }));
  } catch (e) {
    // Whose call was it? Inside JSON text every quote is escaped, so this key with bare quotes can only be the real field.
    if (!/"agent_type"\s*:\s*"crew:/.test(raw)) return;
    process.stderr.write(`The crew safety guard could not read this call (${e.message}), so it was stopped. Try a simpler command, or report it. The user can turn the guard off with CREW_SAFETY_GUARD=off.\n`);
    process.exitCode = 2;
  }
}
if (path.basename(process.argv[1] ?? '') === 'guard-safety.mjs') main();

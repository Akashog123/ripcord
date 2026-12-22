import { appendFileSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, win32 } from 'node:path';

/** @typedef {{root: string, edit: string[], log: string, programs?: string[], shell: 'cmd' | 'posix'}} Policy */
const readTools = new Set(['read', 'read_file', 'read_slice', 'grep', 'glob', 'list_dir', 'ls', 'search', 'definition_search', 'repo_map', 'code_body_search', 'decl_search', 'symbol_at', 'reference_search', 'symbol_overview', 'caller_trace', 'callee_trace', 'symbol_outline', 'type_hierarchy', 'doc_context', 'doc_reference_candidates', 'diff_context', 'read_tool_output', 'task_output', 'task_list']);
const pathKeys = new Set(['path', 'paths', 'file', 'files', 'filepath', 'filepaths', 'filename', 'filenames', 'directory', 'directories', 'folder', 'folders', 'cwd', 'workdir', 'root', 'destination', 'source', 'dest', 'oldpath', 'newpath', 'movepath', 'moveto', 'from', 'to']);
const commands = 'git show/diff/log/blame/status/grep/ls-files, rg, node --test <files>, node <listed eslint.js> <files>';
const expansionReason = 'The shell would expand this. Put a search pattern in single quotes.';
const syntaxReason = 'This command is not on the list. Use double quotes, and HEAD~1 instead of HEAD^.';

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function object(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
/** @param {string} path @param {string} root */
function normal(path, root) {
  const windows = /^[a-z]:[/\\]/i.test(root);
  const api = windows ? win32 : { resolve, relative, isAbsolute };
  const value = api.resolve(root, path).replaceAll('\\', '/');
  return windows || process.platform === 'win32' ? value.toLowerCase() : value;
}
/** @param {string} path @param {string} root */
function inside(path, root) {
  const base = normal(root, root).replace(/\/$/u, '');
  const target = normal(path, root);
  return target === base || target.startsWith(`${base}/`);
}
/** @param {string} path @returns {string} */
function physical(path) {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : resolve(physical(parent), relative(parent, path));
}
/** @param {string} value */
function hiddenResult(value) {
  const path = value.replace(/:\([^)]*\)/gu, ':');
  return /(?<![\w-])ripcord(?:[/\\]|$)/iu.test(path);
}
/** @param {unknown} path @param {Policy} policy @param {boolean} writing */
function checkedPath(path, policy, writing) {
  if (typeof path !== 'string' || !path || /[\0\r\n]/u.test(path) || /^[a-z]:(?![/\\])/iu.test(path)) return false;
  if (win32.isAbsolute(path) && !isAbsolute(path) && !/^[a-z]:/i.test(policy.root)) return false;
  if (!inside(path, policy.root)) return false;
  const below = normal(path, policy.root).slice(normal(policy.root, policy.root).replace(/\/$/u, '').length + 1);
  if (hiddenResult(below)) return false;
  if (process.platform === 'win32' || !/^[a-z]:/i.test(policy.root)) {
    const absolute = resolve(policy.root, path);
    if (!inside(physical(absolute), physical(policy.root))) return false;
    if (writing && normal(physical(absolute), policy.root) !== normal(absolute, policy.root)) return false;
  }
  return !writing || policy.edit.some(entry => normal(entry, policy.root) === normal(path, policy.root));
}
/** @param {string} text */
function patchPaths(text) {
  /** @type {string[]} */
  const result = [];
  for (const line of text.split(/\r?\n/u)) {
    const match = /^(?:\*\*\* (?:Update|Add|Delete) File: |\*\*\* Move to: |(?:---|\+\+\+) |rename (?:from|to) )(.+)$/u.exec(line);
    if (!match?.[1]) continue;
    let path = match[1].split('\t')[0] ?? '';
    if (path === '/dev/null') continue;
    if (/^(?:---|\+\+\+) /u.test(line)) path = path.replace(/^[ab]\//u, '');
    result.push(path);
  }
  return result.length ? result : ['\0'];
}
/** @param {unknown} value @param {string} key @returns {string[]} */
function pathsIn(value, key = '') {
  if (typeof value === 'string') {
    if (/patch|diff/i.test(key) || value.startsWith('*** Begin Patch')) return patchPaths(value);
    return pathKeys.has(key.replaceAll('_', '').toLowerCase()) ? [value] : [];
  }
  if (Array.isArray(value)) return value.flatMap((/** @type {unknown} */ entry) => pathsIn(entry, key));
  if (object(value)) return Object.entries(value).flatMap(([name, entry]) => pathsIn(entry, name));
  return pathKeys.has(key.replaceAll('_', '').toLowerCase()) ? ['\0'] : [];
}
/** @typedef {{quote: string, token: string, args: string[], escaped: boolean, started: boolean, expanded: boolean}} Scan */
/** @param {Scan} state */
function finishWord(state) {
  if (state.started) state.args.push(state.token);
  state.token = '';
  state.started = false;
}
/** @param {Scan} state @param {string} char */
function quoted(state, char) {
  if (state.escaped) {
    state.token += char === '"' || char === '\\' ? char : `\\${char}`;
    state.escaped = false;
  }
  else if (char === state.quote) state.quote = '';
  else if (char === '\\' && state.quote === '"') state.escaped = true;
  else state.token += char;
}
/** @param {Scan} state @param {string} char */
function expands(state, char) {
  return '*?[{'.includes(char) || char === '~' && (!state.started || /[=:]$/u.test(state.token));
}
/** @param {Scan} state @param {string} char @param {boolean} cmd */
function scan(state, char, cmd) {
  if (state.quote) {
    if (!cmd) quoted(state, char);
    else if (char === '"') state.quote = '';
    else state.token += char;
    return '';
  }
  if (!cmd && expands(state, char)) state.expanded = true;
  if (';|&<>(){}'.includes(char) || (cmd ? char === '^' : char === '\\')) return syntaxReason;
  if (char === ' ' || char === '\t') { finishWord(state); return ''; }
  state.started = true;
  if (char === '"' || char === "'") state.quote = char;
  else state.token += char;
  return '';
}
/** @param {unknown} command @param {boolean} cmd */
function words(command, cmd) {
  const invalid = { args: [], reason: syntaxReason, expanded: false };
  if (typeof command !== 'string' || /[$`\0%!]|[^\S \t]/u.test(command)) return invalid;
  if (cmd && (command.includes("'") || /\\"|[^ \t]""|""[^ \t]/u.test(command))) return invalid;
  /** @type {Scan} */
  const state = { quote: '', token: '', args: [], escaped: false, started: false, expanded: false };
  for (const char of command) {
    const reason = scan(state, char, cmd);
    if (reason) return { args: [], reason: state.expanded ? expansionReason : reason, expanded: state.expanded };
  }
  if (state.quote || state.escaped) return invalid;
  finishWord(state);
  return state.args.includes('') ? invalid : { args: state.args, reason: '', expanded: state.expanded };
}
/** @param {string[]} args @param {Policy} policy */
function nodeAllowed(args, policy, workdir = policy.root) {
  const program = args[1] ?? '';
  if (args.length < 3) return false;
  const tests = program === '--test';
  const listed = (policy.programs ?? []).some(path => normal(path, policy.root) === normal(program, workdir));
  if (!tests && !(listed && basename(program.replaceAll('\\', '/')) === 'eslint.js')) return false;
  return args.slice(2).every(path => !path.startsWith('-') && !/[*?{}]/u.test(path) && literalPathAllowed(path, policy, workdir));
}
/** @param {string} path @param {Policy} policy @param {string} workdir */
function literalPathAllowed(path, policy, workdir) {
  if (/^[a-z]:(?![/\\])/iu.test(path)) return false;
  const absolute = isAbsolute(path) || win32.isAbsolute(path) ? path : normal(path, workdir);
  return checkedPath(absolute, policy, false);
}
/** @param {string} arg @param {Policy} policy @param {string} workdir @param {boolean} [option] */
function argumentAllowed(arg, policy, workdir = policy.root, option = true) {
  if (!option) return literalPathAllowed(arg, policy, workdir);
  let value = arg.startsWith('-') && arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : arg;
  if (/^-f[^-]/u.test(value)) value = value.slice(2);
  if (/^[a-z]:(?![/\\])/iu.test(value)) return false;
  const pathLike = /(?:^|[/\\])\.\.(?:[/\\]|$)/u.test(value) || isAbsolute(value) || win32.isAbsolute(value);
  const absolute = isAbsolute(value) || win32.isAbsolute(value) ? value : normal(value, workdir);
  return !pathLike || checkedPath(absolute, policy, false);
}
/** @typedef {{short: string, takes: string, optional?: string, long: string, numeric?: boolean}} Flags */
const history = 'stat name-only name-status oneline no-patch format? pretty? follow reverse max-count: unified? word-diff? ignore-all-space function-context grep: author: since: until: date: no-color color?';
/** @type {Record<string, Flags>} */
const gitFlags = {
  show: { short: 'psnUSGLMCw', takes: 'nSGL', optional: 'UMC', long: history, numeric: true },
  log: { short: 'psnUSGLMCw', takes: 'nSGL', optional: 'UMC', long: history, numeric: true },
  diff: { short: 'psUnlMCwb', takes: 'l', optional: 'UMC', long: `${history} cached staged numstat summary check` },
  blame: { short: 'nsLMCwpltefb', takes: 'L', optional: 'MC', long: 'porcelain line-porcelain show-stats root ignore-rev: ignore-revs-file:' },
  status: { short: 'sbzu', takes: '', optional: 'u', long: 'porcelain? short branch untracked-files? ignored? show-stash' },
  grep: { short: 'nlciwFEeABCvhHINzZqoPWf', takes: 'eABCf', long: 'all-match count files-with-matches files-without-match fixed-strings extended-regexp ignore-case line-number word-regexp invert-match heading break full-name cached untracked exclude-standard max-count: after-context: before-context: context: regexp: file:' },
  'ls-files': { short: 'cdmoisuktvz', takes: '', long: 'cached deleted modified others ignored stage unmerged killed directory no-empty-directory exclude-standard full-name' },
};
/** @type {Flags} */
const rgFlags = { short: 'nlciwFeg tABCsSvoqHhINUPzamf'.replaceAll(' ', ''), takes: 'eg tABCmf'.replaceAll(' ', ''),
  long: 'stat count files-with-matches files-without-match files glob: type: after-context: before-context: context: hidden fixed-strings ignore-case case-sensitive smart-case line-number no-line-number max-count: sort: sortr: regexp: file: word-regexp invert-match only-matching quiet heading no-heading color: colors: multiline pcre2 text' };

/** @param {string} arg @param {Flags} flags @returns {{error?: string, consume?: boolean, value?: string}} */
function longFlag(arg, flags) {
  const [name = ''] = arg.slice(2).split('=');
  const definition = flags.long.split(' ').find(value => value.replace(/[:?]$/u, '') === name);
  if (!definition || (arg.includes('=') && !/[:?]$/u.test(definition))) return { error: `--${name}` };
  return { consume: definition.endsWith(':') && !arg.includes('='), value: arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : undefined };
}
/** @param {string} arg @param {Flags} flags @returns {{error?: string, consume?: boolean, value?: string}} */
function shortFlag(arg, flags) {
  if (flags.numeric && /^-\d+$/u.test(arg)) return {};
  for (let index = 1; index < arg.length; index++) {
    const char = arg[index] ?? '';
    if (!flags.short.includes(char)) return { error: `-${char}` };
    if (flags.takes.includes(char)) return { consume: index === arg.length - 1, value: arg.slice(index + 1) };
    if (flags.optional?.includes(char) && /^\d+$/u.test(arg.slice(index + 1))) return {};
  }
  return {};
}
/** @param {string | undefined} value */
function optionValue(value) { return value !== undefined && !value.startsWith('-'); }
/** @param {string[]} args @param {Flags} flags @param {Policy} policy @param {string} workdir */
function optionError(args, flags, policy, workdir) {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (arg === '--') break;
    if (!arg.startsWith('-') || arg === '-') continue;
    const result = arg.startsWith('--') ? longFlag(arg, flags) : shortFlag(arg, flags);
    if (result.error) return `This option is not on the list: ${result.error}. Use a listed read-only option.`;
    if (result.value && !argumentAllowed(result.value, policy, workdir, false)) return 'This option path is outside the repository. Use paths inside the repository.';
    if (result.consume && !optionValue(args[++index])) return `This option needs a value: ${arg}. Supply a value that does not start with a dash.`;
  }
  return '';
}
/** @param {string[]} args @param {Policy} policy @param {string} workdir */
function argumentsAllowed(args, policy, workdir) {
  const separator = args.indexOf('--');
  return args.every((arg, index) => argumentAllowed(arg, policy, workdir, separator === -1 || index <= separator));
}
/** @param {Record<string, unknown>} input @param {Policy} policy */
function shellFields(input, policy) {
  const known = new Set(['command', 'description', 'cwd', 'workdir', 'yield_time_ms', 'run_in_background', 'sandbox_permissions', 'sandbox_write_paths', 'justification']);
  const unknown = Object.keys(input).find(key => !known.has(key));
  if (unknown) return `This shell key is not on the list: ${unknown}. Use only supported shell fields.`;
  if (input.sandbox_permissions != null && input.sandbox_permissions !== 'use_default') return 'Sandbox permissions are not on the list. Use use_default.';
  const paths = input.sandbox_write_paths;
  if (paths != null && (!Array.isArray(paths) || paths.length !== 0)) return 'Sandbox write paths are not on the list. Leave them empty.';
  if ([input.cwd, input.workdir].some(path => path != null && !checkedPath(path, policy, false))) return 'The workdir is outside the repository. Use a folder inside the repository.';
  return '';
}
/** @param {Record<string, unknown>} input @param {Policy} policy */
function shellReason(input, policy) {
  const fields = shellFields(input, policy);
  if (fields) return fields;
  const parsed = words(input.command, policy.shell === 'cmd');
  if (parsed.reason) return parsed.reason;
  const args = parsed.args;
  const directory = input.workdir ?? input.cwd;
  const workdir = normal(typeof directory === 'string' ? directory : policy.root, policy.root);
  if (!args.length) return syntaxReason;
  const reason = commandReason(args, policy, workdir);
  return reason || (parsed.expanded ? expansionReason : '');
}
/** @param {string[]} args @param {Policy} policy @param {string} workdir */
function commandReason(args, policy, workdir) {
  if (args.some(arg => !isAbsolute(arg) && !win32.isAbsolute(arg) && hiddenResult(arg))) return 'Hidden result references are not on the list. Use the target source files.';
  if (args[0] === 'node' && nodeAllowed(args, policy, workdir)) return '';
  const subcommand = args[1] ?? '';
  const flags = args[0] === 'rg' ? rgFlags : gitFlags[subcommand];
  if (!flags || !['git', 'rg'].includes(args[0] ?? '')) return `This command is not on the list. These work: ${commands}.`;
  if (args[0] === 'git' && args.some(arg => !isAbsolute(arg) && !win32.isAbsolute(arg) && /:\/|\^\{\//u.test(arg))) return 'Revision searches are not on the list. Use an explicit commit or HEAD~1.';
  const error = optionError(args.slice(args[0] === 'git' ? 2 : 1), flags, policy, workdir);
  if (error) return error;
  return argumentsAllowed(args, policy, workdir) ? '' : 'This path is outside the repository. Use paths inside the repository.';
}
/** @param {string} tool @param {unknown} input @param {Policy} policy @param {number} depth */
function decide(tool, input, policy, depth = 0) {
  if (!object(input)) return 'The tool input is malformed. Provide an object with paths or a command.';
  if (tool === 'invoke_deferred_tool') {
    if (depth >= 4 || typeof input.name !== 'string') return 'The deferred tool name is missing or nested too deeply.';
    return decide(input.name, input.arguments, policy, depth + 1);
  }
  const name = tool.toLowerCase().split(/[.:]/u).at(-1) ?? '';
  const paths = pathsIn(input);
  if (name === 'glob' && input.pattern !== undefined) paths.push(...pathsIn(input.pattern, 'path'));
  if (/edit|write|patch/u.test(name)) {
    return paths.length > 0 && paths.every(path => checkedPath(path, policy, true)) ? '' :
      `This file is not on the list. You may edit: ${policy.edit.join(', ')}.`;
  }
  if (/shell|bash|powershell/u.test(name)) {
    return shellReason(input, policy);
  }
  if (!readTools.has(name)) return `This tool is not on the list: ${name}. Use file, search, diff or task status tools instead.`;
  return paths.every(path => checkedPath(path, policy, false)) ? '' : `This path is outside the repository. Read paths must stay inside ${policy.root}.`;
}
/** @param {unknown} value @returns {value is string[]} */
function strings(value) { return Array.isArray(value) && value.every((/** @type {unknown} */ entry) => typeof entry === 'string'); }
/** @param {unknown} value @returns {value is Policy} */
function validPolicy(value) {
  return object(value) && typeof value.root === 'string' && (isAbsolute(value.root) || win32.isAbsolute(value.root)) &&
    strings(value.edit) && typeof value.log === 'string' && (value.programs === undefined || strings(value.programs)) &&
    (value.shell === 'cmd' || value.shell === 'posix');
}
/** @param {unknown} call @param {Policy} policy */
function callReason(call, policy) {
  if (!object(call)) return 'The hook payload is malformed. Provide a JSON object.';
  if (call.hook_event_name !== 'PreToolUse') return 'Permission requests are refused. Use a tool and command already on the list.';
  if (typeof call.tool_name !== 'string') return 'The tool name is missing.';
  return decide(call.tool_name, call.tool_input, policy);
}

/** @param {unknown} input @returns {Record<string, unknown>} */
function auditInput(input) {
  if (!object(input)) return {};
  return object(input.arguments) ? auditInput(input.arguments) : input;
}

let reason = 'The guard policy could not be read or the audit log could not be written. No action is allowed.';
try {
  /** @type {unknown} */
  const policy = JSON.parse(readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));
  if (!validPolicy(policy)) throw new Error('Invalid policy');
  /** @type {unknown} */
  let call;
  try { call = JSON.parse(readFileSync(0, 'utf8')); }
  catch { call = null; }
  const decision = callReason(call, policy);
  const event = object(call) && typeof call.hook_event_name === 'string' ? call.hook_event_name : 'invalid';
  const tool = object(call) && typeof call.tool_name === 'string' ? call.tool_name : 'invalid';
  const target = object(call) ? pathsIn(call.tool_input) : [];
  const input = auditInput(object(call) ? call.tool_input : undefined);
  appendFileSync(policy.log, `${JSON.stringify({ event, tool, target, command: input.command, workdir: input.workdir ?? input.cwd ?? policy.root, decision: decision ? 'deny' : 'allow' })}\n`);
  reason = decision;
} catch { reason = 'The guard could not validate the payload or write its audit log. No action is allowed.'; }
if (reason) process.stdout.write(JSON.stringify({ decision: 'deny', reason }));

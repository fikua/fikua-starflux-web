// Reads the GitHub Actions workflows as data, with no comments. There is no YAML
// reader in Node and this repository has no dependencies: this one knows what
// the workflows use (maps, lists, texts, `|` blocks) and rejects the rest.
const fs = require('node:fs');
const path = require('node:path');

const KEY = /^([\w.-]+):(?: +(\S.*))?$/;
const indentOf = line => line.length - line.trimStart().length;
const isItem = line => line.trimStart().startsWith('- ');

// [main] and {} stay as text.
function scalar(text) {
  const quote = text[0];
  if (quote === "'" || quote === '"') return text.slice(1, text.indexOf(quote, 1));
  const comment = text.indexOf(' #');
  return (comment < 0 ? text : text.slice(0, comment)).trim();
}

function parse(source) {
  const lines = source.split('\n').map(line => line.trimEnd());
  let at = 0;

  // Moves to the next line with content, and says if it is at this indentation.
  function nextIs(indent) {
    while (at < lines.length && (lines[at] === '' || lines[at].trimStart().startsWith('#'))) at += 1;
    return at < lines.length && indentOf(lines[at]) === indent;
  }

  function textBlock(indent) {
    const text = [];
    while (at < lines.length && (lines[at] === '' || indentOf(lines[at]) > indent)) {
      text.push(lines[at].trim());
      at += 1;
    }
    return text.join('\n');
  }

  function nested(indent) {
    if (nextIs(indent)) return isItem(lines[at]) ? list(indent) : null;
    if (at >= lines.length || indentOf(lines[at]) < indent) return null;
    return isItem(lines[at]) ? list(indentOf(lines[at])) : map(indentOf(lines[at]));
  }

  function list(indent) {
    const items = [];
    while (nextIs(indent) && isItem(lines[at])) {
      const text = lines[at].trimStart().slice(2);
      if (KEY.test(text)) {
        lines[at] = `${' '.repeat(indent + 2)}${text}`;
        items.push(map(indent + 2));
      } else {
        items.push(scalar(text));
        at += 1;
      }
    }
    return items;
  }

  function map(indent) {
    const out = {};
    while (nextIs(indent) && !isItem(lines[at])) {
      const found = KEY.exec(lines[at].trim());
      if (!found) throw new Error(`cannot read this line of the workflow: ${lines[at]}`);
      at += 1;
      const [, key, text = ''] = found;
      const value = scalar(text || '#');
      if (text === '' || text.startsWith('#')) out[key] = nested(indent);
      else out[key] = /^[|>][+-]?$/.test(value) ? textBlock(indent) : value;
    }
    return out;
  }

  const workflow = map(0);
  if (at < lines.length) throw new Error(`cannot read this line of the workflow: ${lines[at]}`);
  return workflow;
}

function readWorkflows(root) {
  const dir = path.join(root, '.github', 'workflows');
  const names = fs.readdirSync(dir).filter(name => /\.ya?ml$/.test(name));
  return Object.fromEntries(names.map(name => [name, parse(fs.readFileSync(path.join(dir, name), 'utf8'))]));
}

// Any minute and hour; every day of the month, every month, every weekday.
const isDaily = workflow => (workflow.on?.schedule ?? []).some(({ cron }) => /^\S+ \S+ \* \* \*$/.test(cron));

// The commands of a step that start the Deploy workflow on main.
function deployCommands(step) {
  const commands = (step.run ?? '').split('\n').map(line => line.trim());
  return commands.filter(c => /^gh workflow run deploy\.yml(?: |$)/.test(c) && !/ (?:--ref|-r)[ =](?!main(?: |$))/.test(c));
}

// Why a workflow does not start the Deploy workflow. Empty: it does.
function whyItDoesNotDeploy(workflow) {
  const reasons = [];
  for (const [name, job] of Object.entries(workflow.jobs)) {
    const step = (job.steps ?? []).find(s => deployCommands(s).length > 0);
    const env = { ...workflow.env, ...job.env, ...step?.env };
    const missing = [
      [step, 'no step runs `gh workflow run deploy.yml` on main'],
      [!job.if && !step?.if, 'it has a condition (if)'],
      [(job.permissions ?? workflow.permissions)?.actions === 'write', 'no permission actions: write'],
      [env.GH_TOKEN || env.GITHUB_TOKEN, 'gh has no GH_TOKEN'],
      [env.GH_REPO || (job.steps ?? []).some(s => s.uses?.startsWith('actions/checkout@')) || (step && / (?:--repo|-R)[ =]/.test(deployCommands(step)[0])), 'gh does not know the repository'],
    ].filter(([ok]) => !ok).map(([, reason]) => reason);
    if (missing.length === 0) return [];
    reasons.push(`${name}: ${missing.join(', ')}`);
  }
  return reasons;
}

module.exports = { readWorkflows, isDaily, whyItDoesNotDeploy };

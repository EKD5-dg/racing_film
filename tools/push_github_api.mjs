// Push the current HEAD commit to GitHub through the REST API (used when github.com:443 is unreachable
// on this machine but api.github.com works). Uploads only the files changed against HEAD^, builds a tree
// on top of the parent tree, creates the commit, fast-forwards refs/heads/main and keeps the local
// commit hash identical to the remote one.
//
// Usage (Git Bash):
//   TOKEN=$(printf "protocol=https\nhost=github.com\n\n" | GCM_INTERACTIVE=never git credential fill | sed -n 's/^password=//p')
//   GH_TOKEN="$TOKEN" node tools/push_github_api.mjs
import { execFileSync } from 'node:child_process';

const OWNER = 'EKD5-dg';
const NAME = 'racing_film';
const token = process.env.GH_TOKEN;
if (!token) throw new Error('missing GH_TOKEN');

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'zcode-push',
};

async function api(method, path, body) {
  let lastErr;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch('https://api.github.com' + path, {
        method,
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      if (!res.ok) {
        if (res.status >= 500 && attempt < 6) {
          lastErr = new Error(`${method} ${path} -> ${res.status}`);
          await new Promise((r) => setTimeout(r, 1500 * attempt));
          continue;
        }
        throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 500)}`);
      }
      return text ? JSON.parse(text) : null;
    } catch (err) {
      lastErr = err;
      if (attempt < 6) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastErr;
}

const git = (args, opts = {}) => execFileSync('git', args, { maxBuffer: 256 * 1024 * 1024, ...opts });

const local = git(['rev-parse', 'HEAD']).toString().trim();
const parent = git(['rev-parse', 'HEAD^']).toString().trim();
const parentTree = git(['rev-parse', `${parent}^{tree}`]).toString().trim();

const raw = git(['cat-file', '-p', local]).toString('utf8');
const lines = raw.split('\n');
const hdr = {};
let i = 0;
for (; i < lines.length; i++) {
  if (lines[i] === '') { i++; break; }
  const m = /^(\w+) (.*)$/.exec(lines[i]);
  if (m) hdr[m[1]] = m[2];
}
const message = lines.slice(i).join('\n');

function parseId(line) {
  const m = /^(.*) <(.*)> (\d+) ([+-]\d{4})$/.exec(line);
  if (!m) throw new Error('bad id ' + line);
  return { name: m[1], email: m[2], unix: Number(m[3]), tz: m[4] };
}
function isoDate({ unix, tz }) {
  const sign = tz[0] === '-' ? -1 : 1;
  const off = sign * (Number(tz.slice(1, 3)) * 60 + Number(tz.slice(3, 5)));
  const d = new Date((unix + off * 60) * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${tz.slice(0, 3)}:${tz.slice(3)}`;
}
const author = parseId(hdr.author);
const committer = parseId(hdr.committer);

async function blobEntry(path, commit) {
  const ls = git(['ls-tree', commit, '--', path]).toString().trim();
  const m = /^(\d+) blob ([0-9a-f]+)\t/.exec(ls);
  if (!m) throw new Error('ls-tree failed ' + path);
  const content = git(['cat-file', 'blob', m[2]]);
  const blob = await api('POST', `/repos/${OWNER}/${NAME}/git/blobs`, {
    content: content.toString('base64'),
    encoding: 'base64',
  });
  return { path, mode: m[1], type: 'blob', sha: blob.sha };
}

const diff = git(['diff', '--name-status', parent, local]).toString('utf8').trim();
const entries = [];
let n = 0;
for (const line of diff.split('\n')) {
  if (!line.trim()) continue;
  const parts = line.split('\t');
  const status = parts[0][0];
  if (status === 'R' || status === 'C') {
    entries.push({ path: parts[1], mode: '100644', type: 'blob', sha: null });
    entries.push(await blobEntry(parts[2], local));
  } else if (status === 'D') {
    entries.push({ path: parts[1], mode: '100644', type: 'blob', sha: null });
  } else {
    entries.push(await blobEntry(parts[1], local));
  }
  n++;
  if (n % 10 === 0) console.error(`blobs ${n}...`);
}

const tree = await api('POST', `/repos/${OWNER}/${NAME}/git/trees`, { base_tree: parentTree, tree: entries });
const commit = await api('POST', `/repos/${OWNER}/${NAME}/git/commits`, {
  message,
  tree: tree.sha,
  parents: [parent],
  author: { name: author.name, email: author.email, date: isoDate(author) },
  committer: { name: committer.name, email: committer.email, date: isoDate(committer) },
});
await api('PATCH', `/repos/${OWNER}/${NAME}/git/refs/heads/main`, { sha: commit.sha, force: false });

const idLine = (x) => `${x.name} <${x.email}> ${x.unix} ${x.tz}`;
let localMatched = false;
for (const msg of [message, message.replace(/\n+$/, ''), message.replace(/\n+$/, '') + '\n']) {
  const text = `tree ${tree.sha}\nparent ${parent}\nauthor ${idLine(author)}\ncommitter ${idLine(committer)}\n\n${msg}`;
  const sha = git(['hash-object', '-t', 'commit', '-w', '--stdin'], { input: text }).toString().trim();
  if (sha === commit.sha) {
    git(['update-ref', 'refs/heads/main', sha]);
    localMatched = true;
    break;
  }
}

console.log(JSON.stringify({ remoteCommit: commit.sha, tree: tree.sha, files: entries.length, localMatched }, null, 2));

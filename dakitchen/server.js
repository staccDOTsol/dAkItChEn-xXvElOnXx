const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const { exec } = require('child_process');

const app = express();
const PORT = 3000;
const WORKSPACE_DIR = path.join(__dirname, 'workspace');

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/execute', async (req, res) => {
  const { api_key, provider, task } = req.body || {};

  if (!api_key || typeof api_key !== 'string') {
    return res.status(400).json({ ok: false, error: 'missing API key' });
  }

  if (!task || typeof task !== 'string' || !task.trim()) {
    return res.status(400).json({ ok: false, error: 'missing task' });
  }

  if (!['groq', 'openai_compatible'].includes(provider)) {
    return res.status(400).json({ ok: false, error: 'invalid provider' });
  }

  const requestBody = {
    model: 'llama3-70b-8192',
    messages: [{ role: 'user', content: task }]
  };

  let endpoint = 'https://api.groq.com/openai/v1/chat/completions';
  if (provider === 'openai_compatible') {
    endpoint = process.env.OPENAI_COMPATIBLE_URL || '';
    if (!endpoint) {
      return res.status(400).json({ ok: false, error: 'openai_compatible provider requires OPENAI_COMPATIBLE_URL' });
    }
  }

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${api_key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(requestBody)
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const detail = data && data.error ? (data.error.message || JSON.stringify(data.error)) : `provider status ${response.status}`;
      return res.status(502).json({ ok: false, error: `provider error: ${detail}` });
    }

    const output = data?.choices?.[0]?.message?.content;
    if (!output || typeof output !== 'string') {
      return res.status(502).json({ ok: false, error: 'invalid provider response' });
    }

    return res.json({ ok: true, output });
  } catch (error) {
    return res.status(502).json({ ok: false, error: `network error: ${error.message}` });
  }
});

app.post('/command', async (req, res) => {
  const { command, params = {}, content = '' } = req.body || {};
  const allowed = ['RUN_TERMINAL', 'CREATE_FILE', 'READ_FILE', 'EDIT_FILE', 'OPEN_URL'];

  if (!allowed.includes(command)) {
    return res.status(400).json({ ok: false, error: 'unsupported command' });
  }

  try {
    const result = await executeCommand(command, params, content);
    return res.json({ ok: true, result });
  } catch (error) {
    return res.status(400).json({ ok: false, error: error.message });
  }
});

function resolveSafePath(inputPath = '') {
  const safePath = path.resolve(WORKSPACE_DIR, inputPath);
  if (!safePath.startsWith(path.resolve(WORKSPACE_DIR))) {
    throw new Error('path outside workspace is not allowed');
  }
  return safePath;
}

function runTerminal(cmd) {
  const blocked = ['rm -rf /', 'shutdown', 'reboot', 'sudo'];
  if (!cmd || blocked.some((b) => cmd.includes(b))) {
    throw new Error('unsafe or empty command');
  }

  return new Promise((resolve, reject) => {
    exec(cmd, { cwd: WORKSPACE_DIR, timeout: 10000 }, (error, stdout, stderr) => {
      if (error) {
        return reject(new Error(stderr || error.message));
      }
      resolve((stdout || stderr || '').trim());
    });
  });
}

async function executeCommand(command, params, content) {
  await fs.mkdir(WORKSPACE_DIR, { recursive: true });

  if (command === 'RUN_TERMINAL') {
    return runTerminal(params.cmd || '');
  }

  if (command === 'CREATE_FILE') {
    const target = resolveSafePath(params.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content || '', 'utf8');
    return `file created: ${params.path}`;
  }

  if (command === 'READ_FILE') {
    const target = resolveSafePath(params.path);
    return await fs.readFile(target, 'utf8');
  }

  if (command === 'EDIT_FILE') {
    const target = resolveSafePath(params.path);
    await fs.writeFile(target, content || params.content || '', 'utf8');
    return `file edited: ${params.path}`;
  }

  if (command === 'OPEN_URL') {
    const url = params.url || '';
    if (!/^https?:\/\//.test(url)) {
      throw new Error('invalid url');
    }
    return { url };
  }

  throw new Error('unsupported command');
}

app.listen(PORT, () => {
  console.log(`dAkItChEn running on http://localhost:${PORT}`);
});

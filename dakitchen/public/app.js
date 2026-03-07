const apiKeyInput = document.getElementById('apiKey');
const providerInput = document.getElementById('provider');
const taskInput = document.getElementById('task');
const viewerModeInput = document.getElementById('viewerMode');
const executeBtn = document.getElementById('executeBtn');
const resultPanel = document.getElementById('result');
const viewerPanel = document.getElementById('viewer');

function logViewer(message) {
  if (!viewerModeInput.checked) return;
  viewerPanel.textContent += `${message}\n`;
  viewerPanel.scrollTop = viewerPanel.scrollHeight;
}

function parseParams(raw = '') {
  const out = {};
  const regex = /(\w+)="([^"]*)"/g;
  let match;
  while ((match = regex.exec(raw))) {
    out[match[1]] = match[2];
  }
  return out;
}

function extractCommands(text) {
  const commands = [];
  const blockRegex = /\[\[DAKI:(\w+)([^\]]*)\]\]([\s\S]*?)\[\[\/DAKI\]\]/g;
  const singleRegex = /\[\[DAKI:(\w+)([^\]]*)\]\]/g;

  let match;
  while ((match = blockRegex.exec(text))) {
    commands.push({ command: match[1], params: parseParams(match[2]), content: match[3].trim() });
  }

  while ((match = singleRegex.exec(text))) {
    const duplicate = commands.some((c) => c.command === match[1] && JSON.stringify(c.params) === JSON.stringify(parseParams(match[2])));
    if (!duplicate) {
      commands.push({ command: match[1], params: parseParams(match[2]), content: '' });
    }
  }

  return commands;
}

async function runCommand(commandData) {
  const response = await fetch('/command', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(commandData)
  });

  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.error || 'command failed');
  }

  return data.result;
}

executeBtn.addEventListener('click', async () => {
  const api_key = apiKeyInput.value.trim();
  const provider = providerInput.value;
  const task = taskInput.value.trim();

  viewerPanel.textContent = '';

  executeBtn.disabled = true;
  executeBtn.textContent = 'Processing...';
  resultPanel.textContent = 'Processing...';

  if (viewerModeInput.checked) {
    logViewer('[viewer] task received');
    logViewer('[viewer] sending request to provider');
  }

  try {
    const response = await fetch('/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key, provider, task })
    });

    if (viewerModeInput.checked) {
      logViewer('[viewer] waiting for response');
    }

    const data = await response.json();
    if (!response.ok || !data.ok) {
      throw new Error(data.error || 'request failed');
    }

    resultPanel.textContent = data.output;

    if (viewerModeInput.checked) {
      logViewer('[viewer] response received');
    }

    const commands = extractCommands(data.output);
    if (viewerModeInput.checked && commands.length > 0) {
      for (const cmd of commands) {
        logViewer(`[viewer] command detected: ${cmd.command}`);
        try {
          const result = await runCommand(cmd);
          logViewer(`[viewer] command executed: ${JSON.stringify(result)}`);
        } catch (error) {
          logViewer(`[viewer] command error: ${error.message}`);
        }
      }
    }

    if (viewerModeInput.checked) {
      logViewer('[viewer] output rendered');
    }
  } catch (error) {
    resultPanel.textContent = `Error: ${error.message}`;
    if (viewerModeInput.checked) {
      logViewer(`[viewer] error: ${error.message}`);
    }
  } finally {
    executeBtn.disabled = false;
    executeBtn.textContent = 'Execute';
  }
});

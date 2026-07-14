import fs from 'fs';
import path from 'path';
import { executeCommand } from './executor.js';
import { getGeminiResponse } from './ai.js';
import chalk from 'chalk';

/**
 * Installs a program or dependency using AI recommendations or local fallbacks.
 * @param {string} target What the user wants to install (e.g. "git", "express", "pandas")
 * @param {object} options CLI options (e.g. --yes)
 */
export async function installTarget(target, options = {}) {
  const osType = process.platform; // win32, darwin, linux
  const cwd = process.cwd();
  
  // Analyze current directory to see what project files exist
  const hasPackageJson = fs.existsSync(path.join(cwd, 'package.json'));
  const hasRequirements = fs.existsSync(path.join(cwd, 'requirements.txt'));
  const hasCargo = fs.existsSync(path.join(cwd, 'Cargo.toml'));
  const hasGoMod = fs.existsSync(path.join(cwd, 'go.mod'));

  const context = {
    os: osType === 'win32' ? 'Windows' : osType === 'darwin' ? 'macOS' : 'Linux',
    cwd: cwd,
    projectContext: {
      node: hasPackageJson,
      python: hasRequirements,
      rust: hasCargo,
      go: hasGoMod
    }
  };

  console.log(chalk.cyan(`Analyzing installation request for "${target}" on ${context.os}...`));

  let decision;
  try {
    decision = await getInstallerDecisionFromAI(target, context);
  } catch (error) {
    console.log(chalk.yellow(`AI analysis failed or not configured. Using local fallback. Error: ${error.message}`));
    decision = getFallbackDecision(target, context);
  }

  if (!decision || !decision.command) {
    console.log(chalk.red(`Could not determine how to install "${target}".`));
    return;
  }

  console.log(chalk.green(`AI recommends installing as: ${chalk.bold(decision.type)}`));
  
  try {
    await executeCommand(decision.command, {
      explanation: decision.explanation,
      autoApprove: options.yes || false
    });
    console.log(chalk.green.bold(`Successfully installed "${target}"!`));
  } catch (err) {
    if (err.message === 'USER_CANCELLED') {
      console.log(chalk.yellow('Installation cancelled by user.'));
    } else {
      console.log(chalk.red.bold(`Installation failed!`));
      console.log(chalk.red(err.stderr || err.message));
      // Offer AI troubleshooting
      await troubleshootError(decision.command, err.stderr || err.message);
    }
  }
}

/**
 * Asks Gemini for the correct installation command.
 */
async function getInstallerDecisionFromAI(target, context) {
  const prompt = `
The user wants to install: "${target}"
System Details:
- OS: ${context.os}
- Workspace directory: ${context.cwd}
- Detected project files: Node.js (${context.projectContext.node}), Python (${context.projectContext.python}), Rust (${context.projectContext.rust}), Go (${context.projectContext.go})

Determine if this is a system application (like Git, Docker, Python, VS Code, Chrome) or a programming project dependency (like npm package express, python package pandas, rust crate tokio).
Provide the most appropriate terminal command to install this.
For Windows, prefer "winget install" for global applications and desktop tools. If it's a CLI tool also available via npm global install, you can suggest npm -g.
For macOS, prefer "brew install" (or "brew install --cask" for desktop apps).
For Linux, prefer "sudo apt-get install -y" or equivalent.

You MUST respond ONLY with a JSON object in this format:
{
  "type": "system" | "dependency",
  "command": "exact command to run",
  "explanation": "brief explanation of what package manager is used and what command does"
}
`;

  const responseText = await getGeminiResponse(prompt, {
    systemInstruction: "You are a terminal installer agent. Output ONLY valid JSON according to the schema provided. Do not wrap in markdown code blocks.",
    jsonMode: true
  });

  return JSON.parse(responseText);
}

/**
 * Fallback decision maker when Gemini is not available.
 */
function getFallbackDecision(target, context) {
  // Simple heuristic
  if (context.projectContext.node) {
    return {
      type: 'dependency',
      command: `npm install ${target}`,
      explanation: `Detected Node.js project. Installing "${target}" as a local npm package.`
    };
  } else if (context.projectContext.python) {
    return {
      type: 'dependency',
      command: `pip install ${target}`,
      explanation: `Detected Python project. Installing "${target}" via pip.`
    };
  }

  // Global fallbacks
  if (context.os === 'Windows') {
    return {
      type: 'system',
      command: `winget install ${target}`,
      explanation: `Attempting to install "${target}" globally using Windows Package Manager (winget).`
    };
  } else if (context.os === 'macOS') {
    return {
      type: 'system',
      command: `brew install ${target}`,
      explanation: `Attempting to install "${target}" globally using Homebrew.`
    };
  } else {
    return {
      type: 'system',
      command: `sudo apt-get install -y ${target}`,
      explanation: `Attempting to install "${target}" globally using apt.`
    };
  }
}

/**
 * Simple AI troubleshooting helper if installation fails.
 */
async function troubleshootError(command, errorMsg) {
  try {
    console.log(chalk.cyan('\nAsking AI to troubleshoot this installation failure...'));
    const prompt = `
The command: "${command}" failed.
Error output:
${errorMsg}

Please explain why it failed and suggest a corrected command to run, or explain what the user needs to do manually to fix this.
`;

    const explanation = await getGeminiResponse(prompt, {
      systemInstruction: "You are a terminal troubleshooting agent. Keep your answer brief and action-oriented."
    });

    console.log(chalk.blue.bold('\n━'.repeat(50)));
    console.log(chalk.yellow.bold('AI Troubleshooting Advice:'));
    console.log(chalk.white(explanation));
    console.log(chalk.blue.bold('━'.repeat(50)) + '\n');
  } catch (e) {
    // Ignore troubleshooting errors
  }
}

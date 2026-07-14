import { GoogleGenAI } from '@google/genai';
import { getApiKey } from './config.js';
import { getWorkspaceSummary, readFileContent, writeFileContent } from './workspace.js';
import { executeCommand } from './executor.js';
import chalk from 'chalk';
import ora from 'ora';
import inquirer from 'inquirer';

let aiInstance = null;

function getAI() {
  if (aiInstance) return aiInstance;
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error('API_KEY_MISSING');
  }
  aiInstance = new GoogleGenAI({ apiKey });
  return aiInstance;
}

/**
 * Basic content generator.
 */
export async function getGeminiResponse(prompt, options = {}) {
  const ai = getAI();
  const model = options.model || 'gemini-2.5-flash';
  
  const config = {};
  if (options.systemInstruction) {
    config.systemInstruction = options.systemInstruction;
  }
  if (options.jsonMode) {
    config.responseMimeType = 'application/json';
  }

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config
  });

  return response.text;
}

/**
 * Runs the interactive AI Agent Loop for a single turn.
 * Supports conversation history for REPL mode.
 * @param {string} userPrompt The latest user input.
 * @param {Array<{role: 'user'|'model', text: string}>} chatHistory Conversation history.
 * @returns {Promise<string>} The AI's text explanation/response for this turn.
 */
export async function runAgentLoop(userPrompt, chatHistory = []) {
  let spinner;
  try {
    const osType = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
    const cwd = process.cwd();
    const filesSummary = getWorkspaceSummary(cwd);

    spinner = ora('Analyzing project files...').start();

    // --- STEP 1: Decide which files to read ---
    // Format history as context for file selector
    let historyContext = '';
    if (chatHistory.length > 0) {
      historyContext = 'Conversation History:\n' + chatHistory.map(h => `${h.role === 'user' ? 'User' : 'AI'}: ${h.text}`).join('\n') + '\n\n';
    }

    const fileSelectionPrompt = `
${historyContext}
The user is asking the following query in their terminal:
"${userPrompt}"

Operating System: ${osType}
Current Working Directory: ${cwd}

Here is the list of readable files in their project workspace:
${filesSummary}

Based on the conversation history and the latest user query, determine which files from the list you need to read the full contents of.
You should only request files that are highly relevant to the query. Keep it under 5-10 files.
You MUST respond ONLY with a JSON array of relative file paths to read.
Example: ["src/index.js", "package.json"]
If no files need to be read, return an empty array: [].
`;

    let filesToRead = [];
    try {
      const selectionResponse = await getGeminiResponse(fileSelectionPrompt, {
        systemInstruction: "You are a file selection assistant. Output ONLY a valid JSON array of relative file paths. Do not wrap in markdown code blocks.",
        jsonMode: true
      });
      filesToRead = JSON.parse(selectionResponse);
    } catch (e) {
      filesToRead = [];
    }

    // --- STEP 2: Read file contents ---
    let filesContext = '';
    if (Array.isArray(filesToRead) && filesToRead.length > 0) {
      spinner.text = `Reading ${filesToRead.length} files...`;
      for (const filePath of filesToRead) {
        try {
          const content = readFileContent(filePath, cwd);
          filesContext += `\n--- File: ${filePath} ---\n${content}\n`;
        } catch (err) {
          filesContext += `\n--- File: ${filePath} (Could not read: ${err.message}) ---\n`;
        }
      }
    }

    // --- STEP 3: Get final solution using content generation ---
    spinner.text = 'Omni is thinking...';

    // Build the contents array including history
    const contents = [];
    
    // Add history turns (Gemini API expects role 'user' and 'model')
    chatHistory.forEach(turn => {
      contents.push({
        role: turn.role,
        parts: [{ text: turn.text }]
      });
    });

    // Add current turn prompt with the file contexts injected
    const currentPromptWithContext = `
Workspace files:
${filesSummary}

Contents of requested files:
${filesContext || 'No files were requested/read.'}

User prompt:
"${userPrompt}"
`;

    contents.push({
      role: 'user',
      parts: [{ text: currentPromptWithContext }]
    });

    const ai = getAI();
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: contents,
      config: {
        systemInstruction: `You are Omni, an agentic terminal developer.
Solve the user's task. You can explain the solution, propose file creations/edits, or execute shell commands.
Your workspace OS is ${osType} and current directory is ${cwd}.

You MUST respond ONLY with a JSON object in the following format:
{
  "explanation": "Markdown text explaining your solution, answers, or changes.",
  "filesToWrite": [
    {
      "path": "relative/path/to/file",
      "content": "Full new file content. For modifications, provide the entire file content."
    }
  ],
  "commandsToRun": [
    {
      "command": "terminal command to run",
      "explanation": "brief explanation of what this command does"
    }
  ]
}`,
        responseMimeType: 'application/json'
      }
    });

    spinner.stop();

    const solution = JSON.parse(response.text);

    // Print the explanation
    console.log('\n' + chalk.blue.bold('━'.repeat(50)));
    console.log(solution.explanation);
    console.log(chalk.blue.bold('━'.repeat(50)) + '\n');

    // --- STEP 4: Handle File Writes ---
    if (solution.filesToWrite && solution.filesToWrite.length > 0) {
      console.log(chalk.yellow.bold('Proposed File Changes:'));
      for (const fileEdit of solution.filesToWrite) {
        const fileExists = fs.existsSync(path.resolve(cwd, fileEdit.path));
        console.log(`  - [${fileExists ? 'MODIFY' : 'CREATE'}] ${chalk.green(fileEdit.path)}`);
      }
      console.log();

      const answers = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'confirmWrite',
          message: 'Apply these file changes?',
          default: true
        }
      ]);

      if (answers.confirmWrite) {
        for (const fileEdit of solution.filesToWrite) {
          writeFileContent(fileEdit.path, fileEdit.content, cwd);
          console.log(chalk.green(`  Wrote: ${fileEdit.path}`));
        }
        console.log(chalk.green('Files updated successfully.\n'));
      } else {
        console.log(chalk.yellow('File changes skipped.\n'));
      }
    }

    // --- STEP 5: Handle Command Executions ---
    if (solution.commandsToRun && solution.commandsToRun.length > 0) {
      console.log(chalk.yellow.bold('Proposed Commands:'));
      solution.commandsToRun.forEach((cmdObj, idx) => {
        console.log(`  ${idx + 1}. Command: ${chalk.yellow(cmdObj.command)}`);
        console.log(`     Explanation: ${cmdObj.explanation}`);
      });
      console.log();

      for (const cmdObj of solution.commandsToRun) {
        try {
          await executeCommand(cmdObj.command, {
            explanation: cmdObj.explanation,
            autoApprove: false
          });
        } catch (err) {
          if (err.message === 'USER_CANCELLED') {
            console.log(chalk.yellow('Halted execution.'));
            break;
          } else {
            console.log(chalk.red(`Command failed: ${err.message}`));
            try {
              console.log(chalk.cyan('Troubleshooting...'));
              const tsPrompt = `The command "${cmdObj.command}" failed with error:\n${err.stderr || err.message}\nProvide brief advice to fix.`;
              const tsText = await getGeminiResponse(tsPrompt, {
                systemInstruction: "You are a troubleshooting assistant. Keep it short."
              });
              console.log(chalk.red.bold('Troubleshooting Suggestion:\n') + tsText);
            } catch (e) {}
            break;
          }
        }
      }
    }

    return solution.explanation;

  } catch (error) {
    if (spinner) spinner.stop();
    if (error.message === 'API_KEY_MISSING') {
      console.log(chalk.red.bold('\nError: Gemini API Key is not configured.'));
      console.log(`Please run: ${chalk.yellow('omni config')} to set your API key.`);
    } else {
      console.log(chalk.red.bold('\nAn error occurred:'));
      console.log(chalk.red(error.stack || error.message));
    }
    throw error;
  }
}

import { GoogleGenAI } from '@google/genai';
import { getApiKey } from './config.js';
import { getWorkspaceSummary, readFileContent, writeFileContent } from './workspace.js';
import { executeCommand } from './executor.js';
import chalk from 'chalk';
import ora from 'ora';
import inquirer from 'inquirer';

// Initialize the GoogleGenAI instance lazily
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
 * @param {string} prompt 
 * @param {object} options 
 * @returns {Promise<string>}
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
 * Runs the interactive AI Agent Loop:
 * 1. Scans workspace.
 * 2. Asks AI which files it needs to read.
 * 3. Reads files and sends complete context to AI.
 * 4. AI returns explanation, files to write, and commands to run.
 * 5. Applies changes and runs commands with user confirmation.
 */
export async function runAgentLoop(userPrompt) {
  let spinner;
  try {
    const osType = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
    const cwd = process.cwd();
    const filesSummary = getWorkspaceSummary(cwd);

    spinner = ora('AI is analyzing workspace files...').start();

    // --- STEP 1: Determine which files to read ---
    const fileSelectionPrompt = `
The user is asking the following query in their terminal:
"${userPrompt}"

Operating System: ${osType}
Current Working Directory: ${cwd}

Here is the list of readable files in their project workspace:
${filesSummary}

Determine which files from the list you need to read the full contents of to answer their request, write code, or execute commands.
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
      // Fallback: if JSON parsing fails, assume empty
      filesToRead = [];
    }

    // --- STEP 2: Read file contents and create final context ---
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

    // --- STEP 3: Get final solution ---
    spinner.text = 'AI is planning changes and commands...';

    const agentPrompt = `
The user wants to perform this task in their terminal:
"${userPrompt}"

Operating System: ${osType}
Current Working Directory: ${cwd}

Here is the structure of files in their workspace:
${filesSummary}

Here is the content of the relevant files that you requested to read:
${filesContext || 'No files were requested/read.'}

Your job is to solve the user's task. You can:
1. Explain the solution or answer their question.
2. Propose creating or modifying files in their workspace.
3. Propose executing shell commands (installing packages, running scripts, compiling, testing, etc.).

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
}

Ensure that your output contains ONLY this JSON structure. Do not wrap in markdown code blocks.
`;

    const solutionResponse = await getGeminiResponse(agentPrompt, {
      systemInstruction: "You are an agentic terminal developer. Generate solutions, file edits, and commands to run. Output ONLY valid JSON matching the schema.",
      jsonMode: true
    });

    spinner.stop();

    const solution = JSON.parse(solutionResponse);

    // Print the explanation
    console.log('\n' + chalk.blue.bold('━'.repeat(50)));
    console.log(chalk.cyan.bold('AI Response:'));
    console.log(chalk.white(solution.explanation));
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
          message: 'Do you want the AI to write these file changes?',
          default: true
        }
      ]);

      if (answers.confirmWrite) {
        for (const fileEdit of solution.filesToWrite) {
          writeFileContent(fileEdit.path, fileEdit.content, cwd);
          console.log(chalk.green(`  Wrote file: ${fileEdit.path}`));
        }
        console.log(chalk.green('File changes applied successfully.\n'));
      } else {
        console.log(chalk.yellow('File changes skipped.\n'));
      }
    }

    // --- STEP 5: Handle Command Executions ---
    if (solution.commandsToRun && solution.commandsToRun.length > 0) {
      console.log(chalk.yellow.bold('Proposed Commands to Run:'));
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
            console.log(chalk.yellow('Execution sequence halted by user.'));
            break;
          } else {
            console.log(chalk.red(`Command failed: ${err.message}`));
            // Offer troubleshooting
            try {
              console.log(chalk.cyan('Asking AI to troubleshoot...'));
              const troubleshootingPrompt = `
The command: "${cmdObj.command}" failed during the task: "${userPrompt}"
Error output:
${err.stderr || err.message}

Please analyze this error and return a corrected command or steps to fix. Keep it brief.
`;
              const tsText = await getGeminiResponse(troubleshootingPrompt, {
                systemInstruction: "You are a troubleshooting assistant. Give brief advice."
              });
              console.log(chalk.red.bold('Troubleshooting suggestion:\n') + tsText);
            } catch (e) {}
            break;
          }
        }
      }
    }

  } catch (error) {
    if (spinner) spinner.stop();
    if (error.message === 'API_KEY_MISSING') {
      console.log(chalk.red.bold('\nError: Gemini API Key is not configured.'));
      console.log(`Please run: ${chalk.yellow('omni config')} to set your API key.`);
    } else {
      console.log(chalk.red.bold('\nAn error occurred in the agent loop:'));
      console.log(chalk.red(error.stack || error.message));
    }
  }
}

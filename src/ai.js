import { GoogleGenAI } from '@google/genai';
import { getApiKey } from './config.js';
import { getWorkspaceSummary, readFileContent, writeFileContent } from './workspace.js';
import { executeCommand } from './executor.js';
import fs from 'fs';
import path from 'path';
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
 * Runs the autonomous AI Agent Loop (Tool-Use REPL).
 * Iteratively reasons, calls tools, and executes them until completion.
 * @param {string} userPrompt The task requested by the user.
 * @param {Array<{role: 'user'|'model', text: string}>} chatHistory Conversational context.
 * @returns {Promise<string>} Final execution outcome summary.
 */
export async function runAgentLoop(userPrompt, chatHistory = []) {
  const osType = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
  const cwd = process.cwd();
  
  const agentSessionHistory = [];
  let finished = false;
  let turn = 0;
  const maxTurns = 15;
  let lastResultText = "Agent session initialized.";

  while (!finished && turn < maxTurns) {
    turn++;
    const filesSummary = getWorkspaceSummary(cwd);
    const spinner = ora(`Omni is thinking (Turn ${turn})...`).start();

    // Context including the history of the conversation and agent session steps
    const historySection = chatHistory.length > 0 
      ? `Conversational History:\n${chatHistory.map(h => `${h.role === 'user' ? 'User' : 'AI'}: ${h.text}`).join('\n')}\n\n`
      : '';

    const agentHistorySection = agentSessionHistory.length > 0
      ? `Current Agent Session Steps:\n${agentSessionHistory.map((s, i) => `Step ${i+1}:\nThought: ${s.thought}\nTool: ${s.tool}\nResult Summary: ${s.result.substring(0, 300)}${s.result.length > 300 ? '...' : ''}`).join('\n\n')}\n\n`
      : '';

    const prompt = `
${historySection}
${agentHistorySection}
Current Workspace Files:
${filesSummary}

User Request: "${userPrompt}"
Last Tool Output:
${lastResultText}

Based on the goal and history, decide the next action. You can read/write files, run commands, list files, or finish.
You must choose one tool call. Respond ONLY with a JSON object in this format:
{
  "thought": "your step-by-step reasoning about why you need this tool and what you're doing next",
  "toolCall": {
    "name": "read_file" | "write_file" | "run_command" | "list_dir" | "finish",
    "arguments": {
      // read_file: { "path": "relative/path" }
      // write_file: { "path": "relative/path", "content": "complete new content of file" }
      // run_command: { "command": "terminal command to run", "explanation": "description of what it does" }
      // list_dir: { "path": "relative/path" }
      // finish: { "message": "summary of what was achieved and final response to the user" }
    }
  }
}
`;

    let responseText;
    try {
      responseText = await getGeminiResponse(prompt, {
        systemInstruction: `You are Omni, an autonomous terminal coding agent. Solve the user's task by recursively invoking tools. Output ONLY valid JSON matching the schema.`,
        jsonMode: true
      });
    } catch (e) {
      spinner.stop();
      console.log(chalk.red(`AI generation error: ${e.message}`));
      break;
    }

    spinner.stop();

    let decision;
    try {
      decision = JSON.parse(responseText);
    } catch (e) {
      console.log(chalk.red(`Failed to parse AI JSON decision: ${responseText}`));
      break;
    }

    console.log(chalk.blue.bold(`\n[Thought] `) + chalk.white(decision.thought));

    if (!decision.toolCall || !decision.toolCall.name) {
      console.log(chalk.red("No tool call specified. Halted."));
      break;
    }

    const { name, arguments: args } = decision.toolCall;
    let result = '';

    console.log(chalk.cyan.bold(`[Tool Call] `) + chalk.yellow(`${name}(${JSON.stringify(args || {})})`));

    try {
      if (name === 'read_file') {
        const fileContent = readFileContent(args.path, cwd);
        result = `File read successfully. Content:\n${fileContent}`;
        console.log(chalk.green(`✓ Read file: ${args.path}`));
      } 
      else if (name === 'write_file') {
        const fileExists = fs.existsSync(path.resolve(cwd, args.path));
        console.log(chalk.yellow(`\nProposed File Write: [${fileExists ? 'MODIFY' : 'CREATE'}] ${args.path}`));
        
        const confirm = await inquirer.prompt([{
          type: 'confirm',
          name: 'ok',
          message: `Write this file?`,
          default: true
        }]);

        if (confirm.ok) {
          writeFileContent(args.path, args.content, cwd);
          result = `File ${args.path} written successfully.`;
          console.log(chalk.green(`✓ Wrote file: ${args.path}`));
        } else {
          result = `User declined writing file: ${args.path}`;
          console.log(chalk.red(`✗ Refused file write.`));
        }
      } 
      else if (name === 'run_command') {
        try {
          const cmdResult = await executeCommand(args.command, {
            explanation: args.explanation,
            autoApprove: false
          });
          result = `Command executed successfully. Exit code: ${cmdResult.code}.\nStdout:\n${cmdResult.stdout}\nStderr:\n${cmdResult.stderr}`;
        } catch (err) {
          if (err.message === 'USER_CANCELLED') {
            result = `Command execution declined by user.`;
          } else {
            result = `Command failed. Code: ${err.code}.\nStdout:\n${err.stdout}\nStderr:\n${err.stderr}`;
          }
        }
      } 
      else if (name === 'list_dir') {
        const fullPath = path.resolve(cwd, args.path || '.');
        const files = fs.readdirSync(fullPath);
        result = `Files in ${args.path || '.'}:\n${files.join('\n')}`;
        console.log(chalk.green(`✓ Listed directory: ${args.path || '.'}`));
      } 
      else if (name === 'finish') {
        finished = true;
        result = args.message;
        console.log('\n' + chalk.green.bold('━'.repeat(50)));
        console.log(chalk.green.bold('Task Finished:'));
        console.log(chalk.white(args.message));
        console.log(chalk.green.bold('━'.repeat(50)) + '\n');
      } 
      else {
        result = `Unknown tool: ${name}`;
        console.log(chalk.red(`✗ Unknown tool: ${name}`));
      }
    } catch (err) {
      result = `Error executing tool ${name}: ${err.message}`;
      console.log(chalk.red(`✗ Tool Error: ${err.message}`));
    }

    lastResultText = result;
    agentSessionHistory.push({
      thought: decision.thought,
      tool: name,
      result: result
    });
  }

  if (turn >= maxTurns) {
    console.log(chalk.yellow(`\nSafety limit of ${maxTurns} turns reached. Halting agent loop.\n`));
  }

  const lastStep = agentSessionHistory[agentSessionHistory.length - 1];
  return lastStep ? lastStep.result : "Task completed.";
}

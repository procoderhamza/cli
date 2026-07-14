#!/usr/bin/env node

import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { saveApiKey, getApiKey } from './src/config.js';
import { runAgentLoop } from './src/ai.js';
import { installTarget } from './src/installer.js';
import { runProject } from './src/projectRunner.js';

const program = new Command();

program
  .name('omni')
  .description('AI-powered terminal assistant to install apps, dependencies, run projects, and write code.')
  .version('1.0.0');

// 1. Config command
program
  .command('config')
  .description('Configure the Gemini API Key')
  .action(async () => {
    const currentKey = getApiKey();
    if (currentKey) {
      console.log(chalk.green(`API Key is currently set: ${'*'.repeat(12)}${currentKey.slice(-4)}`));
    } else {
      console.log(chalk.yellow('API Key is currently not set.'));
    }

    const answers = await inquirer.prompt([
      {
        type: 'password',
        name: 'apiKey',
        message: 'Enter your Gemini API Key:',
        mask: '*',
        validate: input => input.trim() !== '' ? true : 'API Key cannot be empty'
      },
      {
        type: 'list',
        name: 'scope',
        message: 'Where do you want to save the API key?',
        choices: [
          { name: 'Globally (shared across all projects in ~/.omni_config.json)', value: 'global' },
          { name: 'Locally (only for this project directory in .env)', value: 'local' }
        ]
      }
    ]);

    try {
      const savedPath = saveApiKey(answers.apiKey, answers.scope);
      console.log(chalk.green.bold(`\nAPI key saved successfully to:`));
      console.log(chalk.cyan(`  ${savedPath}`));
    } catch (e) {
      console.error(chalk.red(`Failed to save API key: ${e.message}`));
    }
  });

// 2. Install command
program
  .command('install')
  .argument('<target>', 'The application or dependency to install (e.g., git, express, python)')
  .option('-y, --yes', 'Auto-approve the installation command', false)
  .description('Install a system application (via winget/brew/apt) or project dependency (via npm/pip)')
  .action(async (target, options) => {
    await installTarget(target, options);
  });

// 3. Run command
program
  .command('run')
  .argument('[command]', 'Optional specific command to run')
  .description('Detect project type, list startup scripts, and run the project')
  .action(async (command) => {
    await runProject(command);
  });

// 4. Default / Fallback root command: Direct prompt or interactive chat loop
program
  .argument('[prompt...]', 'Write a prompt directly, or leave empty to enter interactive chat')
  .action(async (promptParts) => {
    if (!promptParts || promptParts.length === 0) {
      await startRepl();
    } else {
      const prompt = promptParts.join(' ');
      await runAgentLoop(prompt);
    }
  });

/**
 * Starts the interactive chat session (REPL mode).
 */
async function startRepl() {
  console.log(chalk.blue.bold('\n┌' + '─'.repeat(58) + '┐'));
  console.log(chalk.blue.bold('│') + chalk.cyan.bold('                OMNI AI TERMINAL ASSISTANT                ') + chalk.blue.bold('│'));
  console.log(chalk.blue.bold('│') + chalk.white('   Type your request, ask questions, or run projects.     ') + chalk.blue.bold('│'));
  console.log(chalk.blue.bold('│') + chalk.gray('   Type "exit" or "quit" to close the session.            ') + chalk.blue.bold('│'));
  console.log(chalk.blue.bold('└' + '─'.repeat(58) + '┘\n'));

  const chatHistory = [];

  while (true) {
    const answers = await inquirer.prompt([
      {
        type: 'input',
        name: 'userInput',
        message: chalk.cyan.bold('omni >'),
        prefix: ''
      }
    ]);

    const input = answers.userInput.trim();
    if (!input) continue;

    if (input.toLowerCase() === 'exit' || input.toLowerCase() === 'quit') {
      console.log(chalk.green('\nGoodbye!\n'));
      break;
    }

    try {
      const response = await runAgentLoop(input, chatHistory);
      // Append to local conversational history for subsequent turns
      chatHistory.push({ role: 'user', text: input });
      chatHistory.push({ role: 'model', text: response });
    } catch (e) {
      // runAgentLoop handles printing error logs, just continue the REPL loop
    }
  }
}

program.parse(process.argv);

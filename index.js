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

// 1. Ask command
program
  .command('ask')
  .argument('<prompt...>', 'The question or action you want the AI to perform')
  .description('Ask the AI to perform a task, write files, search files, or explain concepts')
  .action(async (promptParts) => {
    const prompt = promptParts.join(' ');
    await runAgentLoop(prompt);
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

// 4. Config command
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

// Default behavior when running with no commands or unrecognized command
program.on('command:*', () => {
  console.error(chalk.red(`Invalid command: ${program.args.join(' ')}\nSee --help for a list of available commands.`));
  process.exit(1);
});

// Fallback to help if no arguments are provided
if (process.argv.length <= 2) {
  program.help();
}

program.parse(process.argv);

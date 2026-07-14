import fs from 'fs';
import path from 'path';
import { executeCommand } from './executor.js';
import chalk from 'chalk';
import inquirer from 'inquirer';

/**
 * Scans the current directory, detects the project type, and offers run commands.
 * @param {string} [specifiedCommand] Optional predefined run script/command.
 */
export async function runProject(specifiedCommand) {
  const cwd = process.cwd();
  
  if (specifiedCommand) {
    console.log(chalk.cyan(`Running user-specified command...`));
    try {
      await executeCommand(specifiedCommand);
    } catch (err) {
      if (err.message !== 'USER_CANCELLED') {
        console.error(chalk.red(`Run failed: ${err.message}`));
      }
    }
    return;
  }

  console.log(chalk.cyan('Scanning workspace to detect project type...'));

  const options = [];

  // 1. Node.js detection
  const packageJsonPath = path.join(cwd, 'package.json');
  if (fs.existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
      if (pkg.scripts) {
        Object.keys(pkg.scripts).forEach(scriptName => {
          options.push({
            name: `npm run ${scriptName} ${chalk.gray(`(${pkg.scripts[scriptName]})`)}`,
            value: `npm run ${scriptName}`
          });
        });
      }
      
      // Node fallback
      if (fs.existsSync(path.join(cwd, 'index.js'))) {
        options.push({ name: 'node index.js', value: 'node index.js' });
      } else if (fs.existsSync(path.join(cwd, 'server.js'))) {
        options.push({ name: 'node server.js', value: 'node server.js' });
      } else if (fs.existsSync(path.join(cwd, 'app.js'))) {
        options.push({ name: 'node app.js', value: 'node app.js' });
      }
    } catch (e) {
      console.log(chalk.yellow('Warning: package.json exists but is not valid JSON.'));
    }
  }

  // 2. Python detection
  const pythonFiles = ['main.py', 'app.py', 'run.py', 'manage.py'];
  pythonFiles.forEach(file => {
    if (fs.existsSync(path.join(cwd, file))) {
      const cmd = file === 'manage.py' ? 'python manage.py runserver' : `python ${file}`;
      options.push({
        name: `${cmd} ${chalk.gray(`(Python script: ${file})`)}`,
        value: cmd
      });
    }
  });

  // 3. Rust detection
  if (fs.existsSync(path.join(cwd, 'Cargo.toml'))) {
    options.push({
      name: `cargo run ${chalk.gray('(Rust Cargo project)')}`,
      value: 'cargo run'
    });
    options.push({
      name: `cargo test ${chalk.gray('(Rust Cargo tests)')}`,
      value: 'cargo test'
    });
  }

  // 4. Go detection
  if (fs.existsSync(path.join(cwd, 'go.mod')) || fs.existsSync(path.join(cwd, 'main.go'))) {
    options.push({
      name: `go run . ${chalk.gray('(Go project)')}`,
      value: fs.existsSync(path.join(cwd, 'main.go')) ? 'go run main.go' : 'go run .'
    });
  }

  // 5. HTML Static Site fallback
  if (fs.existsSync(path.join(cwd, 'index.html')) && options.length === 0) {
    options.push({
      name: `python -m http.server 8000 ${chalk.gray('(Serve HTML static files)')}`,
      value: 'python -m http.server 8000'
    });
    options.push({
      name: `npx serve ${chalk.gray('(Serve HTML static files via npm serve)')}`,
      value: 'npx serve'
    });
  }

  if (options.length === 0) {
    console.log(chalk.yellow('No recognizable project or startup scripts detected in the current directory.'));
    
    // Prompt to enter custom command
    const answers = await inquirer.prompt([
      {
        type: 'input',
        name: 'customCmd',
        message: 'Enter a custom run command to execute:',
        validate: input => input.trim() !== '' ? true : 'Command cannot be empty'
      }
    ]);
    
    try {
      await executeCommand(answers.customCmd);
    } catch (err) {
      if (err.message !== 'USER_CANCELLED') {
        console.error(chalk.red(`Run failed: ${err.message}`));
      }
    }
    return;
  }

  // Ask user which command they want to run
  const answers = await inquirer.prompt([
    {
      type: 'list',
      name: 'selectedCommand',
      message: 'Select a command to run this project:',
      choices: options
    }
  ]);

  console.log(chalk.cyan(`Executing selected run command...`));
  try {
    await executeCommand(answers.selectedCommand);
  } catch (err) {
    if (err.message !== 'USER_CANCELLED') {
      console.error(chalk.red(`Run failed: ${err.message}`));
    }
  }
}

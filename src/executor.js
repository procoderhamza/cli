import { spawn } from 'child_process';
import chalk from 'chalk';
import inquirer from 'inquirer';

/**
 * Safely executes a shell command, first prompting the user for confirmation.
 * @param {string} command The shell command to run.
 * @param {object} options
 * @param {string} [options.explanation] Optional AI explanation of the command.
 * @param {boolean} [options.autoApprove] If true, skips user confirmation.
 * @returns {Promise<{code: number, stdout: string, stderr: string}>}
 */
export async function executeCommand(command, options = {}) {
  const { explanation, autoApprove = false } = options;

  console.log('\n' + chalk.blue.bold('━'.repeat(50)));
  console.log(chalk.cyan.bold('Proposed Command:'));
  console.log(chalk.yellow.bold(`  ${command}`));
  
  if (explanation) {
    console.log(chalk.cyan('\nAI Explanation:'));
    console.log(chalk.white(`  ${explanation}`));
  }
  console.log(chalk.blue.bold('━'.repeat(50)) + '\n');

  if (!autoApprove) {
    const answers = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirmRun',
        message: 'Do you want to execute this command?',
        default: true
      }
    ]);

    if (!answers.confirmRun) {
      console.log(chalk.red('Command execution cancelled by user.'));
      throw new Error('USER_CANCELLED');
    }
  }

  console.log(chalk.green(`Running: ${command}...\n`));

  return new Promise((resolve, reject) => {
    let stdoutData = '';
    let stderrData = '';

    // Spawn command with shell enabled and piping so we can capture & stream it.
    // We pipe stdin so interactive prompts in child process work.
    const child = spawn(command, {
      shell: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    // Pipe user input to the child process
    process.stdin.pipe(child.stdin);

    child.stdout.on('data', (data) => {
      process.stdout.write(data);
      stdoutData += data.toString();
    });

    child.stderr.on('data', (data) => {
      process.stderr.write(data);
      stderrData += data.toString();
    });

    child.on('error', (err) => {
      // Unpipe stdin to clean up
      process.stdin.unpipe(child.stdin);
      reject(err);
    });

    child.on('exit', (code) => {
      // Unpipe stdin to clean up
      process.stdin.unpipe(child.stdin);
      
      if (code === 0) {
        resolve({ code, stdout: stdoutData, stderr: stderrData });
      } else {
        reject({
          message: `Command failed with exit code ${code}`,
          code,
          stdout: stdoutData,
          stderr: stderrData
        });
      }
    });
  });
}

import fs from 'fs';
import path from 'path';
import os from 'os';
import dotenv from 'dotenv';

// Load local dotenv in current directory if exists
dotenv.config();

const GLOBAL_CONFIG_FILE = path.join(os.homedir(), '.omni_config.json');

/**
 * Retrieves the Gemini API Key from environment or configurations.
 * Resolves in order:
 * 1. process.env.GEMINI_API_KEY
 * 2. Local .env file in CWD
 * 3. Global config file (~/.omni_config.json)
 */
export function getApiKey() {
  if (process.env.GEMINI_API_KEY) {
    return process.env.GEMINI_API_KEY;
  }

  // Check global config file
  if (fs.existsSync(GLOBAL_CONFIG_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(GLOBAL_CONFIG_FILE, 'utf8'));
      if (data && data.GEMINI_API_KEY) {
        return data.GEMINI_API_KEY;
      }
    } catch (e) {
      // Ignore reading errors, fallback
    }
  }

  return null;
}

/**
 * Saves the Gemini API Key.
 * @param {string} key The API key to save.
 * @param {'global'|'local'} scope Where to save the key.
 */
export function saveApiKey(key, scope = 'global') {
  if (scope === 'local') {
    const envPath = path.join(process.cwd(), '.env');
    let envContent = '';
    if (fs.existsSync(envPath)) {
      envContent = fs.readFileSync(envPath, 'utf8');
    }

    // Replace or append GEMINI_API_KEY
    if (envContent.includes('GEMINI_API_KEY=')) {
      envContent = envContent.replace(/GEMINI_API_KEY=.*/, `GEMINI_API_KEY=${key}`);
    } else {
      envContent += `\nGEMINI_API_KEY=${key}\n`;
    }
    fs.writeFileSync(envPath, envContent.trim() + '\n', 'utf8');
    return envPath;
  } else {
    // Save globally
    let configData = {};
    if (fs.existsSync(GLOBAL_CONFIG_FILE)) {
      try {
        configData = JSON.parse(fs.readFileSync(GLOBAL_CONFIG_FILE, 'utf8'));
      } catch (e) {
        configData = {};
      }
    }
    configData.GEMINI_API_KEY = key;
    fs.writeFileSync(GLOBAL_CONFIG_FILE, JSON.stringify(configData, null, 2), 'utf8');
    return GLOBAL_CONFIG_FILE;
  }
}

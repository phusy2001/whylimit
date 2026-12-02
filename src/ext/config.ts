// Reads the user's WhyLimit settings from VS Code.

import * as vscode from 'vscode';
import * as path from 'path';
import { ROUTINE_SKILLS } from '../analyzer';
import { expandHome } from '../paths';
import * as i18n from '../i18n';
import type { Config } from '../types';

const cfg = () => vscode.workspace.getConfiguration('whylimit');
/** The texts in the language the user chose. */
const T = () => i18n.get(cfg().get('language', 'en'));
const wsFolder = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

/** Everything engine.ts needs from the settings. */
const conf = (): Config => {
  const ws = wsFolder();
  return {
    workspace: ws || '',
    projectName: ws ? path.basename(ws) : '',
    scope: cfg().get('scope') === 'all' ? 'all' : 'workspace',
    days: cfg().get('days', 7),
    extraDirs: (cfg().get('extraDirs', []) || []).map(expandHome),
    warnK: cfg().get('contextWarnK', 0),
    alertK: cfg().get('contextAlertK', 0),
    routineSkills: cfg().get('routineSkills', ROUTINE_SKILLS),
  };
};

export { cfg, T, conf };

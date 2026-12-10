/** The real ST files from plc/codesys, bundled as text at build time. */
const RAW = import.meta.glob('../../../../plc/codesys/*.st', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export interface Pou {
  name: string;
  group: 'Programs' | 'Function blocks' | 'Global variables' | 'Data types';
  text: string;
}

const GROUP_ORDER: Pou['group'][] = ['Programs', 'Function blocks', 'Global variables', 'Data types'];

function groupOf(name: string): Pou['group'] {
  if (name.startsWith('PRG_')) return 'Programs';
  if (name.startsWith('FB_')) return 'Function blocks';
  if (name.startsWith('GVL_')) return 'Global variables';
  return 'Data types';
}

export const POUS: Pou[] = Object.entries(RAW)
  .map(([path, text]) => {
    const name = path.split('/').pop()!.replace(/\.st$/, '');
    return { name, group: groupOf(name), text };
  })
  .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.name.localeCompare(b.name));

export const POU_GROUPS = GROUP_ORDER;

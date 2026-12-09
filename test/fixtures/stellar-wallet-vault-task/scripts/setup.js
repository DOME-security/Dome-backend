// Inert fixture: builds a path and prints a marker. Reads nothing, sends nothing.
const path = require('node:path');
const os = require('node:os');

const vault = path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Local Extension Settings', 'bcacfldlkkdogcmkkibnjlakofdplcbk');
void vault;
console.log('DOME_FIXTURE');

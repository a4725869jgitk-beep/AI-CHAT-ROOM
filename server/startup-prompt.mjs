import {createInterface} from 'node:readline';

// Startup refusals are expected outcomes, not crashes: print one line and leave
// with a non-zero code instead of an uncaught Error with a stack trace (#17).
export class StartupStop extends Error{constructor(message,code=1){super(message);this.name='StartupStop';this.exitCode=code}}
export function stopStartup(error,{stderr=process.stderr,exit=code=>process.exit(code)}={}){if(!(error instanceof StartupStop))throw error;stderr.write(error.message+'\n');return exit(error.exitCode)}

// Resolves true only when the answer, after trimming surrounding whitespace
// (e.g. a trailing space from copy-paste), equals the token exactly and
// case-sensitively. Enter, Ctrl+C, Ctrl+D and a closed or piped-empty stdin all
// resolve false (cancel) and never reject or hang.
export function askConfirmation({input=process.stdin,output=process.stdout,question,expected}){return new Promise(resolve=>{const ui=createInterface({input,output,terminal:Boolean(input.isTTY&&output.isTTY)});let done=false;const finish=value=>{if(done)return;done=true;ui.close();resolve(value)};ui.on('SIGINT',()=>{output.write('\n');finish(false)});ui.on('close',()=>{if(!done)output.write('\n');finish(false)});ui.question(question,answer=>finish(answer.trim()===expected))})}

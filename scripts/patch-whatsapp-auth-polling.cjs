const fs = require('fs');
const file = 'node_modules/whatsapp-web.js/src/Client.js';

let source = fs.readFileSync(file, 'utf8');

const edits = [
  {
    name: 'Verificação Debug.VERSION',
    oldText: `.waitForFunction('window.Debug?.VERSION != undefined', {
                    timeout: authTimeout,
                    signal: abort.signal,
                })`,
    newText: `.waitForFunction('window.Debug?.VERSION != undefined', {
                    timeout: authTimeout,
                    polling: 200,
                    signal: abort.signal,
                })`
  },
  {
    name: 'Verificação do estado do socket',
    oldText: `{ timeout: authTimeout },
            );`,
    newText: `{ timeout: authTimeout, polling: 200 },
            );`
  }
];

for (const edit of edits) {
  if (source.includes(edit.newText)) {
    console.log(edit.name + ': já corrigida.');
    continue;
  }

  const occurrences = source.split(edit.oldText).length - 1;

  if (occurrences !== 1) {
    throw new Error(
      `${edit.name}: esperava uma ocorrência, encontrei ${occurrences}.`
    );
  }

  source = source.replace(edit.oldText, edit.newText);
  console.log(edit.name + ': corrigida.');
}

fs.writeFileSync(file, source);
console.log('Correção aplicada com sucesso.');

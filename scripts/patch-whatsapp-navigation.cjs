const fs = require('fs');

const file = 'node_modules/whatsapp-web.js/src/Client.js';
let source = fs.readFileSync(file, 'utf8');

const alreadyPatched =
    /waitUntil:\s*['"]domcontentloaded['"]/.test(source) &&
    /timeout:\s*120000/.test(source);

if (!alreadyPatched) {
    const pattern =
        /await\s+page\.goto\(WhatsWebURL,\s*\{\s*waitUntil:\s*['"]load['"],\s*timeout:\s*0,\s*referer:\s*['"]https:\/\/whatsapp\.com\/['"],?\s*\}\s*\);/m;

    const matches = source.match(pattern);

    if (!matches || matches.length !== 1) {
        throw new Error(
            'Não encontrei exatamente a chamada page.goto esperada. Nenhuma alteração feita.'
        );
    }

    const replacement = `await page.goto(WhatsWebURL, {
                waitUntil: 'domcontentloaded',
                timeout: 120000,
                referer: 'https://whatsapp.com/',
            });`;

    source = source.replace(pattern, replacement);
    fs.writeFileSync(file, source);
}

console.log('Navegação WhatsApp: domcontentloaded, timeout 120 segundos.');

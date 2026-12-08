const puppeteer = require('puppeteer');
const fs = require('fs');

(async () => {
  console.log('Iniciando Puppeteer...');
  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
  });
  
  try {
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36');
    console.log('Acessando YouTube...');
    await page.goto('https://www.youtube.com', { waitUntil: 'networkidle2', timeout: 35000 });
    
    const cookies = await page.cookies();
    console.log('Obtidos ' + cookies.length + ' cookies.');
    
    let netscape = '# Netscape HTTP Cookie File\n';
    for (const c of cookies) {
      const domain = c.domain.startsWith('.') ? c.domain : '.' + c.domain;
      const tailmatch = 'TRUE';
      const path = c.path;
      const secure = c.secure ? 'TRUE' : 'FALSE';
      const expires = Math.floor(c.expires > 0 ? c.expires : Date.now() / 1000 + 86400 * 365);
      const name = c.name;
      const value = c.value;
      netscape += `${domain}\t${tailmatch}\t${path}\t${secure}\t${expires}\t${name}\t${value}\n`;
    }
    
    fs.writeFileSync('/home/ubuntu/riki-nation/cookies.txt', netscape);
    console.log('cookies.txt gerado com sucesso! Tamanho:', netscape.length);
  } catch (err) {
    console.error('Erro no Puppeteer:', err.message);
  } finally {
    await browser.close();
  }
})();

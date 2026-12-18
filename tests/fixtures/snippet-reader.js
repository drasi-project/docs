const cheerio = require('cheerio');
const fs = require('fs');


/**
 * @param {string} path
 * @param {string} id
 */
async function readSnippet(path, id) {
  const content = fs.readFileSync(`../dist/0.9/${path}/index.html`, 'utf8');
  const doc = cheerio.load(content);
  const container = doc(`#${id}`);
  const codeBlock = container.find('code').length ? container.find('code').text() : container.text();
  return codeBlock;
}

module.exports = { readSnippet };
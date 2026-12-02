const fs = require('fs');
const pdfParse = require('pdf-parse');

async function checkTor() {
  const dataBuffer = fs.readFileSync('c:/Users/marko/OneDrive/Documents/YOS/TOR_YAFRA_OPERATING SYSTEM.pdf');
  const data = await pdfParse(dataBuffer);
  console.log('Total pages in TOR:', data.numpages);
  console.log('TOR Text sample:\n', data.text.substring(0, 3000));
}

checkTor().catch(console.error);

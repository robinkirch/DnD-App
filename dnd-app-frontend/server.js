// Produktionsserver für Node-Hosting (z. B. Plesk): liefert den Next.js-Build aus.
// Voraussetzung: `npm run build` wurde ausgeführt.
const { createServer } = require('http');
const next = require('next');

const port = Number(process.env.PORT) || 3000;
const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();

app.prepare()
  .then(() => {
    createServer((req, res) => handle(req, res))
      .listen(port, () => {
        console.log(`> Frontend ready on port ${port}`);
      })
      .on('error', err => {
        console.error(err);
        process.exit(1);
      });
  })
  .catch(err => {
    console.error(err);
    process.exit(1);
  });

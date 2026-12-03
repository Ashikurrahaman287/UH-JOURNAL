import type { VercelRequest, VercelResponse } from "../server/seo.js";

export default function handler(_request: VercelRequest, response: VercelResponse) {
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.status(404).send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>Page not found | Undergraduate Hub Journal</title>
    <style>
      body{margin:0;background:#f7f9fc;color:#17233c;font:16px/1.6 system-ui,sans-serif}
      main{box-sizing:border-box;max-width:640px;margin:12vh auto;padding:40px 24px;text-align:center}
      h1{margin:0;color:#155eef;font-size:clamp(2rem,7vw,3.5rem)}
      a{display:inline-block;margin-top:16px;color:#155eef;font-weight:700}
    </style>
  </head>
  <body>
    <main>
      <p>Undergraduate Hub Journal</p>
      <h1>Page not found</h1>
      <p>The page you requested does not exist.</p>
      <a href="/">Return to the Journal</a>
    </main>
  </body>
</html>`);
}

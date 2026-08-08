import fs from 'node:fs';
import path from 'node:path';
import ApplicationRuntime from './application-runtime';

export const dynamic = 'force-static';

function readApplicationMarkup() {
  const source = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  const body = source.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? '';
  return body.replace(/<script[\s\S]*?<\/script>/gi, '').trim();
}

export default function HomePage() {
  return (
    <>
      <div id="app-root" dangerouslySetInnerHTML={{ __html: readApplicationMarkup() }} />
      <ApplicationRuntime />
    </>
  );
}

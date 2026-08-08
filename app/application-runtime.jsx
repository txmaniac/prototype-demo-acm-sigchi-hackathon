'use client';

import { useEffect } from 'react';
import DOMPurify from 'dompurify';
import { marked } from 'marked';

function normalizeModelMarkdown(source = '') {
  return String(source)
    .replace(/\r\n?/g, '\n')
    .replace(/([^\n])\s+(#{2,6})\s+(?=[A-Z0-9])/g, '$1\n\n$2 ')
    .replace(/([.:])\s+-\s+(?=\*\*|[A-Z0-9])/g, '$1\n\n- ')
    .trim();
}

export default function ApplicationRuntime() {
  useEffect(() => {
    window.renderPrawnsKoliwadaMarkdown = (source) => DOMPurify.sanitize(
      marked.parse(normalizeModelMarkdown(source), {
        breaks: true,
        gfm: true
      }),
      {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'iframe', 'form'],
        FORBID_ATTR: ['style']
      }
    );

    if (window.__PRAWNS_KOLIWADA_RUNTIME_LOADED__ || document.querySelector('#prawns-koliwada-runtime')) return;

    const script = document.createElement('script');
    script.id = 'prawns-koliwada-runtime';
    script.src = '/legacy-app.js';
    script.async = false;
    script.addEventListener('load', () => {
      window.__PRAWNS_KOLIWADA_RUNTIME_LOADED__ = true;
    }, { once: true });
    document.body.append(script);
  }, []);

  return null;
}

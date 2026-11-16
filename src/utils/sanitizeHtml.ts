/**
 * Sanitização HTML para templates de documentos / rich text.
 * Usa DOMPurify (whitelist) — defesa contra XSS stored (VULN-009).
 */
import DOMPurify from 'dompurify'

const PURIFY_CONFIG: DOMPurify.Config = {
    ALLOWED_TAGS: [
        'p',
        'br',
        'div',
        'span',
        'strong',
        'b',
        'em',
        'i',
        'u',
        's',
        'sub',
        'sup',
        'ul',
        'ol',
        'li',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
        'a',
        'img',
        'blockquote',
        'hr',
        'pre',
        'code',
    ],
    ALLOWED_ATTR: [
        'href',
        'target',
        'rel',
        'src',
        'alt',
        'title',
        'class',
        'style',
        'width',
        'height',
        'colspan',
        'rowspan',
        'align',
    ],
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math', 'link', 'meta', 'base', 'style'],
    FORBID_ATTR: ['onerror', 'onclick', 'onload', 'onmouseover'],
}

export function sanitizeHtml(html: string): string {
    if (!html) return ''
    // DOMPurify no browser; em SSR/node sem window devolver strip básico
    if (typeof window === 'undefined') {
        return String(html)
            .replace(/<\/?(?:script|iframe|object|embed|link|meta|base|form)\b[^>]*>/gi, '')
            .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    }
    return DOMPurify.sanitize(String(html), PURIFY_CONFIG)
}
